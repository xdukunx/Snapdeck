import { create } from 'zustand';
import {
  applyOptimistic,
  emptyGraphicsState,
  type Action,
  type AppState,
  type GraphicsState,
  type LowerThirdStyle,
} from '@snapdeck/shared/client';
import { useDeck } from '../store/deck';
import { DEMO } from './useSwitcher';

const DEMO_GFX: GraphicsState = {
  ...emptyGraphicsState('http://127.0.0.1:7419/overlay'),
  lowerThirds: [
    { id: 'd1', name: 'Alesha Fadhana', title: 'Host' },
    { id: 'd2', name: 'Dr. Rina Kartika', title: 'Keynote speaker' },
    { id: 'd3', name: 'Live from Surabaya', title: '' },
  ],
  obs: 'missing',
};

type GfxAction = Extract<Action, { type: `gfx.${string}` }>;

/** In demo mode the graphics run locally, through the same reducer the server mirrors. */
const useDemoGfx = create<{ g: GraphicsState; run: (a: GfxAction) => void }>()((set) => ({
  g: DEMO_GFX,
  run: (a) =>
    set((s) => {
      if (a.type === 'gfx.lt.add') {
        return { g: { ...s.g, lowerThirds: [...s.g.lowerThirds, { id: Math.random().toString(36).slice(2, 8), name: a.name, title: a.title }] } };
      }
      if (a.type === 'gfx.setupObs') return { g: { ...s.g, obs: 'ready' } };
      return { g: applyOptimistic({ graphics: s.g } as AppState, a).graphics };
    }),
}));

export interface GraphicsControls {
  g: GraphicsState;
  demo: boolean;
  add: (name: string, title: string) => void;
  update: (id: string, name: string, title: string) => void;
  remove: (id: string) => void;
  toggle: (id: string) => void;
  hide: () => void;
  settings: (p: { autoHideSec?: number; style?: LowerThirdStyle; accent?: string }) => void;
  setupObs: () => void;
}

export function useGraphics(): GraphicsControls {
  const real = useDeck((s) => s.view?.graphics);
  const obsConnected = useDeck((s) => !!s.view?.obs.connected);
  const press = useDeck((s) => s.press);
  const demoG = useDemoGfx((s) => s.g);
  const runDemo = useDemoGfx((s) => s.run);
  const demo = DEMO && !obsConnected;
  // A snapshot cached by an older server has no graphics slice yet.
  const g = demo ? demoG : (real ?? emptyGraphicsState());

  const run = (a: GfxAction, buttonId?: string) => (demo ? runDemo(a) : press(a, buttonId));
  return {
    g,
    demo,
    add: (name, title) => run({ type: 'gfx.lt.add', name, title }),
    update: (id, name, title) => run({ type: 'gfx.lt.update', id, name, title }),
    remove: (id) => run({ type: 'gfx.lt.remove', id }),
    toggle: (id) => run({ type: 'gfx.lt.toggle', id }, `lt-${id}`),
    hide: () => run({ type: 'gfx.lt.hide' }, 'lt-hide'),
    settings: (p) => run({ type: 'gfx.settings', ...p }),
    setupObs: () => run({ type: 'gfx.setupObs' }, 'gfx-setup'),
  };
}
