import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION, type ServerMessage } from '@snapdeck/shared';
import { MockOSAdapter } from '../src/adapters/os';
import { ROOT_DIR } from '../src/config';
import { createApp } from '../src/http';
import { Pairing } from '../src/pairing/pairing';
import { initialState, loadDecks } from '../src/state/initial';
import { Store } from '../src/state/store';

let app: FastifyInstance;
let base: string;
let pairing: Pairing;
let store: Store;
let tmp: string;

beforeAll(async () => {
  tmp = mkdtempSync(join(tmpdir(), 'snapdeck-test-'));
  store = new Store(initialState('Test', loadDecks(join(ROOT_DIR, 'config', 'decks.json'))));
  pairing = new Pairing({ file: join(tmp, 'devices.json'), codeTtlMs: 60_000 });
  ({ app } = await createApp({
    store,
    pairing,
    os: new MockOSAdapter(),
    tls: null,
    serverName: 'Test',
    clientDist: join(tmp, 'no-dist'),
    publicUrl: () => 'http://localhost',
  }));
  await app.listen({ host: '127.0.0.1', port: 0 });
  const addr = app.server.address();
  if (!addr || typeof addr === 'string') throw new Error('no address');
  base = `127.0.0.1:${addr.port}`;
});

afterAll(async () => {
  await app.close();
  rmSync(tmp, { recursive: true, force: true });
});

async function pair(deviceId: string, code = pairing.code.code) {
  const res = await fetch(`http://${base}/api/pair`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code, deviceId, deviceName: 'Test iPhone', role: 'phone' }),
  });
  return { status: res.status, body: (await res.json()) as { token?: string; error?: string } };
}

/** Minimal client that queues messages so tests can await them in order. */
function connect() {
  const ws = new WebSocket(`ws://${base}/ws`);
  const queue: ServerMessage[] = [];
  const waiters: Array<(m: ServerMessage) => void> = [];
  ws.addEventListener('message', (e) => {
    const msg = JSON.parse(String(e.data)) as ServerMessage;
    const w = waiters.shift();
    if (w) w(msg);
    else queue.push(msg);
  });
  const next = () =>
    new Promise<ServerMessage>((resolve, reject) => {
      const m = queue.shift();
      if (m) return resolve(m);
      const t = setTimeout(() => reject(new Error('timed out waiting for message')), 2000);
      waiters.push((msg) => {
        clearTimeout(t);
        resolve(msg);
      });
    });
  const opened = new Promise<void>((resolve, reject) => {
    ws.addEventListener('open', () => resolve());
    ws.addEventListener('error', () => reject(new Error('ws error')));
  });
  const closed = new Promise<number>((resolve) => ws.addEventListener('close', (e) => resolve(e.code)));
  return { ws, next, opened, closed, send: (m: unknown) => ws.send(JSON.stringify(m)) };
}

describe('pairing API', () => {
  it('rejects a wrong code', async () => {
    const wrong = pairing.code.code === '000000' ? '111111' : '000000';
    const r = await pair('device-wrong', wrong);
    expect(r.status).toBe(401);
    expect(r.body.error).toBe('invalid_code');
  });

  it('issues a token for the current code, and the code can be reused (Safari + Home Screen app)', async () => {
    const a = await pair('device-a');
    const b = await pair('device-b');
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(a.body.token).toMatch(/^[\w-]{40,}$/);
  });

  it('locks out an IP after 5 failures', async () => {
    const p = new Pairing({ file: join(tmp, 'lock.json'), codeTtlMs: 60_000 });
    const wrong = p.code.code === '000000' ? '111111' : '000000';
    const req = { code: wrong, deviceId: 'device-x', deviceName: 'x', role: 'phone' as const };
    for (let i = 0; i < 5; i++) expect(p.pair(req, '10.0.0.9').ok).toBe(false);
    const locked = p.pair({ ...req, code: p.code.code }, '10.0.0.9');
    expect(locked).toMatchObject({ ok: false, error: 'too_many_attempts' });
    expect(p.pair({ ...req, code: p.code.code }, '10.0.0.10').ok).toBe(true);
  });
});

