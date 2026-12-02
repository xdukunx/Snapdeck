import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import type { ActiveWindow } from '@snapdeck/shared';
import { expandEnv, type AppsConfig } from '../../apps';
import type { OSAdapter, SnapPosition } from '../os';
import type { HelperCall } from './helper';
import { encodeKeys, isLockCombo, parseCombo } from './keys';

export type Launcher = (command: string, args: string[], cwd?: string) => void;

const defaultLauncher: Launcher = (command, args, cwd) => {
  const child = spawn(command, args, { cwd, detached: true, stdio: 'ignore', windowsHide: false });
  child.on('error', () => {
    // Reported through the action ack by launchApp's existence checks; nothing to do here.
  });
  child.unref();
};

/**
 * Windows implementation on top of the native helper. Hotkeys go through
 * SendInput, so they act on whatever window has focus on the PC (tapping the
 * phone never steals focus). FancyZones/PowerToys pick up Win+arrow and its
 * Ctrl+Win+Alt+<n> quick-layout shortcuts like a real keyboard.
 */
export class WindowsOSAdapter implements OSAdapter {
  readonly kind = 'windows' as const;
  lastVolumeWriteAt = 0;

  constructor(
    private readonly call: HelperCall,
    private readonly apps: () => AppsConfig,
    private readonly launcher: Launcher = defaultLauncher,
    private readonly onDispose?: () => void,
  ) {}

  async getVolume() {
    const [vol, mute] = (await this.call('vol.get')).split('|');
    return { volume: Number(vol), muted: mute === '1' };
  }

  async setVolume(volume: number) {
    this.lastVolumeWriteAt = Date.now();
    await this.call('vol.set', (Math.min(100, Math.max(0, volume)) / 100).toFixed(3));
  }

  async setMuted(muted: boolean) {
    this.lastVolumeWriteAt = Date.now();
    await this.call('mute.set', muted ? '1' : '0');
  }

  async getActiveWindow(): Promise<ActiveWindow | null> {
    const [pid, process = '', title = ''] = (await this.call('fg')).split('\t');
    if (!pid || pid === '0') return null;
    return { process, title };
  }

  switchDesktop(direction: 'next' | 'prev') {
    return this.sendHotkey(['ctrl', 'win', direction === 'next' ? 'right' : 'left']);
  }

  async snapWindow(position: SnapPosition) {
    switch (position) {
      case 'left':
        return this.sendHotkey(['win', 'left']);
      case 'right':
        return this.sendHotkey(['win', 'right']);
      case 'maximize':
        await this.call('win', 'max');
        return;
      case 'minimize':
        await this.call('win', 'min');
        return;
      case 'restore':
        await this.call('win', 'restore');
        return;
    }
  }

  /** "1".."9" -> FancyZones quick layout (Ctrl+Win+Alt+n); anything else is a hotkey like "ctrl+alt+1". */
  applyLayout(layout: string) {
    if (/^[0-9]$/.test(layout)) return this.sendHotkey(['ctrl', 'win', 'alt', layout]);
    return this.sendHotkey(parseCombo(layout));
  }

  async launchApp(id: string) {
    const entry = this.apps().apps[id];
    if (!entry) throw new Error(`Unknown app "${id}". Add it to config/apps.json.`);
    if (entry.focus?.length) {
      const focused = await this.call('focus', entry.focus.join(','));
      if (focused === '1') return;
    }
    if (!entry.launch) throw new Error(`${entry.name ?? id} is not running and has no launch command`);
    const { command, args = [], cwd } = entry.launch;
    const cmd = expandEnv(command);
    if (/[\\/]/.test(cmd) && !existsSync(cmd)) throw new Error(`${entry.name ?? id}: ${cmd} not found`);
    this.launcher(cmd, args.map(expandEnv), cwd ? expandEnv(cwd) : undefined);
  }

  async parkWindow(title: string, width: number, height: number) {
    return this.call('park', title, String(Math.round(width)), String(Math.round(height)));
  }

  async hasWindow(title: string) {
    return (await this.call('haswin', title)) === '1';
  }

  async isProcessRunning(names: string[]) {
    return (await this.call('running', names.join(','))) === '1';
  }

  async sendHotkey(keys: string[]) {
    if (isLockCombo(keys)) {
      await this.call('lock');
      return;
    }
    await this.call('keys', encodeKeys(keys));
  }

  async dispose() {
    this.onDispose?.();
  }
}
