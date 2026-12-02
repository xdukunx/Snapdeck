<#
.SYNOPSIS
  Installs go2rtc (Windows x64) into tools\go2rtc and writes a config tuned for
  this PC: GPU encoder picked from the installed graphics card, and WebRTC
  candidates set to this PC's Tailscale and LAN addresses.

  Source: the latest release of https://github.com/AlexxIT/go2rtc (MIT license).
  Prints the SHA-256 of the downloaded zip so you can compare it with the
  release page. Snapdeck itself never downloads binaries.

.PARAMETER Version
  A release tag such as v1.9.9. Default: latest.
.PARAMETER Encoder
  auto (default) | nvenc | amf | qsv | x264
.PARAMETER Force
  Overwrite an existing tools\go2rtc\go2rtc.yaml.
#>
param(
  [string]$Version = 'latest',
  [ValidateSet('auto', 'nvenc', 'amf', 'qsv', 'x264')][string]$Encoder = 'auto',
  [switch]$Force
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dest = Join-Path $root 'tools\go2rtc'
New-Item -ItemType Directory -Force $dest | Out-Null

# ---- download ----
$exe = Join-Path $dest 'go2rtc.exe'
if (-not (Test-Path $exe) -or $Version -ne 'latest') {
  $api = if ($Version -eq 'latest') { 'https://api.github.com/repos/AlexxIT/go2rtc/releases/latest' } else { "https://api.github.com/repos/AlexxIT/go2rtc/releases/tags/$Version" }
  $release = Invoke-RestMethod -Uri $api -Headers @{ 'User-Agent' = 'snapdeck-setup' }
  $asset = $release.assets | Where-Object { $_.name -eq 'go2rtc_win64.zip' } | Select-Object -First 1
  if (-not $asset) { throw "go2rtc_win64.zip not found in release $($release.tag_name)" }
  $zip = Join-Path $dest $asset.name
  Write-Host "Downloading go2rtc $($release.tag_name) ($([math]::Round($asset.size / 1MB, 1)) MB) from github.com/AlexxIT/go2rtc ..."
  Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $zip -UseBasicParsing
  # Plain .NET instead of Get-FileHash / Expand-Archive: those modules fail to load
  # when Windows PowerShell 5.1 is started from a PowerShell 7 terminal.
  $sha = [System.Security.Cryptography.SHA256]::Create()
  $fs = [System.IO.File]::OpenRead($zip)
  try { $hash = -join ($sha.ComputeHash($fs) | ForEach-Object { $_.ToString('X2') }) } finally { $fs.Dispose() }
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $archive = [System.IO.Compression.ZipFile]::OpenRead($zip)
  try {
    foreach ($entry in $archive.Entries) {
      if (-not $entry.Name) { continue }
      $target = Join-Path $dest $entry.Name
      [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $target, $true)
    }
  } finally { $archive.Dispose() }
  Remove-Item $zip
  # Releases ship go2rtc_windows_amd64.exe; use a stable name.
  $shipped = Join-Path $dest 'go2rtc_windows_amd64.exe'
  if (Test-Path $shipped) { Move-Item $shipped $exe -Force }
  Write-Host "Installed go2rtc $($release.tag_name)  (zip SHA-256 $hash)"
} else {
  Write-Host "go2rtc already installed in tools\go2rtc (pass -Version vX.Y.Z to change)."
}

# ---- encoder ----
$encoders = @{
  nvenc = '-c:v h264_nvenc -preset p1 -tune ull -zerolatency 1 -rc cbr -b:v 6M -maxrate 6M -bufsize 3M -g 60 -bf 0 -profile:v baseline'
  amf   = '-c:v h264_amf -usage ultralowlatency -quality speed -rc cbr -b:v 6M -g 60 -bf 0 -profile:v constrained_baseline'
  qsv   = '-c:v h264_qsv -preset veryfast -low_delay_brc 1 -b:v 6M -g 60 -bf 0 -profile:v baseline'
  x264  = '-c:v libx264 -preset ultrafast -tune zerolatency -b:v 6M -g 60 -bf 0 -profile:v baseline'
}
if ($Encoder -eq 'auto') {
  $gpus = (Get-WmiObject Win32_VideoController).Name -join ' | '
  $Encoder = if ($gpus -match 'NVIDIA') { 'nvenc' } elseif ($gpus -match 'Radeon|AMD') { 'amf' } elseif ($gpus -match 'Intel') { 'qsv' } else { 'x264' }
  Write-Host "Graphics: $gpus  ->  encoder: $Encoder"
}

# ---- config ----
$yaml = Join-Path $dest 'go2rtc.yaml'
if ((Test-Path $yaml) -and -not $Force) {
  Write-Host "Keeping existing tools\go2rtc\go2rtc.yaml (use -Force to regenerate)."
} else {
  $text = Get-Content (Join-Path $root 'docs\go2rtc.yaml') -Raw
  $text = $text.Replace($encoders.nvenc, $encoders[$Encoder])
  # The HD stream runs at 12 Mbit/s; carry the encoder swap over to it too.
  $text = $text.Replace($encoders.nvenc.Replace('-b:v 6M -maxrate 6M -bufsize 3M', '-b:v 12M -maxrate 12M -bufsize 6M'), $encoders[$Encoder].Replace('6M', '12M'))
  $ips = Get-NetIPAddress -AddressFamily IPv4 | Where-Object {
    $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.InterfaceAlias -notmatch 'vEthernet|WSL|Hyper-V|Loopback'
  } | Sort-Object { if ($_.InterfaceAlias -match 'Tailscale') { 0 } else { 1 } } | Select-Object -ExpandProperty IPAddress
  $candidates = ($ips | ForEach-Object { "    - ${_}:8555" }) -join "`n"
  # Line-based (no "dot matches newline"), so only the candidate lines are replaced.
  $text = $text -replace '(?m)(^  candidates:\r?\n(?:^    #[^\r\n]*\r?\n)?)(?:^    - [^\r\n]*\r?\n)+', "`$1$candidates`n"
  [System.IO.File]::WriteAllText($yaml, $text, (New-Object System.Text.UTF8Encoding $false))
  Write-Host "Wrote tools\go2rtc\go2rtc.yaml (encoder $Encoder; candidates $($ips -join ', '))"
}

if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
  Write-Host ''
  Write-Host 'ffmpeg is not in PATH; the sources need it:  winget install Gyan.FFmpeg'
}

Write-Host ''
Write-Host 'Next:'
Write-Host '  pnpm go2rtc                      start go2rtc (http://127.0.0.1:1984 lists the streams)'
Write-Host '  .env: WHEP_URL=http://127.0.0.1:1984/api/webrtc?src=multiview   (src=test to try without OBS)'
Write-Host '  pnpm firewall                    open UDP/TCP 8555 for the iPad'
Write-Host '  restart Snapdeck, then choose Live on the iPad monitor'
