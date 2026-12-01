# Putting Snapdeck on an iPhone or iPad

## 1. Pick how the device reaches the PC

| | Tailscale (default) | mkcert (LAN only) |
|---|---|---|
| Setup on PC | `pnpm certs` | `winget install FiloSottile.mkcert`, then `pnpm certs:mkcert` |
| Setup on iPhone/iPad | Install the Tailscale app, sign in to the same tailnet | Install and fully trust the mkcert root CA (below) |
| Works on networks with client isolation (campus, office, hotel) | Yes | No |
| Works away from home | Yes | No |
| URL | `https://<pc>.<tailnet>.ts.net:7420` | `https://<pc>.local:7420` or `https://<lan-ip>:7420` |

Both give a trusted HTTPS page, which iOS requires for Wake Lock and the offline
app shell. The server picks Tailscale first when both certificates exist; set
`TLS_MODE=mkcert` in `.env` to force the other.

The Tailscale certificate comes from Let's Encrypt and lasts 90 days. The
server renews it on startup when fewer than 14 days remain. Let's Encrypt
publishes issued names in Certificate Transparency logs, so the `*.ts.net`
machine name is public; nothing else about the tailnet is.

### Trusting the mkcert CA (mkcert only)

1. Run `mkcert -CAROOT` on the PC and AirDrop `rootCA.pem` from that folder to the device.
2. Settings → General → VPN & Device Management → install the downloaded profile.
3. Settings → General → About → Certificate Trust Settings → turn on full trust for "mkcert".

## 2. Pair

1. Start the server on the PC: `pnpm start` (built app) or `pnpm dev` (live reload).
2. The terminal shows a QR code and a six-digit code. The same is on
   `https://localhost:7420/host` in a browser on the PC.
3. Scan the QR with the Camera app. Safari opens and pairs on its own.

## 3. Install to the Home Screen

1. In Safari: Share → Add to Home Screen.
2. Open Snapdeck from the Home Screen. iOS gives the installed app storage
   separate from Safari, so it asks for the code once. Type the six digits
   from the terminal (codes last 10 minutes, and one code works for both).
3. From then on, the app reconnects by itself whenever it opens or the device wakes.

## Troubleshooting

- **Page does not load at all:** the firewall may be blocking the port. Run `pnpm firewall` (asks for admin).
  With Tailscale, check the Tailscale app is connected on the device.
- **"Not paired anymore":** the device was removed from `data/devices.json` or
  you tapped Unpair. Get a fresh code from the terminal.
- **Screen still dims:** Wake Lock in Home Screen apps needs iOS 18.4 or later.
  Settings → this device shows the Wake Lock status.
- **Wrong layout:** Settings (⚙︎) → Layout switches between the phone deck and the tablet console.
