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
const useDemoGfx = create<{ g: GraphicsState; logoUrl: string | null; setLogo: (url: string | null) => void; run: (a: GfxAction) => void }>()((set) => ({
  g: DEMO_GFX,
  logoUrl: null,
  setLogo: (logoUrl) => set((s) => ({ logoUrl, g: { ...s.g, logo: logoUrl ? 'demo' : null } })),
  run: (a) =>
    set((s) => {
      if (a.type === 'gfx.logo.remove') return { logoUrl: null, g: { ...s.g, logo: null } };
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
  /** Logo image for previews in the app, or null. */
  logoUrl: string | null;
  uploadLogo: (file: File) => Promise<void>;
  removeLogo: () => void;
}

/** Scales a picked image down (logos never need more) and re-encodes it as PNG, keeping transparency. */
async function shrinkImage(file: File, max = 600): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bmp.width * scale));
  canvas.height = Math.max(1, Math.round(bmp.height * scale));
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not read that image'))), 'image/png'));
}

export function useGraphics(): GraphicsControls {
  const real = useDeck((s) => s.view?.graphics);
  const obsConnected = useDeck((s) => !!s.view?.obs.connected);
  const press = useDeck((s) => s.press);
  const demoG = useDemoGfx((s) => s.g);
  const runDemo = useDemoGfx((s) => s.run);
  const demoLogo = useDemoGfx((s) => s.logoUrl);
  const setDemoLogo = useDemoGfx((s) => s.setLogo);
  const auth = useDeck((s) => s.auth);
  const deviceId = useDeck((s) => s.profile.deviceId);
  const toast = useDeck((s) => s.showToast);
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
    logoUrl: demo ? demoLogo : g.logo ? `/api/graphics/logo?v=${g.logo}` : null,
    removeLogo: () => run({ type: 'gfx.logo.remove' }),
    uploadLogo: async (file) => {
      try {
        const png = await shrinkImage(file);
        if (demo) return setDemoLogo(URL.createObjectURL(png));
        if (!auth) throw new Error('Not paired');
        const r = await fetch('/api/graphics/logo', {
          method: 'POST',
          headers: { 'content-type': 'image/png', authorization: `Bearer ${auth.token}`, 'x-snapdeck-device': deviceId },
          body: png,
        });
        if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? `Upload failed (${r.status})`);
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Upload failed');
      }
    },
  };
}
