# Online bootstrap for Windows x64. Does not download models and does not write a production path.
param([switch]$Check)
$ErrorActionPreference = 'Stop'
if ($Check) {
  Write-Output 'Bootstrap check only. npm ci was not run. Models were not downloaded.'
  exit 0
}
$Root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
Set-Location $Root
npm ci
npm test -w @indus/engine
Write-Output 'Online bootstrap finished. Model weights were not downloaded. Production was not modified.'
