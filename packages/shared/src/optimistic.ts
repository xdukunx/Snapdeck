import type { Action } from './actions';
import type { AppState } from './state';

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/**
 * Predicts an action's effect so the UI can update before the server answers.
 * Returns the same object when the action has no predictable state effect.
 * The server's mock adapter uses the same function, so prediction and truth
 * agree whenever the OS call succeeds.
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
    default:
      return state;
  }
}
