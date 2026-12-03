import { join } from 'node:path';
import { MockOSAdapter, type OSAdapter } from './adapters/os';
import { WindowsOSAdapter } from './adapters/windows/adapter';
import { HelperProcess, ensureHelperBuilt } from './adapters/windows/helper';
import { loadApps, type AppsConfig } from './apps';
import { endpoints, printBanner, printCode } from './banner';
import { loadConfig } from './config';
import { ConfigWatcher } from './config-watch';
import { advertise } from './discovery/mdns';
import { Graphics } from './graphics/graphics';
import { createOverlayServer } from './graphics/overlay';
import { createApp } from './http';
import { getAddresses } from './net';
import { AutoMode } from './obs/auto-mode';
import { ObsBridge } from './obs/bridge';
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
const state = initialState(config.serverName, loadDecks(config.decksPath), {
  screenshots: config.obsEnabled,
  whep: !!config.whepUrl,
  liveLayout: 'hd',
});
state.system.adapter = os.kind;
try {
  const v = await os.getVolume();
  state.system.volume = v.volume;
  state.system.muted = v.muted;
} catch {
  // The monitor retries.
}
const overlayUrl = `http://127.0.0.1:${config.overlayPort}/overlay`;
state.graphics.overlayUrl = overlayUrl;
const store = new Store(state);
const graphics = new Graphics(store, join(config.dataDir, 'graphics.json'));
graphics.load();
const pairing = new Pairing({ file: join(config.dataDir, 'devices.json'), codeTtlMs: config.pairCodeTtlMs });

// The hub is created by createApp below; notices raised before then are dropped.
let notify: (level: 'info' | 'warn' | 'error', text: string) => void = () => {};
const obs = config.obsEnabled
  ? new ObsBridge(store, {
      url: config.obsUrl,
      password: config.obsPassword,
      log: (level, msg) => log(`[obs] ${msg}`),
      notice: (level, text) => notify(level, text),
      ftbScene: config.ftbScene,
      ftbMs: config.ftbMs,
      overlayUrl,
    })
  : undefined;

/** HD = Preview | Program at full size (WHEP_URL ...src=hd); otherwise the OBS Multiview picture. */
const liveLayout: 'hd' | 'multiview' = /[?&]src=multiview(_gdi)?(&|$)/.test(config.whepUrl) ? 'multiview' : 'hd';
state.server.features.liveLayout = liveLayout;

/**
 * Live preview captures OBS projector windows. Before an iPad's WHEP offer is
 * forwarded, make sure they exist: open any that are missing through OBS and
 * wait for them to appear. For Live HD, also size Preview and Program to
 * exactly 1280x720 and park them off-screen (OBS keeps rendering them there
 * and Windows Graphics Capture still reads them).
 */
async function ensureLiveProjectors(): Promise<void> {
  if (!obs?.connected || !os.hasWindow || !config.whepUrl || /[?&]src=test(&|$)/.test(config.whepUrl)) return;
  const wanted: Array<{ kind: 'preview' | 'program' | 'multiview'; title: string }> =
    liveLayout === 'hd'
      ? [
          { kind: 'preview', title: config.previewWindow },
          { kind: 'program', title: config.programWindow },
        ]
      : [{ kind: 'multiview', title: config.multiviewWindow }];

  for (const w of wanted) {
    if (await os.hasWindow(w.title)) continue;
    await obs.openProjector(w.kind);
    let appeared = false;
    for (let i = 0; i < 15 && !appeared; i++) {
      await new Promise((r) => setTimeout(r, 100));
      appeared = await os.hasWindow(w.title);
    }
    log(
      appeared
        ? `[preview] opened the OBS ${w.kind} projector for Live preview`
        : `[preview] asked OBS for a ${w.kind} projector, but no window titled "${w.title}" appeared (set ${w.kind.toUpperCase()}_WINDOW if OBS uses another language)`,
    );
  }
  if (liveLayout === 'hd' && os.parkWindow) {
    for (const w of wanted) await os.parkWindow(w.title, 1280, 720).catch(() => {});
  }
}

const { app, hub } = await createApp({
  store,
  pairing,
  os,
  obs,
  graphics,
  tls,
  serverName: config.serverName,
  clientDist: config.clientDist,
  publicUrl: () => endpoints(config.port, tls, net).primary,
  whepUrl: config.whepUrl || undefined,
  beforeWhep: ensureLiveProjectors,
  logger: {
    level: process.env.LOG_LEVEL ?? 'info',
    transport: process.stdout.isTTY ? { target: 'pino-pretty', options: { ignore: 'pid,hostname', translateTime: 'HH:MM:ss' } } : undefined,
  },
});

await app.listen({ host: '0.0.0.0', port: config.port });
// OBS loads the graphics from here. Loopback only: nothing else on the network can reach it.
const overlay = await createOverlayServer(store, graphics);
await overlay.listen({ host: '127.0.0.1', port: config.overlayPort }).catch((err) => {
  log(`[graphics] overlay page unavailable on port ${config.overlayPort}: ${err instanceof Error ? err.message : err}`);
});
notify = (level, text) => hub.notice(level, text);

const monitor = new SystemMonitor(store, os, 400, (m) => app.log.warn(m), () => obs?.poke());
monitor.start();
obs?.start();
const autoMode = new AutoMode(store, config.autoBroadcast, 20_000, (m) => app.log.info(m));
autoMode.start();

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
log(`  OS adapter: ${os.kind}${os.kind === 'mock' ? ' (system keys are simulated)' : ''}`);
log(`  OBS: ${obs ? `${config.obsUrl} (auto-connects when OBS runs)` : 'disabled'} · Auto Broadcast: ${config.autoBroadcast}`);
log(`  Graphics overlay (OBS browser source): ${overlayUrl}`);
log(`  Live preview: screenshots ${obs ? 'on' : 'off'} · WebRTC ${config.whepUrl ? config.whepUrl : 'off (set WHEP_URL, see docs/live-preview.md)'}\n`);

let closing = false;
async function shutdown(signal: string) {
  if (closing) return;
  closing = true;
  app.log.info(`${signal}: shutting down`);
  pairing.stop();
  monitor.stop();
  autoMode.stop();
  watcher.close();
  graphics.dispose();
  await Promise.allSettled([mdns.stop(), app.close(), overlay.close(), os.dispose?.(), obs?.stop()]);
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
