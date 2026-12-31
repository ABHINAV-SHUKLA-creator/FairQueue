$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot 'server')
Write-Host 'Running FairQueue automated tests...' -ForegroundColor Cyan
npm test
if ($LASTEXITCODE -ne 0) { throw 'Tests failed. Server was not started.' }
Write-Host 'Starting FairQueue at http://localhost:4000' -ForegroundColor Green
npm start
