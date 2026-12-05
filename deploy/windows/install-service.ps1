# Install SYNQ as a Windows service on Windows Server, using NSSM (https://nssm.cc).
# Run in an elevated PowerShell from the repository folder, after:
#   npm ci
#   npm run build
#   $env:SYNQ_DATA_DIR="D:\SYNQ\data"; $env:SYNQ_ORIGIN="https://synq.company.local"; npm run setup -- ...
param(
  [string]$Nssm = "C:\Tools\nssm\nssm.exe",
  [string]$AppDir = (Get-Location).Path,
  [string]$DataDir = "D:\SYNQ\data",
  [string]$Origin = "https://synq.company.local",
  [int]$Port = 8080
)

$npm = (Get-Command npm.cmd).Source
& $Nssm install SYNQ $npm "start"
& $Nssm set SYNQ AppDirectory $AppDir
& $Nssm set SYNQ AppEnvironmentExtra `
  "NODE_ENV=production" "PORT=$Port" "HOST=127.0.0.1" "TZ=Asia/Kolkata" `
  "SYNQ_DATA_DIR=$DataDir" "SYNQ_ORIGIN=$Origin" "SYNQ_SAP_MODE=file-only"
& $Nssm set SYNQ DisplayName "SYNQ attendance server"
& $Nssm set SYNQ Start SERVICE_AUTO_START
& $Nssm set SYNQ AppStdout "$DataDir\logs\synq.log"
& $Nssm set SYNQ AppStderr "$DataDir\logs\synq.err.log"
& $Nssm set SYNQ AppRotateFiles 1
New-Item -ItemType Directory -Force "$DataDir\logs" | Out-Null

# Only the service account and administrators may read the data folder (secrets + personal data).
icacls $DataDir /inheritance:r /grant:r "Administrators:(OI)(CI)F" "SYSTEM:(OI)(CI)F" | Out-Null

Start-Service SYNQ
Get-Service SYNQ
Write-Host "SYNQ is running on http://127.0.0.1:$Port — publish it through IIS with deploy\windows\web.config and the company HTTPS certificate."
