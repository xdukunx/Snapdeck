<#
.SYNOPSIS
  Allows the Snapdeck server and Vite dev ports through Windows Firewall on
  Private networks (Tailscale counts as Private). Asks for UAC elevation.
#>
param(
  [int[]]$Ports = @(7420, 5173)
)

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator)

if (-not $isAdmin) {
  $argList = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Ports $($Ports -join ',')"
  Start-Process powershell -Verb RunAs -ArgumentList $argList -Wait
  exit $LASTEXITCODE
}

$name = 'Snapdeck (TCP)'
Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule -DisplayName $name -Direction Inbound -Protocol TCP -LocalPort $Ports -Action Allow -Profile Private | Out-Null
Write-Host "Firewall rule '$name' allows TCP $($Ports -join ', ') on Private networks."
Start-Sleep -Seconds 2
