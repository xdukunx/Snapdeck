import { existsSync } from 'node:fs';
import { join } from 'node:path';
import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import Fastify, { LogController, type FastifyInstance, type FastifyServerOptions } from 'fastify';
import QRCode from 'qrcode';
import { PairRequestSchema, type PairErrorResponse, type PairResponse } from '@snapdeck/shared';
import type { OSAdapter } from './adapters/os';
import { MAX_LOGO_BYTES, type Graphics } from './graphics/graphics';
import type { ObsBridge } from './obs/bridge';
import { PreviewService } from './obs/preview';
import type { Pairing } from './pairing/pairing';
import type { Store } from './state/store';
import type { TlsBundle } from './tls';
import { Hub } from './ws/hub';

export interface AppDeps {
  store: Store;
  pairing: Pairing;
  os: OSAdapter;
  obs?: ObsBridge;
  graphics?: Graphics;
  tls: TlsBundle | null;
  serverName: string;
  clientDist: string;
  /** URL phones should open; shown on /host. */
  publicUrl: () => string;
  /** go2rtc / MediaMTX WHEP endpoint on this PC, e.g. http://127.0.0.1:1984/api/webrtc?src=multiview */
  whepUrl?: string;
  /** Runs before each WHEP offer is forwarded (opens the Multiview projector). */
  beforeWhep?: () => Promise<void>;
  logger?: FastifyServerOptions['logger'];
}

const LOCAL_IPS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

