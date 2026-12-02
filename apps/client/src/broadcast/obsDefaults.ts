import type { ObsState, ObsTransition } from '@snapdeck/shared/client';

export type { ObsState, ObsTransition };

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
  transitions: [],
  transition: null,
  transitionDuration: null,
  transitionActive: false,
  ftbScene: 'FTB',
  dsk: [],
  lowerThirds: false,
};

/**
 * Hardware-switcher legend for an OBS transition: MIX, DIP, WIPE, STING.
 * The OBS name is shown under it on the key.
 */
export function transitionLegend(t: ObsTransition): string {
  switch (t.kind) {
    case 'fade_transition':
      return 'MIX';
    case 'fade_to_color_transition':
      return 'DIP';
    case 'swipe_transition':
    case 'slide_transition':
    case 'wipe_transition':
      return 'WIPE';
    case 'obs_stinger_transition':
      return 'STING';
    case 'cut_transition':
      return 'CUT';
    default:
      return t.name.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 4).toUpperCase() || 'FX';
  }
}

export const formatRate = (ms: number | null) => (ms === null ? '—' : `${(ms / 1000).toLocaleString(undefined, { maximumFractionDigits: 2 })} s`);
