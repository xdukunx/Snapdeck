<#
.SYNOPSIS
  Allows Snapdeck through Windows Firewall on Private networks (Tailscale
  counts as Private): the server and Vite dev ports over TCP, and the go2rtc
  WebRTC media port over UDP and TCP. Asks for UAC elevation.
#>
param(
  [int[]]$Ports = @(7420, 5173),
  [int]$WebRtcPort = 8555
)

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator)

if (-not $isAdmin) {
  $argList = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Ports $($Ports -join ',') -WebRtcPort $WebRtcPort"
  Start-Process powershell -Verb RunAs -ArgumentList $argList -Wait
  exit $LASTEXITCODE
}

foreach ($rule in 'Snapdeck (TCP)', 'Snapdeck WebRTC (UDP)', 'Snapdeck WebRTC (TCP)') {
  Get-NetFirewallRule -DisplayName $rule -ErrorAction SilentlyContinue | Remove-NetFirewallRule
}
New-NetFirewallRule -DisplayName 'Snapdeck (TCP)' -Direction Inbound -Protocol TCP -LocalPort $Ports -Action Allow -Profile Private | Out-Null
New-NetFirewallRule -DisplayName 'Snapdeck WebRTC (UDP)' -Direction Inbound -Protocol UDP -LocalPort $WebRtcPort -Action Allow -Profile Private | Out-Null
New-NetFirewallRule -DisplayName 'Snapdeck WebRTC (TCP)' -Direction Inbound -Protocol TCP -LocalPort $WebRtcPort -Action Allow -Profile Private | Out-Null
Write-Host "Allowed TCP $($Ports -join ', ') and UDP/TCP $WebRtcPort on Private networks."
Start-Sleep -Seconds 2
