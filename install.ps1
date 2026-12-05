# SYNQ installer (Windows PowerShell).
#   Inside a clone:   .\install.ps1 [-AgentHost claude|codex|agents|all] [-NoBuild]
#   From anywhere:    irm https://raw.githubusercontent.com/ProBob-code/SYNQ/main/install.ps1 | iex
param([string]$AgentHost = "", [switch]$NoBuild)
$ErrorActionPreference = "Stop"
$Repo = "https://github.com/ProBob-code/SYNQ.git"
function Say($m) { Write-Host "> $m" -ForegroundColor Cyan }
function Die($m) { Write-Host "x $m" -ForegroundColor Red; exit 1 }

# Not inside a checkout (e.g. piped from irm)? Clone first, then run the real installer.
$Here = if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path }
if (-not (Test-Path (Join-Path $Here "bin\synq.mjs"))) {
  if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Die "git is required: https://git-scm.com/downloads" }
  $Dest = if ($env:SYNQ_HOME) { $env:SYNQ_HOME } else { Join-Path $HOME "synq" }
  if (Test-Path (Join-Path $Dest ".git")) { Say "Updating $Dest"; git -C $Dest pull --ff-only }
  else { Say "Cloning SYNQ into $Dest"; git clone --depth 1 $Repo $Dest }
  if ($LASTEXITCODE -ne 0) { Die "git failed" }
  & (Join-Path $Dest "install.ps1") -AgentHost $AgentHost -NoBuild:$NoBuild
  exit $LASTEXITCODE
}
Set-Location $Here

if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Die "Node.js 22.13 or newer is required: https://nodejs.org" }
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)"
if ($LASTEXITCODE -ne 0) { Die "Node.js $(node -v) is too old - SYNQ needs 22.13 or newer: https://nodejs.org" }

Say "Installing dependencies"
npm ci --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { Die "npm ci failed" }
if (-not $NoBuild) {
  Say "Building the web app"
  npm run build
  if ($LASTEXITCODE -ne 0) { Die "build failed" }
}

Say "Installing the /synq skill for your coding agents"
if ($AgentHost) { node bin/synq.mjs skill install --host $AgentHost } else { node bin/synq.mjs skill install }
node bin/synq.mjs doctor

Write-Host ""
Write-Host "  SYNQ is installed in $Here"
Write-Host ""
Write-Host "  Try the demo:        cd `"$Here`"; npm run synq -- demo     -> http://localhost:5173"
Write-Host "  In Claude Code:      /synq demo     (or /synq setup, /synq build <feature>)"
Write-Host "  All commands:        npm run synq -- help"
Write-Host ""
