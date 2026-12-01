import type { ObsState } from '@snapdeck/shared/client';

export type { ObsState };

export const emptyObs: ObsState = {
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
};
