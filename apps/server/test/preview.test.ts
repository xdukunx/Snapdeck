import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PreviewFrameMsg } from '@snapdeck/shared';
import { MockOSAdapter } from '../src/adapters/os';
import { ROOT_DIR } from '../src/config';
import { createApp } from '../src/http';
import { PreviewService, type Screenshotter } from '../src/obs/preview';
import { Pairing } from '../src/pairing/pairing';
import { initialState, loadDecks } from '../src/state/initial';
import { Store } from '../src/state/store';

const decks = loadDecks(join(ROOT_DIR, 'config', 'decks.json'));
const tmp = mkdtempSync(join(tmpdir(), 'snapdeck-preview-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

function obsStore(connected = true) {
  const store = new Store(initialState('t', decks));
  store.update((s) => ({
    obs: {
      ...s.obs,
      connected,
      studioMode: true,
      programScene: 'Cam 1',
      previewScene: 'Cam 2',
      scenes: [{ name: 'Cam 1' }, { name: 'Cam 2' }, { name: 'BRB' }],
    },
  }));
  return store;
}

function fakeShooter() {
  const shots: Array<[string, number]> = [];
  const shooter: Screenshotter = {
    async screenshot(source, width) {
      shots.push([source, width]);
      return `data:image/jpeg;base64,${source}`;
    },
  };
  return { shots, shooter };
}

const sink = (buffered = 0) => {
  const frames: PreviewFrameMsg[] = [];
  return { frames, send: (f: string) => frames.push(JSON.parse(f)), buffered: () => buffered };
};

describe('PreviewService (Tier 1)', () => {
  it('captures nothing until someone subscribes', async () => {
    const { shots, shooter } = fakeShooter();
    const p = new PreviewService(obsStore(), shooter);
    await p.tick();
    expect(shots).toEqual([]);
    expect(p.active).toBe(false);
    p.dispose();
  });

  it('sends program, preview and a rotating scene thumbnail at half width', async () => {
    const { shots, shooter } = fakeShooter();
    const p = new PreviewService(obsStore(), shooter);
    const s = sink();
    const unsub = p.subscribe(s, { fps: 1, width: 640, scenes: true });
    await new Promise((r) => setTimeout(r, 20)); // first tick runs on subscribe
    await p.tick();
    expect(p.active).toBe(true);
    const slots = s.frames.map((f) => `${f.slot}:${f.scene}`);
    expect(slots).toContain('program:Cam 1');
    expect(slots).toContain('preview:Cam 2');
    expect(slots.filter((x) => x.startsWith('scene:'))).toEqual(['scene:Cam 1', 'scene:Cam 2']);
    expect(shots.find(([src, w]) => src === 'Cam 1' && w === 320)).toBeTruthy();
    unsub();
    expect(p.active).toBe(false);
    p.dispose();
  });

  it('Live HD: scene tiles only, two per round, when nobody wants Program/Preview', async () => {
    const { shots, shooter } = fakeShooter();
    const p = new PreviewService(obsStore(), shooter);
    const s = sink();
    p.subscribe(s, { fps: 1, width: 800, scenes: true, main: false });
    await new Promise((r) => setTimeout(r, 20));
    expect(s.frames.every((f) => f.slot === 'scene')).toBe(true);
    expect(s.frames.map((f) => f.scene)).toEqual(['Cam 1', 'Cam 2']);
    expect(shots.every(([, w]) => w === 400)).toBe(true);
    p.dispose();
  });

  it('stops while OBS is disconnected and resumes when it is back', async () => {
    const store = obsStore(false);
    const { shooter } = fakeShooter();
    const p = new PreviewService(store, shooter);
    p.subscribe(sink(), { fps: 2, width: 320, scenes: false });
    expect(p.active).toBe(false);
    store.update((s) => ({ obs: { ...s.obs, connected: true } }));
    expect(p.active).toBe(true);
    store.update((s) => ({ obs: { ...s.obs, connected: false } }));
    expect(p.active).toBe(false);
    p.dispose();
  });

  it('skips sockets with a full send buffer', async () => {
    const { shooter } = fakeShooter();
    const p = new PreviewService(obsStore(), shooter);
    const slow = sink(10 * 1024 * 1024);
    const fast = sink(0);
    p.subscribe(slow, { fps: 1, width: 320, scenes: false });
    p.subscribe(fast, { fps: 1, width: 320, scenes: false });
    await new Promise((r) => setTimeout(r, 20));
    expect(slow.frames).toHaveLength(0);
    expect(fast.frames.length).toBeGreaterThan(0);
    p.dispose();
  });

  it('never overlaps captures', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const slowShooter: Screenshotter = {
      async screenshot() {
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((r) => setTimeout(r, 30));
        inFlight--;
        return 'data:,';
      },
    };
    const p = new PreviewService(obsStore(), slowShooter);
    p.subscribe(sink(), { fps: 1, width: 320, scenes: false });
    await Promise.all([p.tick(), p.tick(), p.tick()]);
    // One round = program + preview in parallel, never two rounds at once.
    expect(maxInFlight).toBeLessThanOrEqual(2);
    p.dispose();
  });
});

describe('WHEP proxy (Tier 2)', () => {
  let upstream: Server;
  let upstreamUrl = '';
  let lastOffer = '';

  beforeAll(async () => {
    upstream = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        lastOffer = body;
        res.writeHead(201, { 'content-type': 'application/sdp' });
        res.end('v=0\r\no=- answer\r\n');
      });
    });
    await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', r));
    const a = upstream.address();
    upstreamUrl = `http://127.0.0.1:${typeof a === 'object' && a ? a.port : 0}/api/webrtc?src=multiview`;
  });
  afterAll(() => upstream.close());

  async function appWith(whepUrl?: string) {
    const pairing = new Pairing({ file: join(tmp, `whep-${Math.random()}.json`), codeTtlMs: 60_000 });
    const r = pairing.pair({ code: pairing.code.code, deviceId: 'ipad-1234', deviceName: 'iPad', role: 'tablet' }, '1.1.1.1');
    if (!r.ok) throw new Error('pair failed');
    const { app } = await createApp({
      store: new Store(initialState('t', decks)),
      pairing,
      os: new MockOSAdapter(),
      tls: null,
      serverName: 't',
      clientDist: join(tmp, 'none'),
      publicUrl: () => 'http://x',
      whepUrl,
    });
    return { app, token: r.token };
  }

  const offer = 'v=0\r\no=- offer\r\n';

  it('requires a paired device', async () => {
    const { app } = await appWith(upstreamUrl);
    const res = await app.inject({ method: 'POST', url: '/api/whep', headers: { 'content-type': 'application/sdp' }, payload: offer });
    expect(res.statusCode).toBe(401);
    await app.close();
  });

  it('forwards the offer and returns the answer', async () => {
    const { app, token } = await appWith(upstreamUrl);
    const res = await app.inject({
      method: 'POST',
      url: '/api/whep',
      headers: { 'content-type': 'application/sdp', authorization: `Bearer ${token}`, 'x-snapdeck-device': 'ipad-1234' },
      payload: offer,
    });
    expect(res.statusCode).toBe(201);
    expect(res.headers['content-type']).toContain('application/sdp');
    expect(res.body).toContain('answer');
    expect(lastOffer).toBe(offer);
    await app.close();
  });

  it('explains when go2rtc is not running', async () => {
    const { app, token } = await appWith('http://127.0.0.1:9/whep');
    const res = await app.inject({
      method: 'POST',
      url: '/api/whep',
      headers: { 'content-type': 'application/sdp', authorization: `Bearer ${token}`, 'x-snapdeck-device': 'ipad-1234' },
      payload: offer,
    });
    expect(res.statusCode).toBe(502);
    expect(res.json()).toMatchObject({ error: 'whep_unreachable' });
    await app.close();
  });

  it('is off unless WHEP_URL is set', async () => {
    const { app, token } = await appWith(undefined);
    const res = await app.inject({
      method: 'POST',
      url: '/api/whep',
      headers: { 'content-type': 'application/sdp', authorization: `Bearer ${token}`, 'x-snapdeck-device': 'ipad-1234' },
      payload: offer,
    });
    expect(res.statusCode).toBe(404);
    await app.close();
  });
});
