/**
 * TLS certificate discovery shared by Fastify and the Vite dev server
 * (apps/client/vite.config.ts imports this file), so both always serve the
 * same certificate and iOS never sees a mismatch between https:// and wss://.
 *
 * Keep this file free of imports from the rest of the server.
 */
import { execFile } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

export type TlsSource = 'tailscale' | 'mkcert' | 'custom';

export interface TlsBundle {
  source: TlsSource;
  cert: Buffer;
  key: Buffer;
  certPath: string;
  keyPath: string;
  /** DNS names from the certificate's SAN list. */
  dnsNames: string[];
  /** IP addresses from the certificate's SAN list. */
  ipAddresses: string[];
  validTo: Date;
}

export interface TlsOptions {
  rootDir: string;
  mode: 'auto' | 'tailscale' | 'mkcert' | 'custom' | 'none';
  certPath?: string;
  keyPath?: string;
}

export const certFiles = (rootDir: string) => ({
  tailscale: { cert: join(rootDir, 'certs', 'tailscale.crt'), key: join(rootDir, 'certs', 'tailscale.key') },
  mkcert: { cert: join(rootDir, 'certs', 'mkcert.crt'), key: join(rootDir, 'certs', 'mkcert.key') },
});

function load(source: TlsSource, certPath: string, keyPath: string): TlsBundle | null {
  if (!existsSync(certPath) || !existsSync(keyPath)) return null;
  const cert = readFileSync(certPath);
  const key = readFileSync(keyPath);
  const x509 = new X509Certificate(cert);
  const san = (x509.subjectAltName ?? '').split(',').map((s) => s.trim());
  return {
    source,
    cert,
    key,
    certPath,
    keyPath,
    dnsNames: san.filter((s) => s.startsWith('DNS:')).map((s) => s.slice(4)),
    ipAddresses: san.filter((s) => s.startsWith('IP Address:')).map((s) => s.slice(11)),
    validTo: new Date(x509.validTo),
  };
}

/** Finds the certificate to serve. Order for `auto`: Tailscale, then mkcert. */
export function resolveTls(opts: TlsOptions): TlsBundle | null {
  if (opts.mode === 'none') return null;
  const files = certFiles(opts.rootDir);

  if (opts.mode === 'custom') {
    if (!opts.certPath || !opts.keyPath) throw new Error('TLS_MODE=custom needs TLS_CERT and TLS_KEY');
    const abs = (p: string) => (isAbsolute(p) ? p : join(opts.rootDir, p));
    const bundle = load('custom', abs(opts.certPath), abs(opts.keyPath));
    if (!bundle) throw new Error(`TLS files not found: ${opts.certPath}, ${opts.keyPath}`);
    return bundle;
  }

  const order: Array<'tailscale' | 'mkcert'> = opts.mode === 'auto' ? ['tailscale', 'mkcert'] : [opts.mode];
  for (const source of order) {
    const bundle = load(source, files[source].cert, files[source].key);
    if (bundle) return bundle;
  }
  return null;
}

export const daysLeft = (b: TlsBundle) => (b.validTo.getTime() - Date.now()) / 86_400_000;

/** Name Tailscale will issue a certificate for, e.g. mindlab02-1.tailnet.ts.net. */
export async function tailscaleCertDomain(): Promise<string | null> {
  try {
    const { stdout } = await run('tailscale', ['status', '--json'], { windowsHide: true, timeout: 5000 });
    const status = JSON.parse(stdout) as { CertDomains?: string[] };
    return status.CertDomains?.[0] ?? null;
  } catch {
    return null;
  }
}

/**
 * Fetches or renews the Tailscale certificate (Let's Encrypt, 90-day lifetime)
 * into certs/. `tailscale cert` reuses a cached certificate until it is close to
 * expiry, so calling this often is cheap.
 */
export async function fetchTailscaleCert(rootDir: string): Promise<{ ok: boolean; domain?: string; message: string }> {
  const domain = await tailscaleCertDomain();
  if (!domain) {
    return {
      ok: false,
      message: 'Tailscale is not running, or HTTPS certificates are off for this tailnet (admin console → DNS).',
    };
  }
  const files = certFiles(rootDir).tailscale;
  try {
    await run('tailscale', ['cert', '--cert-file', files.cert, '--key-file', files.key, domain], {
      windowsHide: true,
      timeout: 60_000,
    });
    return { ok: true, domain, message: `Certificate for ${domain} saved to certs/` };
  } catch (err) {
    const text = err instanceof Error ? err.message : String(err);
    const hint = /access denied|permission|operator/i.test(text)
      ? ' Run "pnpm certs" from an Administrator terminal once.'
      : '';
    return { ok: false, domain, message: `tailscale cert failed: ${text.split('\n')[0]}${hint}` };
  }
}
