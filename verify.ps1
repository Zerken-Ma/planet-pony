# Run on a clean Windows x64 checkout. Assumes Node 22+, npm and Chrome.
param([string]$Cache)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
& .\prepare.ps1 -Desktop -Cache $Cache
$python = '.\app\TD\runtime\python\python.exe'
$version = (Get-Content VERSION -Raw).Trim()
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Invalid version' }
foreach ($file in 'app/workbench/home.js','README.md','CHANGELOG.md') {
    if (!(Select-String -LiteralPath $file -Pattern $version -SimpleMatch)) { throw "Missing $version in $file" }
}
& .\prepare.ps1 -Video -Cache $Cache
New-Item -ItemType Directory -Force .test-tools | Out-Null
$wheel = '.test-tools/coverage.whl'
if ($Cache) {
    Copy-Item -LiteralPath (Join-Path $Cache 'coverage.whl') -Destination $wheel -Force
} elseif (!(Test-Path $wheel)) {
    $url = 'https://files.pythonhosted.org/packages/b1/b1/a75fd25df44eab52d1931e89980d1ada46824c7a3210be0d3c88a44aaa99/coverage-7.10.7-cp313-cp313-win_amd64.whl'
    curl.exe --fail --location --proto '=https' --retry 2 --max-time 120 --output $wheel $url
    if ($LASTEXITCODE) { throw 'Failed to download coverage.py' }
}
& $python -B -X utf8 run_checks.py
if ($LASTEXITCODE) { throw 'Python tests or coverage failed' }
Get-ChildItem -Path app/workbench,app/TD/web/static -Filter *.js -File | ForEach-Object {
    node --check $_.FullName
    if ($LASTEXITCODE) { throw "Invalid script: $_" }
}
npm.cmd ci --ignore-scripts --no-audit --no-fund
if ($LASTEXITCODE) { throw 'Could not install UI test dependencies' }
npm.cmd run lint
if ($LASTEXITCODE) { throw 'Lint failed' }
npm.cmd run typecheck
if ($LASTEXITCODE) { throw 'Type checking failed' }
npm.cmd test
if ($LASTEXITCODE) { throw 'UI test failed' }
& $python -B -X utf8 bootstrap.py --desktop --build-only
if ($LASTEXITCODE) { throw 'Desktop build failed' }
