import OBSWebSocket, { EventSubscription } from 'obs-websocket-js';
import { GRAPHICS_SCENE, GRAPHICS_SOURCE, type GraphicsState, type ObsInput, type ObsState, type ObsTransition } from '@snapdeck/shared';
import type { Store } from '../state/store';

/**
 * The slice of obs-websocket-js the bridge uses, so tests can drive it with a
 * fake. Requests and events are typed loosely here; the bridge validates
 * what it reads.
 */
export interface ObsClient {
  connect(url: string, password?: string, opts?: { eventSubscriptions?: number; rpcVersion?: number }): Promise<unknown>;
  disconnect(): Promise<void>;
  call(request: string, data?: Record<string, unknown>): Promise<any>;
  on(event: string, fn: (data: any) => void): unknown;
}

export interface ObsBridgeOptions {
  url: string;
  password?: string;
  log?: (level: 'info' | 'warn', msg: string) => void;
  notice?: (level: 'info' | 'warn' | 'error', text: string) => void;
  /** Reconnect delays in ms; the last one repeats. */
  backoff?: number[];
  /** Empty scene used for fade to black (created on first use). */
  ftbScene?: string;
  /** Fade-to-black duration in ms. */
  ftbMs?: number;
  /** Extra wait after a transition before restoring the selected one (tests use 0). */
  settleMs?: number;
  /** URL of Snapdeck's overlay page, loaded by the OBS browser source. */
  overlayUrl?: string;
}

const MAX_INPUTS = 24;
/** obs-websocket vendor name of the obs-downstream-keyer plugin. */
const DSK_VENDOR = 'downstream-keyer';
/** Letting go of the T-bar past this point takes the transition to air. */
export const TBAR_TAKE = 0.9;
/** Close code obs-websocket uses for a failed password. */
const AUTH_FAILED = 4009;

/** Browser-source CSS: keep the page transparent so only the graphics show. */
const OVERLAY_CSS = 'body { background-color: rgba(0, 0, 0, 0); margin: 0px auto; overflow: hidden; }';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Owns state.obs. Connects to OBS WebSocket v5 and keeps reconnecting while
 * OBS is closed, mirrors scenes / Studio Mode / outputs / audio inputs /
 * transitions into the store from events, and exposes the switcher actions.
 */
export class ObsBridge {
  #client: ObsClient;
  #timer: NodeJS.Timeout | null = null;
  #attempt = 0;
  #stopped = true;
  #connecting = false;
  #authWarned = false;
  /** Program and Preview before the last fade to black, to come back to. */
  #ftbReturn: { program: string | null; preview: string | null } | null = null;
  /** Serialises transition juggling (CUT, FTB, Program bus) so restores never interleave. */
  #queue: Promise<unknown> = Promise.resolve();
  #gfxTimer: NodeJS.Timeout | null = null;
  /** The keyer plugin sends no event when scenes are added or removed in its OBS window; re-read it now and then. */
  #dskPoll: NodeJS.Timeout | null = null;
  readonly #opts: Required<Pick<ObsBridgeOptions, 'backoff' | 'ftbScene' | 'ftbMs' | 'settleMs'>> & ObsBridgeOptions;

  constructor(
    private readonly store: Store,
    opts: ObsBridgeOptions,
    client?: ObsClient,
  ) {
    this.#opts = { backoff: [1000, 2000, 5000], ftbScene: 'FTB', ftbMs: 1000, settleMs: 150, ...opts };
    this.#client = client ?? (new OBSWebSocket() as unknown as ObsClient);
    this.#patch({ ftbScene: this.#opts.ftbScene });
    this.#wire();
  }

  get connected(): boolean {
    return this.store.state.obs.connected;
  }

  start(): void {
    this.#stopped = false;
    void this.#connect();
  }

