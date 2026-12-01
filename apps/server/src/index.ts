import { join } from 'node:path';
import { MockOSAdapter, type OSAdapter } from './adapters/os';
import { endpoints, printBanner, printCode } from './banner';
import { loadConfig } from './config';
import { advertise } from './discovery/mdns';
import { createApp } from './http';
import { getAddresses } from './net';
import { Pairing } from './pairing/pairing';
import { initialState, loadDecks } from './state/initial';
import { Store } from './state/store';
import { daysLeft, fetchTailscaleCert, resolveTls } from './tls';

const config = loadConfig();

// Keep the Tailscale certificate fresh (Let's Encrypt, 90 days). Cheap when still valid.
if (config.tlsMode === 'auto' || config.tlsMode === 'tailscale') {
  const existing = resolveTls({ rootDir: config.rootDir, mode: 'tailscale' });
  if (existing && daysLeft(existing) < 14) {
    const r = await fetchTailscaleCert(config.rootDir);
    console.log(`[tls] ${r.message}`);
  }
}

const tls = resolveTls({
  rootDir: config.rootDir,
  mode: config.tlsMode,
  certPath: config.tlsCert,
  keyPath: config.tlsKey,
});
if (!tls && config.tlsMode !== 'none' && config.tlsMode !== 'auto') {
  throw new Error(`TLS_MODE=${config.tlsMode} but no certificate found in certs/. Run "pnpm certs".`);
}

const net = getAddresses();
const store = new Store(initialState(config.serverName, loadDecks(config.decksPath)));
const pairing = new Pairing({ file: join(config.dataDir, 'devices.json'), codeTtlMs: config.pairCodeTtlMs });
const os: OSAdapter = new MockOSAdapter();

const { app } = await createApp({
  store,
  pairing,
  os,
  tls,
  serverName: config.serverName,
  clientDist: config.clientDist,
  publicUrl: () => endpoints(config.port, tls, net).primary,
  logger: {
    level: process.env.LOG_LEVEL ?? 'info',
    transport: process.stdout.isTTY ? { target: 'pino-pretty', options: { ignore: 'pid,hostname', translateTime: 'HH:MM:ss' } } : undefined,
  },
});

await app.listen({ host: '0.0.0.0', port: config.port });

const mdns = advertise({ name: config.serverName, port: config.port, lanIp: net.lan, secure: !!tls });

pairing.on('rotate', printCode);
pairing.start();
await printBanner({ name: config.serverName, port: config.port, devPort: config.clientDevPort, tls, net, code: pairing.code });

let closing = false;
async function shutdown(signal: string) {
  if (closing) return;
  closing = true;
  app.log.info(`${signal}: shutting down`);
  pairing.stop();
  await Promise.allSettled([mdns.stop(), app.close(), os.dispose?.()]);
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