describe('static app shell', () => {
  it('404s missing asset files instead of serving index.html', async () => {
    const dist = join(tmp, 'dist');
    const { mkdirSync, writeFileSync } = await import('node:fs');
    mkdirSync(dist, { recursive: true });
    writeFileSync(join(dist, 'index.html'), '<!doctype html><title>shell</title>');
    const { app: shellApp } = await createApp({
      store,
      pairing,
      os: new MockOSAdapter(),
      tls: null,
      serverName: 'Test',
      clientDist: dist,
      publicUrl: () => 'http://localhost',
    });
    const asset = await shellApp.inject({ method: 'GET', url: '/assets/index-OLD123.js' });
    expect(asset.statusCode).toBe(404);
    const route = await shellApp.inject({ method: 'GET', url: '/some/page?x=1' });
    expect(route.statusCode).toBe(200);
    expect(route.body).toContain('shell');
    // A bundle written after startup (rebuild while running) is still served.
    mkdirSync(join(dist, 'assets'), { recursive: true });
    writeFileSync(join(dist, 'assets', 'index-NEW456.js'), 'console.log(1)');
    const fresh = await shellApp.inject({ method: 'GET', url: '/assets/index-NEW456.js' });
    expect(fresh.statusCode).toBe(200);
    expect(fresh.headers['cache-control']).toContain('immutable');
    const api = await shellApp.inject({ method: 'GET', url: '/api/health' });
    expect(api.json()).toMatchObject({ ok: true });
    await shellApp.close();
  });
});

describe('websocket sync', () => {
  it('refuses HELLO with a bad token', async () => {
    const c = connect();
    await c.opened;
    c.send({ type: 'HELLO', protocol: PROTOCOL_VERSION, token: 'x'.repeat(43), deviceId: 'device-a', deviceName: 'A', role: 'phone' });
    expect((await c.next()).type).toBe('ERROR');
    expect(await c.closed).toBe(4001);
  });

  it('hydrates, applies an action with patch-before-ack, and answers PING', async () => {
    const { body } = await pair('device-sync');
    const c = connect();
    const t0 = performance.now();
    await c.opened;
    c.send({ type: 'HELLO', protocol: PROTOCOL_VERSION, token: body.token, deviceId: 'device-sync', deviceName: 'Sync', role: 'tablet' });

    const snap = await c.next();
    const hydrateMs = performance.now() - t0;
    expect(snap.type).toBe('STATE_SNAPSHOT');
    if (snap.type !== 'STATE_SNAPSHOT') return;
    expect(snap.state.decks.pages.system.buttons.length).toBeGreaterThan(0);
    expect(hydrateMs).toBeLessThan(100);
    console.log(`  connect → snapshot: ${hydrateMs.toFixed(1)} ms`);

    const devicesPatch = await c.next();
    expect(devicesPatch).toMatchObject({ type: 'STATE_PATCH', patch: { devices: [{ deviceId: 'device-sync', role: 'tablet' }] } });

    const before = store.state.system.volume;
    c.send({ type: 'ACTION', id: 'act-1', action: { type: 'system.volume.step', delta: 10 } });
    const patch = await c.next();
    const ack = await c.next();
    expect(patch).toMatchObject({ type: 'STATE_PATCH', patch: { system: { volume: Math.min(100, before + 10) } } });
    expect(ack).toEqual({ type: 'ACTION_ACK', id: 'act-1', ok: true });

    c.send({ type: 'ACTION', id: 'act-2', action: { type: 'system.desktop.switch', direction: 'next' } });
    const failed = await c.next();
    expect(failed).toMatchObject({ type: 'ACTION_ACK', id: 'act-2', ok: false });

    c.send({ type: 'PING', t: 42 });
    expect(await c.next()).toMatchObject({ type: 'PONG', t: 42 });

    c.ws.close();
    await c.closed;
  });

  it('replaces the stale socket when the same device reconnects (wake from sleep)', async () => {
    const { body } = await pair('device-wake');
    const hello = { type: 'HELLO', protocol: PROTOCOL_VERSION, token: body.token, deviceId: 'device-wake', deviceName: 'Wake', role: 'phone' };

    const first = connect();
    await first.opened;
    first.send(hello);
    expect((await first.next()).type).toBe('STATE_SNAPSHOT');

    const second = connect();
    await second.opened;
    second.send(hello);
    expect((await second.next()).type).toBe('STATE_SNAPSHOT');
    expect(await first.closed).toBe(4003);

    await new Promise((r) => setTimeout(r, 20));
    expect(store.state.devices.filter((d) => d.deviceId === 'device-wake')).toHaveLength(1);
    second.ws.close();
    await second.closed;
    await new Promise((r) => setTimeout(r, 20));
    expect(store.state.devices.some((d) => d.deviceId === 'device-wake')).toBe(false);
  });
});