export async function createApp(deps: AppDeps): Promise<{ app: FastifyInstance; hub: Hub }> {
  const base: FastifyServerOptions = {
    logger: deps.logger ?? false,
    // The Vite dev server proxies /api and /ws from localhost with X-Forwarded-For,
    // so trust that header only when the connection itself comes from this machine.
    trustProxy: ['127.0.0.1', '::1'],
    // Per-request lines would flood the log on every static asset; we log events instead.
    logController: new LogController({ disableRequestLogging: true }),
  };
  // Fastify's overloads type HTTP and HTTPS servers separately; both behave the same for us.
  const opts = deps.tls ? { ...base, https: { key: deps.tls.key, cert: deps.tls.cert } } : base;
  const app = Fastify(opts as FastifyServerOptions) as unknown as FastifyInstance;

  const preview = deps.obs ? new PreviewService(deps.store, deps.obs) : undefined;
  const hub = new Hub({ store: deps.store, pairing: deps.pairing, os: deps.os, obs: deps.obs, graphics: deps.graphics, preview, log: app.log });
  app.addHook('onClose', async () => {
    hub.close();
    preview?.dispose();
  });

  await app.register(fastifyWebsocket, {
    options: { maxPayload: 64 * 1024, perMessageDeflate: false },
  });

  app.get('/ws', { websocket: true }, (socket, req) => hub.accept(socket, req.ip));

  app.get('/api/health', async () => ({
    ok: true,
    name: deps.serverName,
    version: deps.store.state.server.version,
    tls: deps.tls?.source ?? 'none',
    clients: hub.size,
  }));

  app.post('/api/pair', async (req, reply) => {
    const parsed = PairRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'bad_request' } satisfies PairErrorResponse);
    }
    const result = deps.pairing.pair(parsed.data, req.ip);
    if (!result.ok) {
      const status = result.error === 'too_many_attempts' ? 429 : 401;
      return reply.code(status).send({ error: result.error, retryAfterSec: result.retryAfterSec } satisfies PairErrorResponse);
    }
    app.log.info({ device: parsed.data.deviceName, role: parsed.data.role, ip: req.ip }, 'device paired');
    return { token: result.token, serverName: deps.serverName } satisfies PairResponse;
  });

  // ---- Tier 2 live preview: WHEP signaling proxy ----
  // The browser POSTs its SDP offer here (same origin, so no mixed content or
  // CORS), we forward it to go2rtc/MediaMTX on loopback and return the answer.
  // Media then flows directly between the phone and go2rtc over UDP/TCP.
  app.addContentTypeParser('application/sdp', { parseAs: 'string', bodyLimit: 64 * 1024 }, (_req, body, done) =>
    done(null, body),
  );
  app.post('/api/whep', async (req, reply) => {
    if (!deps.whepUrl) return reply.code(404).send({ error: 'whep_not_configured' });
    const token = String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
    const deviceId = String(req.headers['x-snapdeck-device'] ?? '');
    if (!token || !deviceId || !deps.pairing.verify(deviceId, token)) return reply.code(401).send({ error: 'unauthorized' });
    if (typeof req.body !== 'string' || !req.body.startsWith('v=0')) return reply.code(400).send({ error: 'bad_offer' });
    // e.g. open the OBS Multiview projector that go2rtc captures, if it is not open yet.
    await deps.beforeWhep?.().catch((err) => app.log.warn(`before WHEP: ${err instanceof Error ? err.message : err}`));

    let upstream: Response;
    try {
      upstream = await fetch(deps.whepUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/sdp' },
        body: req.body,
        signal: AbortSignal.timeout(5000),
      });
    } catch (err) {
      app.log.warn(`WHEP upstream unreachable: ${err instanceof Error ? err.message : err}`);
      return reply.code(502).send({ error: 'whep_unreachable', hint: 'Is go2rtc / MediaMTX running?' });
    }
    const answer = await upstream.text();
    if (!upstream.ok || !answer.startsWith('v=0')) {
      return reply.code(502).send({ error: 'whep_rejected', status: upstream.status, detail: answer.slice(0, 200) });
    }
    return reply.code(201).type('application/sdp').header('cache-control', 'no-store').send(answer);
  });

  // ---- Graphics: logo upload (too big for a WebSocket action) ----
  app.addContentTypeParser(['image/png', 'image/jpeg', 'image/webp'], { parseAs: 'buffer', bodyLimit: MAX_LOGO_BYTES }, (_req, body, done) =>
    done(null, body),
  );
  app.post('/api/graphics/logo', async (req, reply) => {
    if (!deps.graphics) return reply.code(404).send({ error: 'graphics_unavailable' });
    const token = String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
    const deviceId = String(req.headers['x-snapdeck-device'] ?? '');
    if (!token || !deviceId || !deps.pairing.verify(deviceId, token)) return reply.code(401).send({ error: 'unauthorized' });
    if (!Buffer.isBuffer(req.body)) return reply.code(415).send({ error: 'png_jpeg_or_webp_only' });
    try {
      deps.graphics.setLogo(req.body);
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : 'bad_image' });
    }
    return { ok: true, logo: deps.store.state.graphics.logo };
  });

  // The logo for previews in the app (an <img> cannot send the device token; a logo is not secret).
  app.get('/api/graphics/logo', async (_req, reply) => {
    const logo = deps.graphics?.logo();
    if (!logo) return reply.code(404).send({ error: 'no_logo' });
    return reply.type(logo.type).header('cache-control', 'public, max-age=31536000, immutable').send(logo.data);
  });

  // Desktop-only pairing page: QR + code. Never reachable from other machines.
  app.get('/host', async (req, reply) => {
    if (!LOCAL_IPS.has(req.ip)) return reply.code(403).send('Open this page on the PC running Snapdeck.');
    const { code, expiresAt } = deps.pairing.code;
    const url = `${deps.publicUrl()}/?pair=${code}`;
    const svg = await QRCode.toString(url, { type: 'svg', margin: 1, color: { dark: '#f4f4f5', light: '#00000000' } });
    return reply.type('text/html').header('cache-control', 'no-store').send(hostPage(deps.serverName, url, code, expiresAt, svg));
  });

  const indexHtml = join(deps.clientDist, 'index.html');
  if (existsSync(indexHtml)) {
    await app.register(fastifyStatic, {
      root: deps.clientDist,
      prefix: '/',
      // Resolve files per request: with wildcard:false only files present at
      // startup get routes, so a rebuild while running would 404 the new bundles.
      wildcard: true,
      setHeaders(reply, path) {
        if (/[\\/]assets[\\/]/.test(path)) reply.header('cache-control', 'public, max-age=31536000, immutable');
        else reply.header('cache-control', 'no-cache');
      },
    });
    // SPA fallback for page routes only. A missing file (e.g. an old hashed
    // bundle during a rebuild) must 404, never come back as index.html: the
    // browser would reject HTML as a module script and render a blank page.
    app.setNotFoundHandler((req, reply) => {
      const path = req.url.split('?')[0] ?? '/';
      const isFile = /\.[a-z0-9]+$/i.test(path);
      if (req.method === 'GET' && !isFile && !path.startsWith('/api') && !path.startsWith('/ws')) {
        return reply.header('cache-control', 'no-cache').sendFile('index.html');
      }
      return reply.code(404).send({ error: 'not_found' });
    });
  } else {
    app.get('/', async (_req, reply) =>
      reply
        .type('text/html')
        .send(
          '<!doctype html><meta name=viewport content="width=device-width"><body style="font:16px system-ui;padding:24px;background:#0a0a0b;color:#e4e4e7">' +
            '<h1>Snapdeck server is running</h1><p>The PWA has not been built yet. Run <code>pnpm build</code>, or use <code>pnpm dev</code> and open the Vite URL.</p>',
        ),
    );
  }

  return { app, hub };
}

function hostPage(name: string, url: string, code: string, expiresAt: number, svg: string): string {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${esc(name)} · Pair a device</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0a0a0b;color:#e4e4e7;font:16px system-ui,sans-serif}
main{text-align:center;max-width:420px;padding:24px}
.qr{width:280px;height:280px;margin:0 auto 24px}
.code{font:600 48px ui-monospace,monospace;letter-spacing:.2em;margin:8px 0}
.muted{color:#a1a1aa;font-size:14px}
a{color:#a1a1aa;word-break:break-all}
</style></head><body><main>
<div class="qr">${svg}</div>
<div class="muted">Pairing code</div>
<div class="code">${code}</div>
<p class="muted">Scan with the iPhone or iPad camera, or type the code in the installed app.<br>
Rotates at <span id="t"></span>; this page refreshes itself.</p>
<p class="muted"><a href="${esc(url)}">${esc(url)}</a></p>
</main><script>
const exp=${expiresAt};document.getElementById('t').textContent=new Date(exp).toLocaleTimeString();
setTimeout(()=>location.reload(),Math.max(1000,exp-Date.now()+500));
</script></body></html>`;
}
