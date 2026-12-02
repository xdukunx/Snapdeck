import type { PreviewFrameMsg } from '@snapdeck/shared';
import type { Store } from '../state/store';

/** Where frames go: one per subscribed socket. */
export interface PreviewSink {
  send(frame: string): void;
  /** Bytes queued on the socket; frames are skipped while a slow link catches up. */
  buffered(): number;
}

export interface PreviewOptions {
  fps: number;
  width: number;
  scenes: boolean;
  /** Program/Preview frames (default true). */
  main?: boolean;
}

/** Anything that can grab a source screenshot (the OBS bridge). */
export interface Screenshotter {
  screenshot(source: string, width: number, format?: 'jpg' | 'png' | 'webp', quality?: number): Promise<string>;
}

/** Stop sending to a socket with more than this queued. */
const MAX_BUFFERED = 512 * 1024;

interface Sub {
  sink: PreviewSink;
  opts: PreviewOptions;
}

/**
 * Tier 1 live preview: throttled OBS screenshots of Program, Preview and a
 * rotating scene thumbnail. Captures only while at least one deck subscribed
 * and OBS is connected, never overlaps captures, and uses the fastest rate
 * and largest width any subscriber asked for.
 */
export class PreviewService {
  #subs = new Set<Sub>();
  #timer: NodeJS.Timeout | null = null;
  #busy = false;
  #sceneCursor = 0;
  #listener = () => this.#reschedule();

  constructor(
    private readonly store: Store,
    private readonly shooter: Screenshotter,
  ) {
    store.on('patch', this.#listener);
  }

  get active(): boolean {
    return this.#timer !== null;
  }

  subscribe(sink: PreviewSink, opts: PreviewOptions): () => void {
    const sub = { sink, opts };
    this.#subs.add(sub);
    this.#reschedule();
    return () => {
      this.#subs.delete(sub);
      this.#reschedule();
    };
  }

  dispose(): void {
    this.store.off('patch', this.#listener);
    this.#subs.clear();
    this.#stop();
  }

  #rate(): { fps: number; width: number; scenes: boolean; main: boolean } {
    let fps = 0;
    let width = 0;
    let scenes = false;
    let main = false;
    for (const s of this.#subs) {
      fps = Math.max(fps, s.opts.fps);
      width = Math.max(width, s.opts.width);
      scenes ||= s.opts.scenes;
      main ||= s.opts.main !== false;
    }
    return { fps, width, scenes, main };
  }

  #intervalMs = 0;

  #reschedule(): void {
    const want = this.#subs.size > 0 && this.store.state.obs.connected;
    if (!want) return this.#stop();
    const ms = Math.round(1000 / this.#rate().fps);
    if (this.#timer && ms === this.#intervalMs) return;
    this.#stop();
    this.#intervalMs = ms;
    this.#timer = setInterval(() => void this.tick(), ms);
    this.#timer.unref?.();
    void this.tick();
  }

  #stop(): void {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
  }

  /** One capture round. Public for tests. */
  async tick(): Promise<void> {
    if (this.#busy || this.#subs.size === 0) return;
    const obs = this.store.state.obs;
    if (!obs.connected) return;
    this.#busy = true;
    try {
      const { width, scenes, main } = this.#rate();
      const jobs: Array<{ slot: PreviewFrameMsg['slot']; scene: string; width: number }> = [];
      if (main && obs.programScene) jobs.push({ slot: 'program', scene: obs.programScene, width });
      if (main && obs.studioMode && obs.previewScene) jobs.push({ slot: 'preview', scene: obs.previewScene, width });
      if (scenes && obs.scenes.length) {
        // Without Program/Preview to grab, spend the budget on scene tiles instead.
        const perTick = main ? 1 : Math.min(2, obs.scenes.length);
        for (let i = 0; i < perTick; i++) {
          const scene = obs.scenes[this.#sceneCursor++ % obs.scenes.length]!.name;
          jobs.push({ slot: 'scene', scene, width: Math.max(160, Math.round(width / 2)) });
        }
      }

      const frames = await Promise.allSettled(
        jobs.map(async (j) => {
          const image = await this.shooter.screenshot(j.scene, j.width, 'jpg', j.slot === 'scene' ? 50 : 65);
          return JSON.stringify({ type: 'PREVIEW_FRAME', slot: j.slot, scene: j.scene, image, t: Date.now() } satisfies PreviewFrameMsg);
        }),
      );
      for (const f of frames) {
        if (f.status !== 'fulfilled') continue;
        for (const s of this.#subs) {
          if (s.sink.buffered() < MAX_BUFFERED) s.sink.send(f.value);
        }
      }
    } finally {
      this.#busy = false;
    }
  }
}
