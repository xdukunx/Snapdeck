import type { ActiveWindow } from '@snapdeck/shared';
import type { OSAdapter } from './adapters/os';
import type { Store } from './state/store';

/** Ignore volume reads this soon after our own write: they may predate it. */
const WRITE_SETTLE_MS = 450;

const sameWindow = (a: ActiveWindow | null, b: ActiveWindow | null) =>
  a === b || (!!a && !!b && a.process === b.process && a.title === b.title);

/**
 * Keeps state.system in step with the PC: volume/mute changed with the
 * keyboard or the taskbar, and the focused app. Polls the helper (each call
 * is ~1 ms) and only writes to the store when something actually changed.
 */
export class SystemMonitor {
  #timer: NodeJS.Timeout | null = null;
  #busy = false;
  #failures = 0;

  constructor(
    private readonly store: Store,
    private readonly os: OSAdapter,
    private readonly intervalMs = 400,
    private readonly log: (msg: string) => void = () => {},
  ) {}

  start(): void {
    if (this.#timer) return;
    void this.tick();
    this.#timer = setInterval(() => void this.tick(), this.intervalMs);
    this.#timer.unref();
  }

  stop(): void {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
  }

  async tick(): Promise<void> {
    if (this.#busy) return;
    this.#busy = true;
    try {
      const startedAt = Date.now();
      const [vol, win] = await Promise.all([this.os.getVolume(), this.os.getActiveWindow()]);
      const sys = this.store.state.system;
      const next = { ...sys };
      let changed = false;

      const recentWrite = (this.os.lastVolumeWriteAt ?? 0) > startedAt - WRITE_SETTLE_MS;
      if (!recentWrite && (vol.volume !== sys.volume || vol.muted !== sys.muted)) {
        next.volume = vol.volume;
        next.muted = vol.muted;
        changed = true;
      }
      if (!sameWindow(win, sys.activeWindow)) {
        next.activeWindow = win;
        changed = true;
      }
      if (changed) this.store.update({ system: next });
      this.#failures = 0;
    } catch (err) {
      // Log the first failure of a streak only; the helper restarts itself.
      if (this.#failures++ === 0) this.log(`system poll failed: ${err instanceof Error ? err.message : err}`);
    } finally {
      this.#busy = false;
    }
  }
}
