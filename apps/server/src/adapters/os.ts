/**
 * Operating-system control surface. Phase 2 adds a Windows implementation;
 * until then MockOSAdapter keeps volume/mute in memory so the full
 * press -> optimistic UI -> server -> patch loop can be exercised.
 */
export interface OSAdapter {
  readonly kind: 'mock' | 'windows';
  getVolume(): Promise<{ volume: number; muted: boolean }>;
  setVolume(volume: number): Promise<void>;
  setMuted(muted: boolean): Promise<void>;
  switchDesktop(direction: 'next' | 'prev'): Promise<void>;
  snapWindow(position: 'left' | 'right' | 'maximize' | 'minimize' | 'restore'): Promise<void>;
  applyLayout(layout: string): Promise<void>;
  launchApp(app: string): Promise<void>;
  sendHotkey(keys: string[]): Promise<void>;
  dispose?(): Promise<void>;
}

export class NotImplementedError extends Error {
  constructor(what: string) {
    super(`${what} is not available yet (OS adapter arrives in Phase 2)`);
    this.name = 'NotImplementedError';
  }
}

export class MockOSAdapter implements OSAdapter {
  readonly kind = 'mock' as const;
  #volume = 50;
  #muted = false;

  async getVolume() {
    return { volume: this.#volume, muted: this.#muted };
  }
  async setVolume(volume: number) {
    this.#volume = volume;
  }
  async setMuted(muted: boolean) {
    this.#muted = muted;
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
