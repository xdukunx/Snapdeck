import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { WindowsOSAdapter } from '../src/adapters/windows/adapter';
import { HelperProcess, cscPath, ensureHelperBuilt } from '../src/adapters/windows/helper';
import { encodeKeys, isLockCombo } from '../src/adapters/windows/keys';
import { MockOSAdapter } from '../src/adapters/os';
import { loadApps, type AppsConfig } from '../src/apps';
import { ROOT_DIR } from '../src/config';
import { ConfigWatcher } from '../src/config-watch';
import { initialState, loadDecks } from '../src/state/initial';
import { Store } from '../src/state/store';
import { SystemMonitor } from '../src/system-monitor';

const tmp = mkdtempSync(join(tmpdir(), 'snapdeck-win-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

function fakeHelper(replies: Record<string, string> = {}) {
  const calls: string[][] = [];
  const call = async (cmd: string, ...args: string[]) => {
    calls.push([cmd, ...args]);
    const r = replies[cmd];
    if (r === undefined) return '';
    if (r.startsWith('ERR:')) throw new Error(r.slice(4));
    return r;
  };
  return { calls, call };
}

const apps: AppsConfig = loadApps(join(ROOT_DIR, 'config', 'apps.json'));

describe('keys', () => {
  it('encodes combos to virtual-key codes', () => {
    expect(encodeKeys(['ctrl', 'win', 'right'])).toBe('11,5B,27');
    expect(encodeKeys(['win', 'shift', 's'])).toBe('5B,10,53');
    expect(encodeKeys(['f13'])).toBe('7C');
    expect(encodeKeys(['playpause'])).toBe('B3');
  });

  it('rejects unknown keys and oversize combos', () => {
    expect(() => encodeKeys(['hyper'])).toThrow(/Unknown key/);
    expect(() => encodeKeys([])).toThrow();
    expect(() => encodeKeys(['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toThrow();
  });

  it('spots Win+L', () => {
    expect(isLockCombo(['win', 'l'])).toBe(true);
    expect(isLockCombo(['L', 'WIN'])).toBe(true);
    expect(isLockCombo(['win', 'd'])).toBe(false);
  });
});

describe('WindowsOSAdapter', () => {
  it('parses volume and foreground window replies', async () => {
    const h = fakeHelper({ 'vol.get': '73|1', fg: '1234\tobs64\tOBS 32.2.2 - Profile: Live' });
    const os = new WindowsOSAdapter(h.call, () => apps);
    expect(await os.getVolume()).toEqual({ volume: 73, muted: true });
    expect(await os.getActiveWindow()).toEqual({ process: 'obs64', title: 'OBS 32.2.2 - Profile: Live' });
  });

  it('maps desktop, snap and layout actions to the right helper commands', async () => {
    const h = fakeHelper();
    const os = new WindowsOSAdapter(h.call, () => apps);
    await os.switchDesktop('next');
    await os.switchDesktop('prev');
    await os.snapWindow('left');
    await os.snapWindow('maximize');
    await os.snapWindow('minimize');
    await os.applyLayout('2');
    await os.applyLayout('ctrl+alt+k');
    await os.sendHotkey(['win', 'l']);
    expect(h.calls).toEqual([
      ['keys', '11,5B,27'],
      ['keys', '11,5B,25'],
      ['keys', '5B,25'],
      ['win', 'max'],
      ['win', 'min'],
      ['keys', '11,5B,12,32'],
      ['keys', '11,12,4B'],
      ['lock'],
    ]);
  });

  it('writes volume as a 0..1 scalar and records the write time', async () => {
    const h = fakeHelper();
    const os = new WindowsOSAdapter(h.call, () => apps);
    const before = Date.now();
    await os.setVolume(42);
    await os.setMuted(true);
    expect(h.calls).toEqual([
      ['vol.set', '0.420'],
      ['mute.set', '1'],
    ]);
    expect(os.lastVolumeWriteAt).toBeGreaterThanOrEqual(before);
  });

  it('focuses a running app instead of launching it', async () => {
    const h = fakeHelper({ focus: '1' });
    const launched: string[] = [];
    const os = new WindowsOSAdapter(h.call, () => apps, (cmd) => launched.push(cmd));
    await os.launchApp('terminal');
    expect(h.calls).toEqual([['focus', 'WindowsTerminal']]);
    expect(launched).toEqual([]);
  });

  it('launches when nothing is running', async () => {
    const h = fakeHelper({ focus: '0' });
    const launched: Array<[string, string[]]> = [];
    const os = new WindowsOSAdapter(h.call, () => apps, (cmd, args) => launched.push([cmd, args]));
    await os.launchApp('browser');
    expect(launched).toEqual([['explorer.exe', ['https://www.google.com']]]);
  });

  it('only launches apps listed in apps.json', async () => {
    const os = new WindowsOSAdapter(fakeHelper().call, () => apps, () => {});
    await expect(os.launchApp('C:\\Windows\\System32\\cmd.exe')).rejects.toThrow(/Unknown app/);
  });

  it('reports a missing executable instead of failing silently', async () => {
    const custom: AppsConfig = { version: 1, apps: { ghost: { launch: { command: 'C:\\nope\\ghost.exe' } } } };
    const os = new WindowsOSAdapter(fakeHelper().call, () => custom, () => {});
    await expect(os.launchApp('ghost')).rejects.toThrow(/not found/);
  });
});

describe('SystemMonitor', () => {
  const decks = loadDecks(join(ROOT_DIR, 'config', 'decks.json'));

  it('picks up volume and focus changes made on the PC', async () => {
    const store = new Store(initialState('t', decks));
    const os = new MockOSAdapter();
    await os.setVolume(80);
    os.lastVolumeWriteAt = 0;
    os.getActiveWindow = async () => ({ process: 'obs64', title: 'OBS' });
    const m = new SystemMonitor(store, os);
    await m.tick();
    expect(store.state.system.volume).toBe(80);
    expect(store.state.system.activeWindow).toEqual({ process: 'obs64', title: 'OBS' });
    const seq = store.seq;
    await m.tick();
    expect(store.seq).toBe(seq); // nothing changed, no patch
  });

  it('ignores volume reads right after our own write', async () => {
    const store = new Store(initialState('t', decks));
    const os = new MockOSAdapter();
    await os.setVolume(10); // stamps lastVolumeWriteAt = now
    await new SystemMonitor(store, os).tick();
    expect(store.state.system.volume).toBe(50);
  });
});

describe('ConfigWatcher', () => {
  it('applies valid edits and keeps the old value on a broken one', async () => {
    const file = join(tmp, 'decks.json');
    const good = JSON.stringify({ version: 1, value: 1 });
    writeFileSync(file, good);
    const applied: unknown[] = [];
    const results: Array<{ ok: boolean }> = [];
    const w = new ConfigWatcher((r) => results.push(r), 30);
    w.add({
      path: file,
      load: (p) => {
        const v = JSON.parse(readFileSync(p, 'utf8'));
        if (v.version !== 1) throw new Error('bad version');
        return v;
      },
      apply: (v) => applied.push(v),
    });
    await new Promise((r) => setTimeout(r, 50));
    writeFileSync(file, JSON.stringify({ version: 1, value: 2 }));
    await new Promise((r) => setTimeout(r, 300));
    writeFileSync(file, JSON.stringify({ version: 9 }));
    await new Promise((r) => setTimeout(r, 300));
    w.close();
    expect(applied.at(-1)).toEqual({ version: 1, value: 2 });
    expect(results.some((r) => r.ok)).toBe(true);
    expect(results.at(-1)?.ok).toBe(false);
  });
});

// Real helper, read-only commands only: never changes volume or sends keys.
describe.runIf(process.platform === 'win32' && cscPath())('native helper (Windows)', () => {
  it('builds, answers, and restarts-safe disposes', async () => {
    const exe = await ensureHelperBuilt(ROOT_DIR);
    const h = new HelperProcess(exe);
    h.start();
    try {
      expect(await h.call('ping')).toBe('pong');
      expect(await h.call('vol.get')).toMatch(/^\d{1,3}\|[01]$/);
      expect((await h.call('fg')).split('\t')).toHaveLength(3);
      expect(await h.call('focus', 'definitely-not-running-xyz')).toBe('0');
      await expect(h.call('nope')).rejects.toThrow(/unknown command/);
      await expect(h.call('keys', 'a\tb')).rejects.toThrow(/invalid/);
    } finally {
      h.dispose();
    }
  }, 60_000);
});
