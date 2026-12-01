import QRCode from 'qrcode';
import type { NetAddresses } from './net';
import type { PairingCode } from './pairing/pairing';
import type { TlsBundle } from './tls';

export interface Endpoints {
  /** URL encoded in the QR code. */
  primary: string;
  /** Other URLs that also work. */
  alternates: string[];
  warnings: string[];
}

/** Works out which URLs phones can actually open given the certificate in use. */
export function endpoints(port: number, tls: TlsBundle | null, net: NetAddresses): Endpoints {
  const warnings: string[] = [];
  if (!tls) {
    const host = net.lan ?? net.mdnsHost;
    warnings.push(
      'No TLS certificate: serving plain HTTP. Wake Lock and the offline app shell need HTTPS on iOS.',
      'Run "pnpm certs" (Tailscale) or "pnpm certs:mkcert" (LAN), then restart.',
    );
    const alternates = [`http://${net.mdnsHost}:${port}`];
    if (net.tailscale) alternates.push(`http://${net.tailscale}:${port}`);
    return { primary: `http://${host}:${port}`, alternates, warnings };
  }

  const names = tls.dnsNames.filter((n) => !n.startsWith('*.'));
  const urls = [
    ...names.map((n) => `https://${n}:${port}`),
    ...tls.ipAddresses.filter((ip) => ip !== '127.0.0.1' && ip !== '::1').map((ip) => `https://${ip}:${port}`),
  ];
  if (tls.source === 'tailscale') {
    warnings.push('Tailscale cert: the iPhone/iPad must have the Tailscale app connected to this tailnet.');
  }
  if (tls.source === 'mkcert' && net.lan && !tls.ipAddresses.includes(net.lan)) {
    warnings.push(`The mkcert certificate does not include ${net.lan}; re-run "pnpm certs:mkcert".`);
  }
  return { primary: urls[0] ?? `https://localhost:${port}`, alternates: urls.slice(1), warnings };
}

export async function printBanner(opts: {
  name: string;
  port: number;
  devPort: number;
  tls: TlsBundle | null;
  net: NetAddresses;
  code: PairingCode;
}): Promise<void> {
  const { primary, alternates, warnings } = endpoints(opts.port, opts.tls, opts.net);
  const qr = await QRCode.toString(`${primary}/?pair=${opts.code.code}`, { type: 'terminal', small: true });
  const line = '─'.repeat(60);
  const out = [
    '',
    line,
    `  ${opts.name}  ·  ${opts.tls ? `HTTPS (${opts.tls.source})` : 'HTTP'}`,
    line,
    qr,
    `  Pairing code:  ${spaced(opts.code.code)}   (rotates ${new Date(opts.code.expiresAt).toLocaleTimeString()})`,
    '',
    `  Open on iPhone/iPad:  ${primary}`,
    ...alternates.map((u) => `                        ${u}`),
    `  Pairing page on PC:   http${opts.tls ? 's' : ''}://localhost:${opts.port}/host`,
    `  Dev client (pnpm dev): ${primary.replace(`:${opts.port}`, `:${opts.devPort}`)}`,
    ...(opts.net.lan ? [`  LAN adapter:          ${opts.net.lanInterface} ${opts.net.lan}`] : []),
    ...(opts.tls ? [`  Certificate expires:  ${opts.tls.validTo.toDateString()}`] : []),
    ...warnings.map((w) => `  ! ${w}`),
    line,
    '',
  ];
  console.log(out.join('\n'));
}

export function printCode(code: PairingCode): void {
  console.log(`\n  New pairing code: ${spaced(code.code)}  (valid until ${new Date(code.expiresAt).toLocaleTimeString()})\n`);
}

const spaced = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;
