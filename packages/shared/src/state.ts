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
  /** Animated Lower Thirds hotkey script is loaded in OBS. */
  lowerThirds: boolean;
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

export interface AppState {
  /** Server-wide mode; Phase 3 flips it automatically when OBS is in use. */
  mode: Mode;
  /** When true, auto-switching never changes `mode`. */
  autoSwitchLock: boolean;
  system: SystemState;
  obs: ObsState;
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
  lowerThirds: false,
});
