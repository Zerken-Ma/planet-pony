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
foreach ($test in 'check_pony.py','check_models.py','check_workspace.py','check_local_admin.py','app/workbench/test_clock_reply.py') {
    & $python -B -X utf8 $test
    if ($LASTEXITCODE) { throw "Failed $test" }
}
Get-ChildItem -Path app/workbench,app/TD/web/static -Filter *.js -File | ForEach-Object {
    node --check $_.FullName
    if ($LASTEXITCODE) { throw "Invalid script: $_" }
}
npm.cmd ci --ignore-scripts --no-audit --no-fund
if ($LASTEXITCODE) { throw 'Could not install UI test dependencies' }
npm.cmd test
if ($LASTEXITCODE) { throw 'UI test failed' }
& $python -B -X utf8 bootstrap.py --desktop --build-only
if ($LASTEXITCODE) { throw 'Desktop build failed' }
