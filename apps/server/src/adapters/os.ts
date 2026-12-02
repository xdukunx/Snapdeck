import type { ActiveWindow } from '@snapdeck/shared';

export type SnapPosition = 'left' | 'right' | 'maximize' | 'minimize' | 'restore';

/**
 * Operating-system control surface. WindowsOSAdapter drives the real PC;
 * MockOSAdapter keeps volume/mute in memory (tests, non-Windows hosts, or
 * OS_ADAPTER=mock).
 */
export interface OSAdapter {
  readonly kind: 'mock' | 'windows';
  getVolume(): Promise<{ volume: number; muted: boolean }>;
  setVolume(volume: number): Promise<void>;
  setMuted(muted: boolean): Promise<void>;
  getActiveWindow(): Promise<ActiveWindow | null>;
  switchDesktop(direction: 'next' | 'prev'): Promise<void>;
  snapWindow(position: SnapPosition): Promise<void>;
  applyLayout(layout: string): Promise<void>;
  launchApp(app: string): Promise<void>;
  sendHotkey(keys: string[]): Promise<void>;
  /** Whether a process (name without .exe) is running; omitted when the adapter cannot tell. */
  isProcessRunning?(names: string[]): Promise<boolean>;
  /** Whether a visible window with exactly this title exists; omitted when the adapter cannot tell. */
  hasWindow?(title: string): Promise<boolean>;
  /** Give a window an exact client size and move it off-screen without activating it. */
  parkWindow?(title: string, width: number, height: number): Promise<string>;
  /** ms timestamp of the last volume/mute write, so pollers can skip stale reads. */
  readonly lastVolumeWriteAt?: number;
  dispose?(): Promise<void>;
}

export class NotImplementedError extends Error {
  constructor(what: string) {
    super(`${what} needs the Windows adapter (running with the mock adapter)`);
    this.name = 'NotImplementedError';
  }
}

export class MockOSAdapter implements OSAdapter {
  readonly kind = 'mock' as const;
  #volume = 50;
  #muted = false;
  lastVolumeWriteAt = 0;

  async getVolume() {
    return { volume: this.#volume, muted: this.#muted };
  }
  async setVolume(volume: number) {
    this.#volume = volume;
    this.lastVolumeWriteAt = Date.now();
  }
  async setMuted(muted: boolean) {
    this.#muted = muted;
    this.lastVolumeWriteAt = Date.now();
  }
  async getActiveWindow(): Promise<ActiveWindow | null> {
    return null;
  }
  async switchDesktop(): Promise<void> {
    throw new NotImplementedError('Virtual desktop switching');
  }
  async snapWindow(): Promise<void> {
    throw new NotImplementedError('Window snapping');
  }
  async applyLayout(): Promise<void> {
    throw new NotImplementedError('Window layouts');
  }
  async launchApp(): Promise<void> {
    throw new NotImplementedError('App launching');
  }
  async sendHotkey(): Promise<void> {
    throw new NotImplementedError('Hotkeys');
  }
}
