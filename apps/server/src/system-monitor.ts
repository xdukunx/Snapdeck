import type { ActiveWindow } from '@snapdeck/shared';
import type { OSAdapter } from './adapters/os';
import type { Store } from './state/store';

/** Ignore volume reads this soon after our own write: they may predate it. */
const WRITE_SETTLE_MS = 450;
/** Check whether OBS is running every Nth tick (~2 s at 400 ms). */
const PROCESS_EVERY = 5;
/** Poll interval while no deck is connected. */
const IDLE_INTERVAL_MS = 2000;
const OBS_PROCESSES = ['obs64', 'obs32', 'obs'];

const sameWindow = (a: ActiveWindow | null, b: ActiveWindow | null) =>
  a === b || (!!a && !!b && a.process === b.process && a.title === b.title);

/**
 * Keeps state.system in step with the PC: volume/mute changed with the
 * keyboard or the taskbar, the focused app, and whether OBS is running.
 * Polls the helper (each call is ~1 ms) and only writes to the store when
 * something actually changed.
 */
export class SystemMonitor {
  #timer: NodeJS.Timeout | null = null;
  #busy = false;
  #failures = 0;
  #ticks = 0;

  constructor(
    private readonly store: Store,
    private readonly os: OSAdapter,
    private readonly intervalMs = 400,
    private readonly log: (msg: string) => void = () => {},
    /** Called when OBS goes from not running to running. */
    private readonly onObsStarted: () => void = () => {},
  ) {}

  #running = false;

  /**
   * Polls every `intervalMs` while a deck is connected, and every
   * IDLE_INTERVAL_MS when none is, so an idle PC barely notices Snapdeck.
   * OBS detection keeps working either way (Auto Broadcast Mode needs it).
   */
  start(): void {
    if (this.#running) return;
    this.#running = true;
    const loop = async () => {
      await this.tick();
      if (!this.#running) return;
      const delay = this.store.state.devices.length > 0 ? this.intervalMs : IDLE_INTERVAL_MS;
      this.#timer = setTimeout(loop, delay);
      this.#timer.unref();
    };
    void loop();
  }

  stop(): void {
    this.#running = false;
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
  }

  async tick(): Promise<void> {
    if (this.#busy) return;
    this.#busy = true;
    try {
      const startedAt = Date.now();
      const checkProcess = this.os.isProcessRunning && this.#ticks++ % PROCESS_EVERY === 0;
      const [vol, win, obsRunning] = await Promise.all([
        this.os.getVolume(),
        this.os.getActiveWindow(),
        checkProcess ? this.os.isProcessRunning!(OBS_PROCESSES) : Promise.resolve(null),
      ]);
      const s = this.store.state;
      const sys = s.system;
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

      if (obsRunning !== null && obsRunning !== s.obs.running) {
        this.store.update((st) => ({ obs: { ...st.obs, running: obsRunning } }));
        if (obsRunning) this.onObsStarted();
      }
      this.#failures = 0;
    } catch (err) {
      // Log the first failure of a streak only; the helper restarts itself.
      if (this.#failures++ === 0) this.log(`system poll failed: ${err instanceof Error ? err.message : err}`);
    } finally {
      this.#busy = false;
    }
  }
}
