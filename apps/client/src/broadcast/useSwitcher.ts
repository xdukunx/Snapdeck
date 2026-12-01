import { create } from 'zustand';
import { emptyObs, type ObsState } from './obsDefaults';
import { useDeck } from '../store/deck';

/** `?demo` simulates OBS while it is not connected, so the switcher can be tried anywhere. */
export const DEMO = new URLSearchParams(location.search).has('demo');

const DEMO_OBS: ObsState = {
  ...emptyObs,
  running: true,
  connected: true,
  studioMode: true,
  programScene: 'Cam 1',
  previewScene: 'Cam 2',
  scenes: ['Cam 1', 'Cam 2', 'Cam 3', 'Wide', 'Slides', 'BRB'].map((name) => ({ name })),
  inputs: [
    { name: 'Mic/Aux', muted: false, volumeDb: -6 },
    { name: 'Desktop Audio', muted: false, volumeDb: -14 },
    { name: 'Music', muted: true, volumeDb: -22 },
  ],
  streaming: true,
};

const useDemo = create<{ obs: ObsState; set: (p: Partial<ObsState>) => void }>()((set) => ({
  obs: DEMO_OBS,
  set: (p) => set((s) => ({ obs: { ...s.obs, ...p } })),
}));

export interface Switcher {
  obs: ObsState;
  demo: boolean;
  /** Can scene keys act? */
  live: boolean;
  /** Can CUT / AUTO act? (Studio Mode only) */
  canTransition: boolean;
  select: (scene: string) => void;
  cut: () => void;
  auto: () => void;
}

export function useSwitcher(): Switcher {
  const real = useDeck((s) => s.view?.obs) ?? emptyObs;
  const press = useDeck((s) => s.press);
  const demoObs = useDemo((s) => s.obs);
  const setDemo = useDemo((s) => s.set);
  const demo = DEMO && !real.connected;
  const obs = demo ? demoObs : real;

  const swap = () => setDemo({ programScene: obs.previewScene, previewScene: obs.programScene });

  return {
    obs,
    demo,
    live: obs.connected,
    canTransition: obs.connected && obs.studioMode && !!obs.previewScene,
    select: (scene) =>
      demo
        ? setDemo(obs.studioMode ? { previewScene: scene } : { programScene: scene })
        : press({ type: 'obs.scene.select', scene }, `scene-${scene}`),
    cut: () => (demo ? swap() : press({ type: 'obs.transition.cut' }, 'cut')),
    auto: () => (demo ? swap() : press({ type: 'obs.transition.auto' }, 'auto')),
  };
}
