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
});
