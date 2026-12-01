<#
.SYNOPSIS
  Creates the TLS certificate Snapdeck serves (Fastify and the Vite dev server share it).

.PARAMETER Mode
  tailscale (default): a real Let's Encrypt certificate for this PC's Tailscale name.
                       No CA profile on iOS; the iPhone/iPad need the Tailscale app.
                       Note: Let's Encrypt publishes issued names in public
                       Certificate Transparency logs, so your *.ts.net machine name
                       becomes publicly visible (not its address or any traffic).
  mkcert:              a local CA for plain-LAN use. You must install and trust the
                       CA on each iPhone/iPad once (see docs/ios-setup.md).
#>
param(
  [ValidateSet('tailscale', 'mkcert')]
  [string]$Mode = 'tailscale'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$certs = Join-Path $root 'certs'
New-Item -ItemType Directory -Force $certs | Out-Null

if ($Mode -eq 'tailscale') {
  if (-not (Get-Command tailscale -ErrorAction SilentlyContinue)) {
    throw 'tailscale CLI not found. Install Tailscale for Windows first.'
  }
  $status = tailscale status --json | ConvertFrom-Json
  if ($status.BackendState -ne 'Running') { throw "Tailscale is not running (state: $($status.BackendState))." }
  $domain = $status.CertDomains | Select-Object -First 1
  if (-not $domain) {
    throw 'HTTPS certificates are off for this tailnet. Enable them: Tailscale admin console -> DNS -> HTTPS Certificates.'
  }
  $crt = Join-Path $certs 'tailscale.crt'
  $key = Join-Path $certs 'tailscale.key'
  Write-Host "Requesting certificate for $domain ..."
  tailscale cert --cert-file $crt --key-file $key $domain
  if ($LASTEXITCODE -ne 0) {
    throw 'tailscale cert failed. If it says access denied, run this once from an Administrator terminal.'
  }
  Write-Host ''
  Write-Host "Saved certs\tailscale.crt and certs\tailscale.key"
  Write-Host "Phones open: https://${domain}:7420  (Tailscale app must be connected)"
  Write-Host 'The server renews it automatically when fewer than 14 days remain.'
  exit 0
}

# ---- mkcert ----
if (-not (Get-Command mkcert -ErrorAction SilentlyContinue)) {
  Write-Host 'mkcert is not installed. Install it with:'
  Write-Host '  winget install FiloSottile.mkcert'
  Write-Host 'then open a new terminal and run "pnpm certs:mkcert" again.'
  exit 1
}

$hostName = $env:COMPUTERNAME.ToLower()
$names = @("$hostName.local", $hostName, 'localhost', '127.0.0.1', '::1')
$names += Get-NetIPAddress -AddressFamily IPv4 |
  Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.InterfaceAlias -notmatch 'vEthernet|WSL|Hyper-V|Loopback' } |
  Select-Object -ExpandProperty IPAddress

mkcert -install
mkcert -cert-file (Join-Path $certs 'mkcert.crt') -key-file (Join-Path $certs 'mkcert.key') @names
if ($LASTEXITCODE -ne 0) { throw 'mkcert failed.' }

$caRoot = mkcert -CAROOT
Write-Host ''
Write-Host "Saved certs\mkcert.crt for: $($names -join ', ')"
Write-Host 'Install the CA on each iPhone/iPad once:'
Write-Host "  1. AirDrop or email $caRoot\rootCA.pem to the device and open it."
Write-Host '  2. Settings -> General -> VPN & Device Management -> install the profile.'
Write-Host '  3. Settings -> General -> About -> Certificate Trust Settings -> enable full trust.'
Write-Host 'Set TLS_MODE=mkcert in .env if a Tailscale certificate also exists and you want mkcert.'