  async stop(): Promise<void> {
    this.#stopped = true;
    if (this.#timer) clearTimeout(this.#timer);
    if (this.#gfxTimer) clearTimeout(this.#gfxTimer);
    if (this.#dskPoll) clearInterval(this.#dskPoll);
    await this.#client.disconnect().catch(() => {});
  }

  /** Try now (e.g. OBS just started), skipping the backoff wait. */
  poke(): void {
    if (this.#stopped || this.connected || this.#connecting) return;
    if (this.#timer) clearTimeout(this.#timer);
    void this.#connect();
  }

  // ---------- switching ----------

  async selectScene(scene: string): Promise<void> {
    this.#requireConnected();
    if (this.store.state.obs.studioMode) await this.#client.call('SetCurrentPreviewScene', { sceneName: scene });
    else await this.#client.call('SetCurrentProgramScene', { sceneName: scene });
  }

  /** Program bus: straight to air with a hard cut, like a hardware Program row. */
  async programScene(scene: string): Promise<void> {
    this.#requireConnected();
    await this.#withTransition({ kind: 'cut_transition' }, () => this.#client.call('SetCurrentProgramScene', { sceneName: scene }));
  }

  /** Preview -> Program with a hard cut, then restore the selected transition. */
  async cut(): Promise<void> {
    this.#requireStudio();
    const preview = this.store.state.obs.previewScene;
    const done = await this.#withTransition({ kind: 'cut_transition' }, () => this.#client.call('TriggerStudioModeTransition'));
    // No cut transition installed: switch Program directly.
    if (!done && preview) await this.#client.call('SetCurrentProgramScene', { sceneName: preview });
  }

  /** Preview -> Program with the selected transition. */
  async auto(): Promise<void> {
    this.#requireStudio();
    await this.#client.call('TriggerStudioModeTransition');
  }

  // ---------- transition controls ----------

  async selectTransition(name: string): Promise<void> {
    this.#requireConnected();
    if (!this.store.state.obs.transitions.some((t) => t.name === name)) throw new Error(`No transition named "${name}" in OBS`);
    await this.#client.call('SetCurrentSceneTransition', { transitionName: name });
  }

  async setTransitionDuration(ms: number): Promise<void> {
    this.#requireConnected();
    const o = this.store.state.obs;
    const current = o.transitions.find((t) => t.name === o.transition);
    if (current?.fixed) throw new Error(`${current.name} has a fixed length; pick Fade or another adjustable transition`);
    await this.#client.call('SetCurrentSceneTransitionDuration', { transitionDuration: Math.round(ms) });
  }

  /**
   * T-bar position 0..1. release=false while dragging (OBS shows the live mix),
   * true on let-go. OBS 32 never completes a transition when the T-bar is
   * released over WebSocket (it always snaps back), so a let-go past TBAR_TAKE
   * releases and then finishes with a hard cut; anything lower cancels.
   */
  async tbar(position: number, release: boolean): Promise<void> {
    this.#requireStudio();
    const o = this.store.state.obs;
    const current = o.transitions.find((t) => t.name === o.transition);
    if (current?.fixed) throw new Error(`The T-bar cannot drive ${current.name}; pick Fade or another adjustable transition`);
    const p = Math.min(1, Math.max(0, position));
    if (!release) {
      await this.#client.call('SetTBarPosition', { position: Math.min(p, 0.99), release: false });
      return;
    }
    await this.#client.call('SetTBarPosition', { position: Math.min(p, 0.99), release: true });
    if (p >= TBAR_TAKE) await this.#withTransition({ kind: 'cut_transition' }, () => this.#client.call('TriggerStudioModeTransition'));
  }

  /**
   * Fade to black and back, like a hardware FTB key: fades Program to an
   * empty scene (created on first use) with a Fade transition, then on the
   * second press fades back to what was on air and restores Preview.
   */
  async toggleFtb(): Promise<void> {
    this.#requireConnected();
    const o = this.store.state.obs;
    const ftb = this.#opts.ftbScene;
    const active = o.programScene === ftb;

    let target: string;
    let restorePreview: string | null = null;
    if (active) {
      target = this.#ftbReturn?.program ?? o.scenes.find((s) => s.name !== ftb)?.name ?? '';
      if (!target) throw new Error('No scene to return to');
      restorePreview = this.#ftbReturn?.preview ?? null;
      this.#ftbReturn = null;
    } else {
      this.#ftbReturn = { program: o.programScene, preview: o.previewScene };
      if (!o.scenes.some((s) => s.name === ftb)) {
        await this.#client.call('CreateScene', { sceneName: ftb });
        this.#opts.notice?.('info', `Created an empty scene "${ftb}" in OBS for fade to black`);
        this.#opts.log?.('info', `created FTB scene "${ftb}"`);
      }
      target = ftb;
    }

    await this.#withTransition({ kind: 'fade_transition', durationMs: this.#opts.ftbMs }, () =>
      this.#client.call('SetCurrentProgramScene', { sceneName: target }),
    );
    // Switching Program in Studio Mode swaps the old Program into Preview; put Preview back.
    if (restorePreview && this.store.state.obs.studioMode) {
      await this.#client.call('SetCurrentPreviewScene', { sceneName: restorePreview }).catch(() => {});
    }
  }

  // ---------- graphics: Downstream Keyer ----------

  #dskCall(requestType: string, requestData: Record<string, unknown>): Promise<any> {
    return this.#client
      .call('CallVendorRequest', { vendorName: DSK_VENDOR, requestType, requestData })
      .then((r) => {
        const data = r?.responseData ?? {};
        if (data.success === false) throw new Error(data.error ?? `${requestType} failed`);
        return data;
      });
  }

  #requireDsk(dsk: string) {
    this.#requireConnected();
    const keyer = this.store.state.obs.dsk.find((k) => k.name === dsk);
    if (!keyer) {
      throw new Error(this.store.state.obs.dsk.length ? `No downstream keyer named "${dsk}"` : 'Downstream Keyer plugin not found in OBS');
    }
    return keyer;
  }

  /** Key a scene over Program ('' clears). Adds it to the keyer's list first if needed. */
  async dskSelect(dsk: string, scene: string): Promise<void> {
    const keyer = this.#requireDsk(dsk);
    if (scene && !keyer.scenes.includes(scene)) {
      await this.#dskCall('dsk_add_scene', { dsk_name: dsk, scene });
      await this.#refreshDsk();
    }
    try {
      await this.#dskCall('dsk_select_scene', { dsk_name: dsk, scene });
    } catch (err) {
      // Our list was stale (scene removed in the OBS keyer window, which sends no event): add it back and retry.
      if (!scene) throw err;
      await this.#dskCall('dsk_add_scene', { dsk_name: dsk, scene });
      await this.#dskCall('dsk_select_scene', { dsk_name: dsk, scene });
      await this.#refreshDsk();
    }
  }

  async dskToggle(dsk: string, scene: string): Promise<void> {
    const keyer = this.#requireDsk(dsk);
    await this.dskSelect(dsk, keyer.scene === scene ? '' : scene);
  }

  async dskAdd(dsk: string, scene: string): Promise<void> {
    this.#requireDsk(dsk);
    await this.#dskCall('dsk_add_scene', { dsk_name: dsk, scene });
    await this.#refreshDsk();
  }

  async dskTie(dsk: string, tie: boolean): Promise<void> {
    this.#requireDsk(dsk);
    await this.#dskCall('dsk_set_tie', { dsk_name: dsk, tie });
    // The plugin sends no event for tie changes.
    this.store.update((s) => ({ obs: { ...s.obs, dsk: s.obs.dsk.map((k) => (k.name === dsk ? { ...k, tie } : k)) } }));
  }

  // ---------- graphics: Snapdeck overlay ----------

  /**
   * One-tap setup: a "Snapdeck Graphics" scene holding a browser source that
   * loads the overlay page, nested on top of every scene so graphics show on
   * whatever is on air and survive transitions. Safe to run again: it fixes
   * the URL and size, re-adds the overlay where it is missing and moves it
   * back to the top.
   */
  async setupGraphics(): Promise<{ added: string[] }> {
    this.#requireConnected();
    const url = this.#opts.overlayUrl;
    if (!url) throw new Error('The overlay server is not running');
    const c = this.#client;

    const list = await c.call('GetSceneList');
    const names = orderScenes(list.scenes).map((s) => s.name);
    if (!names.includes(GRAPHICS_SCENE)) await c.call('CreateScene', { sceneName: GRAPHICS_SCENE });

    const video = await c.call('GetVideoSettings').catch(() => ({ baseWidth: 1920, baseHeight: 1080 }));
    const inputSettings = {
      url,
      width: Number(video.baseWidth) || 1920,
      height: Number(video.baseHeight) || 1080,
      css: OVERLAY_CSS,
      shutdown: false,
      restart_when_active: false,
      reroute_audio: false,
    };
    const exists = await c.call('GetInputSettings', { inputName: GRAPHICS_SOURCE }).then(
      () => true,
      () => false,
    );
    if (exists) {
      await c.call('SetInputSettings', { inputName: GRAPHICS_SOURCE, inputSettings, overlay: true });
      const inScene = ((await c.call('GetSceneItemList', { sceneName: GRAPHICS_SCENE })).sceneItems ?? []) as Array<{ sourceName: string }>;
      if (!inScene.some((i) => i.sourceName === GRAPHICS_SOURCE)) {
        await c.call('CreateSceneItem', { sceneName: GRAPHICS_SCENE, sourceName: GRAPHICS_SOURCE, sceneItemEnabled: true });
      }
    } else {
      await c.call('CreateInput', {
        sceneName: GRAPHICS_SCENE,
        inputName: GRAPHICS_SOURCE,
        inputKind: 'browser_source',
        inputSettings,
        sceneItemEnabled: true,
      });
    }

    const added: string[] = [];
    for (const scene of names.filter((n) => this.#wantsOverlay(n))) {
      if (await this.#nestOverlay(scene)) added.push(scene);
    }
    await this.#refreshGraphics();
    this.#opts.log?.('info', `graphics set up in OBS (${added.length ? `added to ${added.join(', ')}` : 'already in every scene'})`);
    return { added };
  }

  /** Scenes that should carry the overlay: every shot, not the overlay itself or fade-to-black. */
  #wantsOverlay(scene: string): boolean {
    return scene !== GRAPHICS_SCENE && scene !== this.#opts.ftbScene;
  }

  /** Puts the overlay scene on top of `scene`, locked. Returns true when it had to be added. */
  async #nestOverlay(scene: string): Promise<boolean> {
    const c = this.#client;
    const items = ((await c.call('GetSceneItemList', { sceneName: scene })).sceneItems ?? []) as Array<{
      sourceName: string;
      sceneItemId: number;
    }>;
    let id = items.find((i) => i.sourceName === GRAPHICS_SCENE)?.sceneItemId;
    const added = id === undefined;
    if (id === undefined) {
      id = (await c.call('CreateSceneItem', { sceneName: scene, sourceName: GRAPHICS_SCENE, sceneItemEnabled: true })).sceneItemId as number;
    }
    const top = added ? items.length : items.length - 1;
    await c.call('SetSceneItemIndex', { sceneName: scene, sceneItemId: id, sceneItemIndex: top }).catch(() => {});
    await c.call('SetSceneItemEnabled', { sceneName: scene, sceneItemId: id, sceneItemEnabled: true }).catch(() => {});
    await c.call('SetSceneItemLocked', { sceneName: scene, sceneItemId: id, sceneItemLocked: true }).catch(() => {});
    return added;
  }

  /** Works out whether every scene carries the overlay (state.graphics.obs). */
  async #refreshGraphics(): Promise<void> {
    if (!this.connected) return this.#setGfx({ obs: 'no-obs', missingIn: [] });
    const names = this.store.state.obs.scenes.map((s) => s.name);
    if (!names.includes(GRAPHICS_SCENE)) return this.#setGfx({ obs: 'missing', missingIn: [] });
    const missingIn: string[] = [];
    await Promise.all(
      names
        .filter((n) => this.#wantsOverlay(n))
        .map(async (scene) => {
          const r = await this.#client.call('GetSceneItemList', { sceneName: scene }).catch(() => null);
          const items = (r?.sceneItems ?? []) as Array<{ sourceName: string }>;
          if (r && !items.some((i) => i.sourceName === GRAPHICS_SCENE)) missingIn.push(scene);
        }),
    );
    // Keep OBS's scene order so the list reads naturally.
    missingIn.sort((a, b) => names.indexOf(a) - names.indexOf(b));
    this.#setGfx({ obs: missingIn.length ? 'partial' : 'ready', missingIn });
  }

  /** Scene items change in bursts (setup, a scene duplicated in OBS): check once they settle. */
  #scheduleGraphicsCheck(): void {
    if (this.#gfxTimer) clearTimeout(this.#gfxTimer);
    this.#gfxTimer = setTimeout(() => void this.#refreshGraphics().catch(() => {}), 250);
    this.#gfxTimer.unref?.();
  }

  #setGfx(p: Partial<GraphicsState>): void {
    this.store.update((s) => ({ graphics: { ...s.graphics, ...p } }));
  }

  /** Opens a windowed projector of OBS's Preview, Program or Multiview (what Tier 2 live preview captures). */
  async openProjector(kind: 'preview' | 'program' | 'multiview'): Promise<void> {
    this.#requireConnected();
    await this.#client.call('OpenVideoMixProjector', {
      videoMixType: `OBS_WEBSOCKET_VIDEO_MIX_TYPE_${kind.toUpperCase()}`,
      monitorIndex: -1,
    });
  }

  // ---------- audio / outputs ----------

  async toggleStudioMode(): Promise<void> {
    this.#requireConnected();
    await this.#client.call('SetStudioModeEnabled', { studioModeEnabled: !this.store.state.obs.studioMode });
  }

  async toggleStream(): Promise<void> {
    this.#requireConnected();
    await this.#client.call('ToggleStream');
  }

  async toggleRecord(): Promise<void> {
    this.#requireConnected();
    await this.#client.call('ToggleRecord');
  }

  async toggleReplayBuffer(): Promise<void> {
    this.#requireConnected();
    await this.#client.call('ToggleReplayBuffer');
  }

  async saveReplayBuffer(): Promise<void> {
    this.#requireConnected();
    if (!this.store.state.obs.replayBuffer) throw new Error('Replay buffer is not running');
    await this.#client.call('SaveReplayBuffer');
  }

  async toggleInputMute(input: string): Promise<void> {
    this.#requireConnected();
    await this.#client.call('ToggleInputMute', { inputName: input });
  }

  async setInputVolume(input: string, db: number): Promise<void> {
    this.#requireConnected();
    await this.#client.call('SetInputVolume', { inputName: input, inputVolumeDb: Math.max(-100, Math.min(26, db)) });
  }

  /** Base64 data URL of a source/scene, for the Tier 1 preview. */
  async screenshot(source: string, width: number, format: 'jpg' | 'png' | 'webp' = 'jpg', quality = 60): Promise<string> {
    this.#requireConnected();
    const r = await this.#client.call('GetSourceScreenshot', {
      sourceName: source,
      imageFormat: format,
      imageWidth: width,
      imageCompressionQuality: quality,
    });
    return r.imageData as string;
  }

  // ---------- internals ----------

  #requireConnected(): void {
    if (!this.connected) throw new Error('OBS is not connected');
  }

  #requireStudio(): void {
    this.#requireConnected();
    if (!this.store.state.obs.studioMode) throw new Error('Turn on Studio Mode to use Cut / Auto / T-bar');
  }

  #patch(p: Partial<ObsState>): void {
    this.store.update((s) => ({ obs: { ...s.obs, ...p } }));
  }

  /**
   * Runs `fn` with a temporary transition (by kind) and, optionally, duration,
   * then restores the user's selection once the transition has finished.
   * Returns false (without running `fn`) when no transition of that kind exists.
   */
  #withTransition(want: { kind: string; durationMs?: number }, fn: () => Promise<unknown>): Promise<boolean> {
    const job = this.#queue.then(async () => {
      const list = await this.#client.call('GetSceneTransitionList');
      const transitions = list.transitions as Array<{ transitionName: string; transitionKind: string; transitionFixed: boolean }>;
      const pick = transitions.find((t) => t.transitionKind === want.kind);
      if (!pick) return false;
      const prevName: string | null = list.currentSceneTransitionName ?? null;
      const prevDuration = this.store.state.obs.transitionDuration;
      const switchName = pick.transitionName !== prevName;
      const switchDuration = want.durationMs !== undefined && !pick.transitionFixed && want.durationMs !== prevDuration;

      if (switchName) await this.#client.call('SetCurrentSceneTransition', { transitionName: pick.transitionName });
      if (switchDuration) await this.#client.call('SetCurrentSceneTransitionDuration', { transitionDuration: want.durationMs });
      try {
        await fn();
        // Let the transition run before touching the selection again.
        const runFor = pick.transitionFixed ? 0 : (want.durationMs ?? prevDuration ?? 300);
        if (switchName || switchDuration) await sleep(runFor + this.#opts.settleMs);
      } finally {
        if (switchName && prevName) await this.#client.call('SetCurrentSceneTransition', { transitionName: prevName }).catch(() => {});
        if (switchDuration && prevDuration) {
          await this.#client.call('SetCurrentSceneTransitionDuration', { transitionDuration: prevDuration }).catch(() => {});
        }
      }
      return true;
    });
    this.#queue = job.catch(() => {});
    return job;
  }

  async #connect(): Promise<void> {
    if (this.#stopped || this.#connecting) return;
    this.#connecting = true;
    try {
      await this.#client.connect(this.#opts.url, this.#opts.password || undefined, {
        rpcVersion: 1,
        eventSubscriptions: EventSubscription.All,
      });
      this.#attempt = 0;
      this.#authWarned = false;
      await this.#refresh();
      this.#opts.log?.('info', `OBS connected (${this.#opts.url})`);
      this.#opts.notice?.('info', 'OBS connected');
    } catch (err) {
      const code = (err as { code?: number }).code;
      if (code === AUTH_FAILED) {
        this.#patch({ connected: false, error: 'Wrong OBS WebSocket password (OBS_PASSWORD in .env)' });
        if (!this.#authWarned) {
          this.#authWarned = true;
          this.#opts.log?.('warn', 'OBS rejected the WebSocket password; set OBS_PASSWORD in .env');
          this.#opts.notice?.('error', 'OBS rejected the password. Set OBS_PASSWORD in .env on the PC.');
        }
      }
      this.#schedule();
    } finally {
      this.#connecting = false;
    }
  }

  #schedule(): void {
    if (this.#stopped) return;
    const b = this.#opts.backoff;
    const delay = b[Math.min(this.#attempt++, b.length - 1)]!;
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.#connect(), delay);
    this.#timer.unref?.();
  }

  /** Full state pull after (re)connecting. */
  async #refresh(): Promise<void> {
    const c = this.#client;
    const [scenes, studio, stream, record, replay] = await Promise.all([
      c.call('GetSceneList'),
      c.call('GetStudioModeEnabled'),
      c.call('GetStreamStatus').catch(() => ({ outputActive: false })),
      c.call('GetRecordStatus').catch(() => ({ outputActive: false })),
      // Fails when the replay buffer is not configured.
      c.call('GetReplayBufferStatus').catch(() => ({ outputActive: false })),
    ]);
    this.#patch({
      connected: true,
      running: true,
      error: null,
      studioMode: !!studio.studioModeEnabled,
      programScene: scenes.currentProgramSceneName ?? null,
      previewScene: studio.studioModeEnabled ? (scenes.currentPreviewSceneName ?? null) : null,
      scenes: orderScenes(scenes.scenes),
      streaming: !!stream.outputActive,
      recording: !!record.outputActive,
      replayBuffer: !!replay.outputActive,
    });
    await Promise.all([this.#refreshInputs(), this.#refreshTransitions(), this.#refreshDsk()]);
    await this.#refreshGraphics().catch(() => {});
    if (!this.#dskPoll) {
      this.#dskPoll = setInterval(() => {
        if (this.connected && this.store.state.obs.dsk.length) void this.#refreshDsk();
      }, 3000);
      this.#dskPoll.unref?.();
    }
  }

  /** Keyers from the Downstream Keyer plugin; empty when it is not installed. */
  async #refreshDsk(): Promise<void> {
    try {
      const data = await this.#dskCall('get_downstream_keyers', {});
      const keyers = (data.downstream_keyers ?? []) as Array<{ name: string; scene?: string; scenes?: Array<{ name: string }>; tie?: boolean }>;
      const dsk = keyers.map((k) => ({ name: k.name, scene: k.scene ?? '', scenes: (k.scenes ?? []).map((s) => s.name), tie: !!k.tie }));
      // Polled: only patch (and wake every device) when something changed.
      if (JSON.stringify(dsk) !== JSON.stringify(this.store.state.obs.dsk)) this.#patch({ dsk });
    } catch {
      if (this.store.state.obs.dsk.length) this.#patch({ dsk: [] });
    }
  }

  async #refreshScenes(): Promise<void> {
    const r = await this.#client.call('GetSceneList');
    this.#patch({ scenes: orderScenes(r.scenes) });
  }

  async #refreshTransitions(): Promise<void> {
    const [list, current] = await Promise.all([
      this.#client.call('GetSceneTransitionList'),
      this.#client.call('GetCurrentSceneTransition').catch(() => null),
    ]);
    const transitions: ObsTransition[] = (
      (list.transitions ?? []) as Array<{ transitionName: string; transitionKind: string; transitionFixed: boolean }>
    ).map((t) => ({ name: t.transitionName, kind: t.transitionKind, fixed: !!t.transitionFixed }));
    const duration = current && typeof current.transitionDuration === 'number' ? current.transitionDuration : this.store.state.obs.transitionDuration;
    this.#patch({ transitions, transition: list.currentSceneTransitionName ?? null, transitionDuration: duration });
  }

  /** Audio inputs = inputs that answer GetInputMute; video-only sources reject it. */
  async #refreshInputs(): Promise<void> {
    const { inputs } = await this.#client.call('GetInputList');
    const names = (inputs as Array<{ inputName: string }>).map((i) => i.inputName).slice(0, MAX_INPUTS * 2);
    const results = await Promise.allSettled(
      names.map(async (inputName): Promise<ObsInput> => {
        const [m, v] = await Promise.all([
          this.#client.call('GetInputMute', { inputName }),
          this.#client.call('GetInputVolume', { inputName }),
        ]);
        return { name: inputName, muted: !!m.inputMuted, volumeDb: Math.max(-100, Number(v.inputVolumeDb ?? -100)) };
      }),
    );
    const audio = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])).slice(0, MAX_INPUTS);
    this.#patch({ inputs: audio });
  }

  #updateInput(name: string, p: Partial<ObsInput>): void {
    this.store.update((s) => ({
      obs: { ...s.obs, inputs: s.obs.inputs.map((i) => (i.name === name ? { ...i, ...p } : i)) },
    }));
  }

  #wire(): void {
    const c = this.#client;
    const soft = (fn: () => Promise<void>) => () => void fn().catch(() => {});

    c.on('ConnectionClosed', () => {
      const wasConnected = this.store.state.obs.connected;
      this.store.update((s) => ({
        obs: {
          ...s.obs,
          connected: false,
          programScene: null,
          previewScene: null,
          scenes: [],
          inputs: [],
          streaming: false,
          recording: false,
          replayBuffer: false,
          transitions: [],
          transition: null,
          transitionActive: false,
        },
      }));
      this.#setGfx({ obs: 'no-obs', missingIn: [] });
      if (wasConnected) {
        this.#opts.log?.('warn', 'OBS connection closed');
        this.#opts.notice?.('warn', 'OBS disconnected');
      }
      if (!this.#connecting) this.#schedule();
    });

    c.on('CurrentProgramSceneChanged', (e) => this.#patch({ programScene: e.sceneName }));
    c.on('CurrentPreviewSceneChanged', (e) => this.store.state.obs.studioMode && this.#patch({ previewScene: e.sceneName }));
    c.on('SceneListChanged', (e) => {
      this.#patch({ scenes: orderScenes(e.scenes) });
      this.#scheduleGraphicsCheck();
    });
    // A scene made in OBS after setup gets the overlay too.
    c.on('SceneCreated', (e) => {
      const g = this.store.state.graphics.obs;
      if (e.isGroup || !this.#wantsOverlay(e.sceneName) || (g !== 'ready' && g !== 'partial')) return;
      void this.#nestOverlay(e.sceneName)
        .then(() => this.#scheduleGraphicsCheck())
        .catch(() => {});
    });
    c.on('SceneItemCreated', () => this.#scheduleGraphicsCheck());
    c.on('SceneItemRemoved', () => this.#scheduleGraphicsCheck());
    c.on('SceneNameChanged', soft(() => this.#refreshScenes()));
    c.on('StudioModeStateChanged', (e) => {
      if (!e.studioModeEnabled) return this.#patch({ studioMode: false, previewScene: null });
      this.#patch({ studioMode: true });
      void c
        .call('GetCurrentPreviewScene')
        .then((r) => this.#patch({ previewScene: r.currentPreviewSceneName ?? r.sceneName ?? null }))
        .catch(() => {});
    });
    c.on('StreamStateChanged', (e) => this.#patch({ streaming: !!e.outputActive }));
    c.on('RecordStateChanged', (e) => this.#patch({ recording: !!e.outputActive }));
    c.on('ReplayBufferStateChanged', (e) => this.#patch({ replayBuffer: !!e.outputActive }));
    c.on('InputMuteStateChanged', (e) => this.#updateInput(e.inputName, { muted: !!e.inputMuted }));
    c.on('InputVolumeChanged', (e) => this.#updateInput(e.inputName, { volumeDb: Math.max(-100, Number(e.inputVolumeDb)) }));
    c.on('InputCreated', soft(() => this.#refreshInputs()));
    c.on('InputRemoved', soft(() => this.#refreshInputs()));
    c.on('InputNameChanged', soft(() => this.#refreshInputs()));
    c.on('CurrentSceneTransitionChanged', (e) => {
      this.#patch({ transition: e.transitionName ?? null });
      // A transition added in OBS since the last pull: refresh the list (no event exists for that).
      if (e.transitionName && !this.store.state.obs.transitions.some((t) => t.name === e.transitionName)) {
        void this.#refreshTransitions().catch(() => {});
      }
    });
    c.on('CurrentSceneTransitionDurationChanged', (e) => this.#patch({ transitionDuration: Number(e.transitionDuration) }));
    c.on('SceneTransitionStarted', () => this.#patch({ transitionActive: true }));
    c.on('SceneTransitionEnded', () => this.#patch({ transitionActive: false }));
    c.on('ExitStarted', () => this.#patch({ running: false }));
    c.on('VendorEvent', (e) => {
      if (e.vendorName !== DSK_VENDOR) return;
      if (e.eventType === 'dsk_scene_changed' && e.eventData?.dsk_name) {
        const { dsk_name, new_scene } = e.eventData as { dsk_name: string; new_scene?: string };
        this.store.update((s) => ({
          obs: { ...s.obs, dsk: s.obs.dsk.map((k) => (k.name === dsk_name ? { ...k, scene: new_scene ?? '' } : k)) },
        }));
      } else {
        void this.#refreshDsk();
      }
    });
    // A scene renamed or removed may be on a keyer.
    c.on('SceneNameChanged', soft(() => this.#refreshDsk()));
    c.on('SceneRemoved', soft(() => this.#refreshDsk()));
  }
}

/** OBS lists scenes bottom-up (sceneIndex 0 = last). Decks show them top-down like the OBS UI and Multiview. */
function orderScenes(raw: unknown): ObsState['scenes'] {
  const list = (Array.isArray(raw) ? raw : []) as Array<{ sceneName?: string; sceneIndex?: number }>;
  return list
    .filter((s): s is { sceneName: string; sceneIndex?: number } => typeof s.sceneName === 'string')
    .sort((a, b) => (b.sceneIndex ?? 0) - (a.sceneIndex ?? 0))
    .map((s) => ({ name: s.sceneName }));
}
