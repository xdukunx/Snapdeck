import type { Action } from './actions';
import type { AppState } from './state';

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/**
 * Predicts an action's effect so the UI can update before the server answers.
 * Returns the same object when the action has no predictable state effect
 * (stream/record toggles wait for OBS to confirm: they can fail or take time).
 * The server's mock adapter uses the same function, so prediction and truth
 * agree whenever the call succeeds.
 */
export function applyOptimistic(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'system.volume.step':
      return {
        ...state,
        system: { ...state.system, volume: clamp(state.system.volume + action.delta, 0, 100), muted: false },
      };
    case 'system.volume.set':
      return { ...state, system: { ...state.system, volume: clamp(Math.round(action.value), 0, 100) } };
    case 'system.mute.toggle':
      return { ...state, system: { ...state.system, muted: !state.system.muted } };
    case 'deck.mode.set':
      return { ...state, mode: action.mode };
    case 'deck.autoSwitchLock.toggle':
      return { ...state, autoSwitchLock: !state.autoSwitchLock };

    case 'obs.scene.select':
      if (!state.obs.connected) return state;
      return state.obs.studioMode
        ? { ...state, obs: { ...state.obs, previewScene: action.scene } }
        : { ...state, obs: { ...state.obs, programScene: action.scene } };
    case 'obs.scene.program':
      if (!state.obs.connected) return state;
      return { ...state, obs: { ...state.obs, programScene: action.scene } };
    case 'obs.transition.select':
      if (!state.obs.connected) return state;
      return { ...state, obs: { ...state.obs, transition: action.name } };
    case 'obs.transition.duration':
      if (!state.obs.connected) return state;
      return { ...state, obs: { ...state.obs, transitionDuration: action.ms } };
    case 'gfx.lt.toggle':
      return { ...state, graphics: { ...state.graphics, live: state.graphics.live === action.id ? null : action.id } };
    case 'gfx.lt.hide':
      return { ...state, graphics: { ...state.graphics, live: null } };
    case 'gfx.lt.update':
      return {
        ...state,
        graphics: {
          ...state.graphics,
          lowerThirds: state.graphics.lowerThirds.map((l) => (l.id === action.id ? { ...l, name: action.name, title: action.title } : l)),
        },
      };
    case 'gfx.lt.remove':
      return {
        ...state,
        graphics: {
          ...state.graphics,
          lowerThirds: state.graphics.lowerThirds.filter((l) => l.id !== action.id),
          live: state.graphics.live === action.id ? null : state.graphics.live,
        },
      };
    case 'gfx.settings': {
      const { type: _t, ...rest } = action;
      const defined = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
      return { ...state, graphics: { ...state.graphics, ...defined } };
    }
    case 'obs.dsk.select':
    case 'obs.dsk.toggle': {
      if (!state.obs.connected) return state;
      const target = action.type === 'obs.dsk.select' ? action.scene : undefined;
      return {
        ...state,
        obs: {
          ...state.obs,
          dsk: state.obs.dsk.map((k) =>
            k.name !== action.dsk ? k : { ...k, scene: target ?? (k.scene === action.scene ? '' : action.scene) },
          ),
        },
      };
    }
    case 'obs.dsk.tie':
      return {
        ...state,
        obs: { ...state.obs, dsk: state.obs.dsk.map((k) => (k.name === action.dsk ? { ...k, tie: action.tie } : k)) },
      };
    case 'obs.input.mute.toggle':
      return {
        ...state,
        obs: {
          ...state.obs,
          inputs: state.obs.inputs.map((i) => (i.name === action.input ? { ...i, muted: !i.muted } : i)),
        },
      };
    case 'obs.input.volume.set':
      return {
        ...state,
        obs: {
          ...state.obs,
          inputs: state.obs.inputs.map((i) => (i.name === action.input ? { ...i, volumeDb: action.db } : i)),
        },
      };
    default:
      return state;
  }
}

/** OBS-style fader curve: position 0..1 <-> dB. Cubic, like the OBS mixer. */
export const faderToDb = (pos: number) => (pos <= 0 ? -100 : Math.max(-100, 20 * Math.log10(Math.pow(clamp(pos, 0, 1), 3))));
export const dbToFader = (db: number) => (db <= -100 ? 0 : clamp(Math.cbrt(Math.pow(10, db / 20)), 0, 1));
