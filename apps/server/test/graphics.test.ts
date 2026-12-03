import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ActionSchema, applyOptimistic } from '@snapdeck/shared';
import { runAction } from '../src/actions';
import { MockOSAdapter } from '../src/adapters/os';
import { ROOT_DIR } from '../src/config';
import { Graphics } from '../src/graphics/graphics';
import { createOverlayServer, overlayFeed } from '../src/graphics/overlay';
import { initialState, loadDecks } from '../src/state/initial';
import { Store } from '../src/state/store';

const decks = loadDecks(join(ROOT_DIR, 'config', 'decks.json'));

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'snapdeck-gfx-'));
  const file = join(dir, 'graphics.json');
  const store = new Store(initialState('t', decks));
  const graphics = new Graphics(store, file);
  graphics.load();
  return { store, graphics, file };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('Graphics (lower thirds)', () => {
  it('adds, edits and removes lower thirds, and saves them', () => {
    const { store, graphics, file } = setup();
    const a = graphics.add('Alesha Fadhana', 'Host');
    const b = graphics.add('Guest', '');
    graphics.update(b.id, 'Dr. Rina', 'Keynote speaker');
    expect(store.state.graphics.lowerThirds).toEqual([
      { id: a.id, name: 'Alesha Fadhana', title: 'Host' },
      { id: b.id, name: 'Dr. Rina', title: 'Keynote speaker' },
    ]);
    graphics.remove(a.id);
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    expect(saved.lowerThirds).toEqual([{ id: b.id, name: 'Dr. Rina', title: 'Keynote speaker' }]);
    expect(saved).not.toHaveProperty('live');
  });

  it('shows one at a time; pressing the live one hides it', () => {
    const { store, graphics } = setup();
    const a = graphics.add('A', '');
    const b = graphics.add('B', '');
    graphics.toggle(a.id);
    expect(store.state.graphics.live).toBe(a.id);
    graphics.toggle(b.id);
    expect(store.state.graphics.live).toBe(b.id);
    graphics.toggle(b.id);
    expect(store.state.graphics.live).toBeNull();
    graphics.toggle(a.id);
    graphics.remove(a.id);
    expect(store.state.graphics.live).toBeNull();
    expect(() => graphics.toggle('nope')).toThrow(/no longer exists/);
  });

  it('hides by itself after the auto-hide time', () => {
    vi.useFakeTimers();
    const { store, graphics } = setup();
    graphics.settings({ autoHideSec: 8 });
    const a = graphics.add('A', '');
    graphics.toggle(a.id);
    vi.advanceTimersByTime(7900);
    expect(store.state.graphics.live).toBe(a.id);
    vi.advanceTimersByTime(200);
    expect(store.state.graphics.live).toBeNull();
    graphics.dispose();
  });

  it('loads saved items and settings, never what was on air', () => {
    const { file } = setup();
    writeFileSync(file, JSON.stringify({ lowerThirds: [{ id: 'x1', name: 'Saved', title: 'T' }, { bad: 1 }], autoHideSec: 5, style: 'card', accent: '#22c55e', live: 'x1' }));
    const store = new Store(initialState('t', decks));
    new Graphics(store, file).load();
    expect(store.state.graphics).toMatchObject({ lowerThirds: [{ id: 'x1', name: 'Saved', title: 'T' }], autoHideSec: 5, style: 'card', accent: '#22c55e', live: null });
  });

  it('runs through actions, and the client prediction matches', async () => {
    const { store, graphics } = setup();
    const ctx = { store, os: new MockOSAdapter(), graphics };
    await runAction(ActionSchema.parse({ type: 'gfx.lt.add', name: '  Speaker  ', title: 'Panel' }), ctx);
    const id = store.state.graphics.lowerThirds[0]!.id;
    expect(store.state.graphics.lowerThirds[0]!.name).toBe('Speaker');
    for (const action of [
      { type: 'gfx.lt.toggle', id },
      { type: 'gfx.settings', style: 'strap', accent: '#0ea5e9' },
      { type: 'gfx.lt.update', id, name: 'Speaker 2', title: '' },
      { type: 'gfx.lt.hide' },
      { type: 'gfx.lt.remove', id },
    ] as const) {
      const parsed = ActionSchema.parse(action);
      const predicted = applyOptimistic(store.state, parsed);
      await runAction(parsed, ctx);
      expect(store.state.graphics).toEqual(predicted.graphics);
    }
    expect(() => ActionSchema.parse({ type: 'gfx.lt.add', name: '   ', title: '' })).toThrow();
    expect(() => ActionSchema.parse({ type: 'gfx.settings', accent: 'red' })).toThrow();
  });
});

describe('Overlay page (OBS browser source)', () => {
  it('serves the page and streams what is on air', async () => {
    const { store, graphics } = setup();
    const a = graphics.add('On Air Name', 'Title');
    const app = await createOverlayServer(store);
    await app.listen({ host: '127.0.0.1', port: 0 });
    const port = (app.server.address() as { port: number }).port;
    try {
      const page = await fetch(`http://127.0.0.1:${port}/overlay`);
      expect(page.headers.get('content-type')).toContain('text/html');
      expect(await page.text()).toContain("new EventSource('/overlay/events')");

      const ctrl = new AbortController();
      const res = await fetch(`http://127.0.0.1:${port}/overlay/events`, { signal: ctrl.signal });
      expect(res.headers.get('content-type')).toBe('text/event-stream');
      const reader = res.body!.getReader();
      const dec = new TextDecoder();
      let buf = '';
      const nextEvent = async () => {
        for (;;) {
          const m = buf.match(/data: (.*)\n\n/);
          if (m) {
            buf = buf.slice(m.index! + m[0].length);
            return JSON.parse(m[1]!);
          }
          const { value } = await reader.read();
          buf += dec.decode(value);
        }
      };
      expect(await nextEvent()).toEqual({ live: null, style: 'line', accent: '#e11d48', logo: null });
      graphics.toggle(a.id);
      expect(await nextEvent()).toEqual({ live: { id: a.id, name: 'On Air Name', title: 'Title' }, style: 'line', accent: '#e11d48', logo: null });
      ctrl.abort();
    } finally {
      await app.close();
    }
  });

  it('stores a logo, serves it to OBS, and removes it', async () => {
    const { store, graphics } = setup();
    // 1x1 transparent PNG.
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    expect(() => graphics.setLogo(Buffer.from('<svg/>'))).toThrow(/PNG, JPEG or WebP/);
    graphics.setLogo(png);
    const v = store.state.graphics.logo;
    expect(v).toMatch(/^[0-9a-f]{10}$/);
    const app = await createOverlayServer(store, graphics);
    const res = await app.inject({ url: `/overlay/logo?v=${v}` });
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.rawPayload.equals(png)).toBe(true);
    // A restart finds it again.
    const again = new Store(initialState('t', decks));
    new Graphics(again, (graphics as unknown as { file: string }).file).load();
    expect(again.state.graphics.logo).toBe(v);
    await runAction({ type: 'gfx.logo.remove' }, { store, os: new MockOSAdapter(), graphics });
    expect(store.state.graphics.logo).toBeNull();
    expect((await app.inject({ url: '/overlay/logo' })).statusCode).toBe(404);
    await app.close();
  });

  it('feeds only the strap on air', () => {
    const { store, graphics } = setup();
    graphics.add('Not live', '');
    expect(overlayFeed(store.state.graphics).live).toBeNull();
  });
});
