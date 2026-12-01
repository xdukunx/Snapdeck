import { join } from 'node:path';
import { MockOSAdapter, type OSAdapter } from './adapters/os';
import { WindowsOSAdapter } from './adapters/windows/adapter';
import { HelperProcess, ensureHelperBuilt } from './adapters/windows/helper';
import { loadApps, type AppsConfig } from './apps';
import { endpoints, printBanner, printCode } from './banner';
import { loadConfig } from './config';
import { ConfigWatcher } from './config-watch';
import { advertise } from './discovery/mdns';
import { createApp } from './http';
import { getAddresses } from './net';
import { Pairing } from './pairing/pairing';
import { initialState, loadDecks } from './state/initial';
import { Store } from './state/store';
import { SystemMonitor } from './system-monitor';
import { daysLeft, fetchTailscaleCert, resolveTls } from './tls';

const config = loadConfig();
const log = (msg: string) => console.log(msg);

// Keep the Tailscale certificate fresh (Let's Encrypt, 90 days). Cheap when still valid.
if (config.tlsMode === 'auto' || config.tlsMode === 'tailscale') {
  const existing = resolveTls({ rootDir: config.rootDir, mode: 'tailscale' });
  if (existing && daysLeft(existing) < 14) {
    const r = await fetchTailscaleCert(config.rootDir);
    log(`[tls] ${r.message}`);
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

let apps: AppsConfig = loadApps(config.appsPath);

async function createOsAdapter(): Promise<OSAdapter> {
  if (config.osAdapter === 'mock' || process.platform !== 'win32') return new MockOSAdapter();
  try {
    const exe = await ensureHelperBuilt(config.rootDir);
    const helper = new HelperProcess(exe, log);
    helper.start();
    await helper.call('ping');
    return new WindowsOSAdapter(helper.call, () => apps, undefined, () => helper.dispose());
  } catch (err) {
    log(`[os] Windows adapter unavailable, using mock: ${err instanceof Error ? err.message : err}`);
    return new MockOSAdapter();
  }
}

const os = await createOsAdapter();
const net = getAddresses();
const state = initialState(config.serverName, loadDecks(config.decksPath));
state.system.adapter = os.kind;
try {
  const v = await os.getVolume();
  state.system.volume = v.volume;
  state.system.muted = v.muted;
} catch {
  // The monitor retries.
}
const store = new Store(state);
const pairing = new Pairing({ file: join(config.dataDir, 'devices.json'), codeTtlMs: config.pairCodeTtlMs });

const { app, hub } = await createApp({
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

const monitor = new SystemMonitor(store, os, 400, (m) => app.log.warn(m));
monitor.start();

const watcher = new ConfigWatcher(({ file, ok, error }) => {
  if (ok) {
    app.log.info(`${file} reloaded`);
    hub.notice('info', `${file} reloaded`);
  } else {
    app.log.error(`${file}: ${error}`);
    hub.notice('error', `${file} has an error; keeping the previous version. ${error?.split('\n')[1]?.trim() ?? ''}`);
  }
});
watcher.add({ path: config.decksPath, load: loadDecks, apply: (decks) => store.update({ decks }) });
watcher.add({ path: config.appsPath, load: loadApps, apply: (a) => (apps = a) });

const mdns = advertise({ name: config.serverName, port: config.port, lanIp: net.lan, secure: !!tls });

pairing.on('rotate', printCode);
pairing.start();
await printBanner({ name: config.serverName, port: config.port, devPort: config.clientDevPort, tls, net, code: pairing.code });
log(`  OS adapter: ${os.kind}${os.kind === 'mock' ? ' (system keys are simulated)' : ''}\n`);

let closing = false;
async function shutdown(signal: string) {
  if (closing) return;
  closing = true;
  app.log.info(`${signal}: shutting down`);
  pairing.stop();
  monitor.stop();
  watcher.close();
  await Promise.allSettled([mdns.stop(), app.close(), os.dispose?.()]);
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
