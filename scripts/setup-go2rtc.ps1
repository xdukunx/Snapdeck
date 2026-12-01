<#
.SYNOPSIS
  Downloads go2rtc (Windows x64) into tools\go2rtc, copies docs\go2rtc.yaml next
  to it, and prints how to start it and what to put in .env.

  Source: the latest release of https://github.com/AlexxIT/go2rtc (MIT license).
  The script prints the SHA-256 of the downloaded zip so you can compare it with
  the release page. Run it yourself; Snapdeck never downloads binaries on its own.

.PARAMETER Version
  A release tag such as v1.9.9. Default: latest.
#>
param([string]$Version = 'latest')

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dest = Join-Path $root 'tools\go2rtc'
New-Item -ItemType Directory -Force $dest | Out-Null

$api = if ($Version -eq 'latest') { 'https://api.github.com/repos/AlexxIT/go2rtc/releases/latest' } else { "https://api.github.com/repos/AlexxIT/go2rtc/releases/tags/$Version" }
$release = Invoke-RestMethod -Uri $api -Headers @{ 'User-Agent' = 'snapdeck-setup' }
$asset = $release.assets | Where-Object { $_.name -eq 'go2rtc_win64.zip' } | Select-Object -First 1
if (-not $asset) { throw "go2rtc_win64.zip not found in release $($release.tag_name)" }

$zip = Join-Path $dest $asset.name
Write-Host "Downloading go2rtc $($release.tag_name) ($([math]::Round($asset.size / 1MB, 1)) MB)..."
Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $zip -UseBasicParsing
$hash = (Get-FileHash $zip -Algorithm SHA256).Hash
Expand-Archive -Path $zip -DestinationPath $dest -Force
Remove-Item $zip

$yaml = Join-Path $dest 'go2rtc.yaml'
if (-not (Test-Path $yaml)) { Copy-Item (Join-Path $root 'docs\go2rtc.yaml') $yaml }

Write-Host ''
Write-Host "go2rtc $($release.tag_name) installed in tools\go2rtc  (zip SHA-256 $hash)"
Write-Host "1. Edit tools\go2rtc\go2rtc.yaml (candidate IPs, stream source)."
Write-Host "2. Start it:   tools\go2rtc\go2rtc.exe -config tools\go2rtc\go2rtc.yaml"
Write-Host "   Check http://127.0.0.1:1984 shows the 'multiview' stream."
Write-Host "3. In .env:    WHEP_URL=http://127.0.0.1:1984/api/webrtc?src=multiview"
Write-Host "4. pnpm firewall   (opens UDP/TCP 8555 for WebRTC media)"
Write-Host "5. Restart Snapdeck; the iPad monitor gets a 'Live' button."
if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
  Write-Host ''
  Write-Host 'ffmpeg is not in PATH; the multiview/program sources need it:  winget install Gyan.FFmpeg'
}
