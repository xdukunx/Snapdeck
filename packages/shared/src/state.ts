import type { DeckConfig } from './deck';

export type Mode = 'system' | 'broadcast';
export type DeviceRole = 'phone' | 'tablet';

export interface ActiveWindow {
  title: string;
  process: string;
}

export interface SystemState {
  /** 0..100 */
  volume: number;
  muted: boolean;
  activeWindow: ActiveWindow | null;
  /** Which OS adapter is running; 'mock' until Phase 2. */
  adapter: 'mock' | 'windows';
}

export interface ObsScene {
  name: string;
}

export interface ObsInput {
  name: string;
  muted: boolean;
  /** dB, -100..0 */
  volumeDb: number;
}

export interface ObsTransition {
  name: string;
  /** OBS kind, e.g. fade_transition, cut_transition, obs_stinger_transition. */
  kind: string;
  /** Fixed-length transitions (Cut, Stinger) ignore the duration and the T-bar. */
  fixed: boolean;
}

/** One Downstream Keyer (obs-downstream-keyer plugin). */
export interface ObsDsk {
  name: string;
  /** Scene currently keyed over Program ('' = nothing). */
  scene: string;
  /** Scenes configured on this keyer, in order. */
  scenes: string[];
  /** Tie: the keyer follows the next Program transition. */
  tie: boolean;
}

export interface ObsState {
  /** obs64.exe is running (seen by the OS adapter, even without WebSocket). */
  running: boolean;
  /** WebSocket session established. */
  connected: boolean;
  /** Last connection problem worth showing (wrong password, ...). */
  error: string | null;
  studioMode: boolean;
  programScene: string | null;
  previewScene: string | null;
  scenes: ObsScene[];
  inputs: ObsInput[];
  streaming: boolean;
  recording: boolean;
  replayBuffer: boolean;
  /** Transitions configured in OBS, in OBS order. */
  transitions: ObsTransition[];
  /** Transition AUTO (and scene switches without Studio Mode) will use. */
  transition: string | null;
  /** Shared OBS transition duration in ms (null when unknown). */
  transitionDuration: number | null;
  /** A transition is running right now. */
  transitionActive: boolean;
  /** Empty scene used for fade to black. Program on this scene = FTB active. */
  ftbScene: string;
  /** Downstream keyers; empty when the plugin is not installed. */
  dsk: ObsDsk[];
}

export interface ConnectedDevice {
  deviceId: string;
  deviceName: string;
  role: DeviceRole;
  connectedAt: number;
}

export interface ServerInfo {
  name: string;
  version: string;
  startedAt: number;
  features: {
    /** Tier 1: OBS screenshot preview available. */
    screenshots: boolean;
    /** Tier 2: a WHEP endpoint (go2rtc / MediaMTX) is configured. */
    whep: boolean;
    /**
     * What the Tier 2 video contains: 'hd' = Preview | Program side by side at
     * full resolution (scene tiles come from screenshots); 'multiview' = the
     * whole OBS Multiview as one picture.
     */
    liveLayout: 'hd' | 'multiview';
  };
}

/** A saved lower third (name strap). */
export interface LowerThird {
  id: string;
  name: string;
  title: string;
}

/** line: logo, accent rule, text sliding out from behind it. strap: solid blocks. card: white card. */
export type LowerThirdStyle = 'line' | 'strap' | 'card';

/** Snapdeck's own on-air graphics, rendered by its OBS browser source. */
export interface GraphicsState {
  lowerThirds: LowerThird[];
  /** Id of the lower third on air, or null. */
  live: string | null;
  /** Hide automatically after this many seconds (0 = stay until hidden). */
  autoHideSec: number;
  style: LowerThirdStyle;
  /** Accent colour of the strap (CSS colour). */
  accent: string;
  /** Version of the uploaded logo (changes on every upload), or null when there is none. */
  logo: string | null;
  /** Where the overlay page lives for the OBS browser source. */
  overlayUrl: string;
  /**
   * Is the overlay wired into OBS?
   *  ready     the overlay scene sits on top of every scene
   *  partial   some scenes lack it (see missingIn); one tap fixes it
   *  missing   not set up yet; one tap in the app does it
   *  no-obs    OBS not connected
   */
  obs: 'ready' | 'partial' | 'missing' | 'no-obs';
  /** Scenes without the overlay when obs = 'partial'. */
  missingIn: string[];
}

export interface AppState {
  /** Server-wide mode; Phase 3 flips it automatically when OBS is in use. */
  mode: Mode;
  /** When true, auto-switching never changes `mode`. */
  autoSwitchLock: boolean;
  system: SystemState;
  obs: ObsState;
  graphics: GraphicsState;
  decks: DeckConfig;
  devices: ConnectedDevice[];
  server: ServerInfo;
}

export type StateKey = keyof AppState;

/** Top-level slices that changed; each value replaces the whole slice. */
export type StatePatch = Partial<AppState>;

export const emptyObsState = (): ObsState => ({
  running: false,
  connected: false,
  error: null,
  studioMode: false,
  programScene: null,
  previewScene: null,
  scenes: [],
  inputs: [],
  streaming: false,
  recording: false,
  replayBuffer: false,
  transitions: [],
  transition: null,
  transitionDuration: null,
  transitionActive: false,
  ftbScene: 'FTB',
  dsk: [],
});

/** OBS scene that holds Snapdeck's overlay browser source; nested on top of every scene. */
export const GRAPHICS_SCENE = 'Snapdeck Graphics';
/** The browser source inside it. */
export const GRAPHICS_SOURCE = 'Snapdeck Overlay';

export const emptyGraphicsState = (overlayUrl = ''): GraphicsState => ({
  lowerThirds: [],
  live: null,
  autoHideSec: 0,
  style: 'line',
  accent: '#e11d48',
  logo: null,
  overlayUrl,
  obs: 'no-obs',
  missingIn: [],
});
