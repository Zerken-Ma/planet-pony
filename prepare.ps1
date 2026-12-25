# Windows PowerShell 5.1. Only install pinned archives, and never edit machine settings.
param([switch]$Desktop, [switch]$Video, [string]$Cache)
$ErrorActionPreference = 'Stop'
if (-not [Environment]::Is64BitOperatingSystem) { throw 'Windows x64 is required.' }
Add-Type -AssemblyName System.IO.Compression.FileSystem
$lock = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'dependencies.lock.json') -Raw | ConvertFrom-Json
function Test-PonyHash($Path, $Expected) {
    (Test-Path -LiteralPath $Path -PathType Leaf) -and
        ((Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash -eq $Expected)
}
function Install-PonyRuntime($name) {
    $pkg = $lock.$name
    $dir = Join-Path $PSScriptRoot $pkg.destination
    $missing = @($pkg.files.PSObject.Properties | Where-Object {
        -not (Test-PonyHash (Join-Path $dir ([IO.Path]::GetFileName($_.Name))) $_.Value)
    })
    if (!$missing.Count) { return }
    $tempDir = Join-Path ([IO.Path]::GetTempPath()) ([Guid]::NewGuid().ToString('N'))
    [void][IO.Directory]::CreateDirectory($tempDir)
    try {
        $archive = Join-Path $tempDir "$name.zip"
        if ($Cache) {
            $archive = Join-Path $Cache "$name.zip"
        } else {
            Write-Host "Preparing $name from $($pkg.url)"
            & "$env:SystemRoot\System32\curl.exe" --fail --location --proto '=https' --retry 2 --connect-timeout 20 --max-time 600 --output $archive $pkg.url
            if ($LASTEXITCODE) { throw "Download failed. Check your network and run again." }
        }
        if (!(Test-PonyHash $archive $pkg.sha256)) { throw "Invalid $name archive checksum." }
        $zip = [IO.Compression.ZipFile]::OpenRead($archive)
        try {
            foreach ($file in $missing) {
                $target = Join-Path $tempDir ([IO.Path]::GetFileName($file.Name))
                [IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry($file.Name), $target)
                if (!(Test-PonyHash $target $file.Value)) { throw "Invalid file checksum." }
            }
        } finally { $zip.Dispose() }
        [void][IO.Directory]::CreateDirectory($dir)
        foreach ($file in $missing) {
            $leaf = [IO.Path]::GetFileName($file.Name)
            Copy-Item -LiteralPath (Join-Path $tempDir $leaf) -Destination (Join-Path $dir $leaf) -Force
        }
    } finally {
        # Only regular files extracted into this new directory are removed.
        Get-ChildItem -LiteralPath $tempDir -File | Remove-Item -Force
        Remove-Item -LiteralPath $tempDir
    }
}
if ($Video) { Install-PonyRuntime ff }
else {
    Install-PonyRuntime python
    if ($Desktop) { Install-PonyRuntime wv }
}
