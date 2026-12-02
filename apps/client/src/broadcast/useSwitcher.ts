import { create } from 'zustand';
import { emptyObs, type ObsState, type ObsTransition } from './obsDefaults';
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
  transitions: [
    { name: 'Cut', kind: 'cut_transition', fixed: true },
    { name: 'Fade', kind: 'fade_transition', fixed: false },
    { name: 'Fade to Color', kind: 'fade_to_color_transition', fixed: false },
    { name: 'Swipe', kind: 'swipe_transition', fixed: false },
    { name: 'Stinger', kind: 'obs_stinger_transition', fixed: true },
  ],
  transition: 'Fade',
  transitionDuration: 300,
  dsk: [{ name: 'DSK 1', scene: '', scenes: ['Lower Third', 'Timer', 'Logo'], tie: false }],
  lowerThirds: true,
};

const useDemo = create<{ obs: ObsState; set: (p: Partial<ObsState>) => void; ftbReturn: string | null; setReturn: (s: string | null) => void }>()(
  (set) => ({
    obs: DEMO_OBS,
    set: (p) => set((s) => ({ obs: { ...s.obs, ...p } })),
    ftbReturn: null,
    setReturn: (ftbReturn) => set({ ftbReturn }),
  }),
);

export interface Switcher {
  obs: ObsState;
  demo: boolean;
  /** Can scene keys act? */
  live: boolean;
  /** Scenes for the buses (the fade-to-black scene is hidden). */
  busScenes: string[];
  /** Can CUT / AUTO act? (Studio Mode only) */
  canTransition: boolean;
  /** Selected transition, if OBS reported it. */
  current: ObsTransition | null;
  /** Transitions worth a style key (everything but Cut, which has its own key). */
  styles: ObsTransition[];
  /** Duration and T-bar only apply to adjustable transitions. */
  adjustable: boolean;
  ftbActive: boolean;
  select: (scene: string) => void;
  /** Program bus: take a scene straight to air with a hard cut. */
  take: (scene: string) => void;
  cut: () => void;
  auto: () => void;
  pickTransition: (name: string) => void;
  setRate: (ms: number) => void;
  tbar: (position: number, release: boolean) => void;
  ftb: () => void;
  /** Downstream keyer: show the scene, or clear it if showing. */
  dskToggle: (dsk: string, scene: string) => void;
  dskClear: (dsk: string) => void;
  dskAdd: (dsk: string, scene: string) => void;
  dskTie: (dsk: string, tie: boolean) => void;
  /** Animated Lower Thirds: 0 = master switch, 1-4 = lower third. */
  altSwitch: (lt: number) => void;
  altSlot: (lt: number, slot: number) => void;
}

export function useSwitcher(): Switcher {
  const real = useDeck((s) => s.view?.obs) ?? emptyObs;
  const press = useDeck((s) => s.press);
  const demoObs = useDemo((s) => s.obs);
  const setDemo = useDemo((s) => s.set);
  const ftbReturn = useDemo((s) => s.ftbReturn);
  const setReturn = useDemo((s) => s.setReturn);
  const demo = DEMO && !real.connected;
  const obs = demo ? demoObs : real;

  const current = obs.transitions.find((t) => t.name === obs.transition) ?? null;
  const swap = () => setDemo({ programScene: obs.previewScene, previewScene: obs.programScene });

  return {
    obs,
    demo,
    live: obs.connected,
    // Overlay scenes (fade-to-black, anything on a downstream keyer) are not shots.
    busScenes: obs.scenes.map((s) => s.name).filter((n) => n !== obs.ftbScene && !obs.dsk.some((k) => k.scenes.includes(n))),
    canTransition: obs.connected && obs.studioMode && !!obs.previewScene,
    current,
    styles: obs.transitions.filter((t) => t.kind !== 'cut_transition'),
    adjustable: !!current && !current.fixed,
    ftbActive: !!obs.programScene && obs.programScene === obs.ftbScene,
    select: (scene) =>
      demo
        ? setDemo(obs.studioMode ? { previewScene: scene } : { programScene: scene })
        : press({ type: 'obs.scene.select', scene }, `scene-${scene}`),
    take: (scene) => (demo ? setDemo({ programScene: scene }) : press({ type: 'obs.scene.program', scene }, `pgm-${scene}`)),
    cut: () => (demo ? swap() : press({ type: 'obs.transition.cut' }, 'cut')),
    auto: () => (demo ? swap() : press({ type: 'obs.transition.auto' }, 'auto')),
    pickTransition: (name) => (demo ? setDemo({ transition: name }) : press({ type: 'obs.transition.select', name }, `tr-${name}`)),
    setRate: (ms) => (demo ? setDemo({ transitionDuration: ms }) : press({ type: 'obs.transition.duration', ms }, `rate-${ms}`)),
    tbar: (position, release) => {
      if (demo) {
        if (release && position >= 1) swap();
        return;
      }
      press({ type: 'obs.tbar', position, release });
    },
    dskToggle: (dsk, scene) =>
      demo
        ? setDemo({ dsk: obs.dsk.map((k) => (k.name === dsk ? { ...k, scene: k.scene === scene ? '' : scene } : k)) })
        : press({ type: 'obs.dsk.toggle', dsk, scene }, `dsk-${dsk}-${scene}`),
    dskClear: (dsk) =>
      demo
        ? setDemo({ dsk: obs.dsk.map((k) => (k.name === dsk ? { ...k, scene: '' } : k)) })
        : press({ type: 'obs.dsk.select', dsk, scene: '' }, `dsk-${dsk}-clear`),
    dskAdd: (dsk, scene) =>
      demo
        ? setDemo({ dsk: obs.dsk.map((k) => (k.name === dsk ? { ...k, scenes: [...k.scenes, scene] } : k)) })
        : press({ type: 'obs.dsk.add', dsk, scene }),
    dskTie: (dsk, tie) =>
      demo
        ? setDemo({ dsk: obs.dsk.map((k) => (k.name === dsk ? { ...k, tie } : k)) })
        : press({ type: 'obs.dsk.tie', dsk, tie }, `dsk-${dsk}-tie`),
    altSwitch: (lt) => (demo ? undefined : press({ type: 'obs.alt.switch', lt }, `alt-${lt}`)),
    altSlot: (lt, slot) => (demo ? undefined : press({ type: 'obs.alt.slot', lt, slot }, `alt-${lt}-${slot}`)),
    ftb: () => {
      if (!demo) return press({ type: 'obs.ftb.toggle' }, 'ftb');
      if (obs.programScene === obs.ftbScene) {
        setDemo({ programScene: ftbReturn ?? obs.scenes[0]?.name ?? null });
        setReturn(null);
      } else {
        setReturn(obs.programScene);
        setDemo({ programScene: obs.ftbScene });
      }
    },
  };
}
