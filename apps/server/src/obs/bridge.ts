import OBSWebSocket, { EventSubscription } from 'obs-websocket-js';
import type { ObsInput, ObsState } from '@snapdeck/shared';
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
}

const MAX_INPUTS = 24;
/** Close code obs-websocket uses for a failed password. */
const AUTH_FAILED = 4009;

/**
 * Owns state.obs. Connects to OBS WebSocket v5 and keeps reconnecting while
 * OBS is closed, mirrors scenes / Studio Mode / outputs / audio inputs into
 * the store from events, and exposes the switcher actions.
 */
export class ObsBridge {
  #client: ObsClient;
  #timer: NodeJS.Timeout | null = null;
  #attempt = 0;
  #stopped = true;
  #connecting = false;
  #authWarned = false;
  readonly #opts: Required<Pick<ObsBridgeOptions, 'backoff'>> & ObsBridgeOptions;

  constructor(
    private readonly store: Store,
    opts: ObsBridgeOptions,
    client?: ObsClient,
  ) {
    this.#opts = { backoff: [1000, 2000, 5000], ...opts };
    this.#client = client ?? (new OBSWebSocket() as unknown as ObsClient);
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
    await this.#client.disconnect().catch(() => {});
  }

  /** Try now (e.g. OBS just started), skipping the backoff wait. */
  poke(): void {
    if (this.#stopped || this.connected || this.#connecting) return;
    if (this.#timer) clearTimeout(this.#timer);
    void this.#connect();
  }

  // ---------- actions ----------

  async selectScene(scene: string): Promise<void> {
    this.#requireConnected();
    if (this.store.state.obs.studioMode) await this.#client.call('SetCurrentPreviewScene', { sceneName: scene });
    else await this.#client.call('SetCurrentProgramScene', { sceneName: scene });
  }

  async programScene(scene: string): Promise<void> {
    this.#requireConnected();
    await this.#client.call('SetCurrentProgramScene', { sceneName: scene });
  }

  /** Preview -> Program with a hard cut, then restore the selected transition. */
  async cut(): Promise<void> {
    this.#requireStudio();
    const list = await this.#client.call('GetSceneTransitionList');
    const current: string | null = list.currentSceneTransitionName ?? null;
    const cut = (list.transitions as Array<{ transitionName: string; transitionKind: string }>).find(
      (t) => t.transitionKind === 'cut_transition',
    );
    if (!cut || cut.transitionName === current) {
      // No cut transition installed, or it is already selected.
      if (!cut) {
        const preview = this.store.state.obs.previewScene;
        if (!preview) throw new Error('Nothing on Preview');
        await this.#client.call('SetCurrentProgramScene', { sceneName: preview });
        return;
      }
      await this.#client.call('TriggerStudioModeTransition');
      return;
    }
    await this.#client.call('SetCurrentSceneTransition', { transitionName: cut.transitionName });
    try {
      await this.#client.call('TriggerStudioModeTransition');
    } finally {
      if (current) await this.#client.call('SetCurrentSceneTransition', { transitionName: current }).catch(() => {});
    }
  }

  async auto(): Promise<void> {
    this.#requireStudio();
    await this.#client.call('TriggerStudioModeTransition');
  }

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
    if (!this.store.state.obs.studioMode) throw new Error('Turn on Studio Mode to use Cut / Auto');
  }

  #patch(p: Partial<ObsState>): void {
    this.store.update((s) => ({ obs: { ...s.obs, ...p } }));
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
    await this.#refreshInputs();
  }

  async #refreshScenes(): Promise<void> {
    const r = await this.#client.call('GetSceneList');
    this.#patch({ scenes: orderScenes(r.scenes) });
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
        obs: { ...s.obs, connected: false, programScene: null, previewScene: null, scenes: [], inputs: [], streaming: false, recording: false, replayBuffer: false },
      }));
      if (wasConnected) {
        this.#opts.log?.('warn', 'OBS connection closed');
        this.#opts.notice?.('warn', 'OBS disconnected');
      }
      if (!this.#connecting) this.#schedule();
    });

    c.on('CurrentProgramSceneChanged', (e) => this.#patch({ programScene: e.sceneName }));
    c.on('CurrentPreviewSceneChanged', (e) => this.store.state.obs.studioMode && this.#patch({ previewScene: e.sceneName }));
    c.on('SceneListChanged', (e) => this.#patch({ scenes: orderScenes(e.scenes) }));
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
    c.on('ExitStarted', () => this.#patch({ running: false }));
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
