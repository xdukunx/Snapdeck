import { create } from 'zustand';
import {
  PROTOCOL_VERSION,
  applyOptimistic,
  type Action,
  type AppState,
  type Mode,
  type PreviewFrameMsg,
  type ServerMessage,
} from '@snapdeck/shared/client';
import {
  loadAuth,
  loadCachedSnapshot,
  loadProfile,
  randomId,
  saveAuth,
  saveCachedSnapshot,
  saveProfile,
  type Auth,
  type DeviceProfile,
} from '../device/profile';
import { Connection, type ConnState } from '../net/socket';

/** Drop an optimistic prediction if the server never answers. */
const ACK_TIMEOUT_MS = 3000;

interface Pending {
  action: Action;
  buttonId?: string;
  timer: number;
}

export interface Flash {
  buttonId: string;
  ok: boolean;
  at: number;
}

interface CachedSnapshot {
  seq: number;
  state: AppState;
}

export interface DeckStore {
  /** Last state confirmed by the server (or the cached copy from the last session). */
  confirmed: AppState | null;
  /** confirmed + pending predictions: what the UI renders. */
  view: AppState | null;
  seq: number;
  /** True while showing the cached snapshot from a previous session. */
  stale: boolean;
  conn: ConnState;
  rttMs: number | null;
  /** Page load → first live snapshot, for the <100 ms target. */
  hydrateMs: number | null;
  profile: DeviceProfile;
  auth: Auth | null;
  toast: { text: string; at: number } | null;
  flash: Flash | null;

  press: (action: Action, buttonId?: string) => void;
  setAuth: (auth: Auth | null) => void;
  updateProfile: (patch: Partial<DeviceProfile>) => void;
  showToast: (text: string) => void;
}

const pending = new Map<string, Pending>();

const recompute = (confirmed: AppState | null): AppState | null => {
  if (!confirmed) return null;
  let s = confirmed;
  for (const p of pending.values()) s = applyOptimistic(s, p.action);
  return s;
};

let persistTimer: number | undefined;
function persistSoon(seq: number, state: AppState) {
  clearTimeout(persistTimer);
  persistTimer = window.setTimeout(() => saveCachedSnapshot({ seq, state } satisfies CachedSnapshot), 250);
}

const cached = loadCachedSnapshot<CachedSnapshot>();
const wsUrl = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;

export const useDeck = create<DeckStore>()((set, get) => ({
  confirmed: cached?.state ?? null,
  view: cached?.state ?? null,
  seq: cached?.seq ?? 0,
  stale: !!cached,
  conn: 'connecting',
  rttMs: null,
  hydrateMs: null,
  profile: loadProfile(),
  auth: loadAuth(),
  toast: null,
  flash: null,

  press(action, buttonId) {
    const id = randomId(8);
    const ok = connection.send({ type: 'ACTION', id, action });
    if (!ok) {
      get().showToast('Not connected');
      if (buttonId) set({ flash: { buttonId, ok: false, at: Date.now() } });
      return;
    }
    const timer = window.setTimeout(() => {
      if (pending.delete(id)) {
        set((s) => ({ view: recompute(s.confirmed) }));
        get().showToast('No response from PC');
      }
    }, ACK_TIMEOUT_MS);
    pending.set(id, { action, buttonId, timer });
    set((s) => ({ view: recompute(s.confirmed) }));
  },

  setAuth(auth) {
    saveAuth(auth);
    set({ auth });
    if (auth) connection.restart();
  },

  updateProfile(patch) {
    const profile = { ...get().profile, ...patch };
    saveProfile(profile);
    set({ profile });
    // Name/role changes are announced in HELLO; reconnecting is instant.
    if ('deviceName' in patch || 'role' in patch) connection.restart();
  },

  showToast(text) {
    set({ toast: { text, at: Date.now() } });
  },
}));

/** Preview frames bypass the store; broadcast/previewBus.ts installs the real handler. */
export const previewSink: { onFrame: (msg: PreviewFrameMsg) => void } = { onFrame: () => {} };

function onMessage(msg: ServerMessage) {
  const set = useDeck.setState;
  switch (msg.type) {
    case 'STATE_SNAPSHOT': {
      // Predictions sent on a previous socket will never be acked.
      for (const p of pending.values()) clearTimeout(p.timer);
      pending.clear();
      const first = useDeck.getState().hydrateMs === null;
      set({
        confirmed: msg.state,
        view: msg.state,
        seq: msg.seq,
        stale: false,
        ...(first ? { hydrateMs: Math.round(performance.now()) } : {}),
      });
      persistSoon(msg.seq, msg.state);
      return;
    }
    case 'STATE_PATCH': {
      const { confirmed } = useDeck.getState();
      if (!confirmed) return;
      const next = { ...confirmed, ...msg.patch };
      set({ confirmed: next, view: recompute(next), seq: msg.seq });
      persistSoon(msg.seq, next);
      return;
    }
    case 'ACTION_ACK': {
      const p = pending.get(msg.id);
      if (!p) return;
      clearTimeout(p.timer);
      pending.delete(msg.id);
      set((s) => ({
        view: recompute(s.confirmed),
        flash: p.buttonId ? { buttonId: p.buttonId, ok: msg.ok, at: Date.now() } : s.flash,
      }));
      if (!msg.ok && msg.error) useDeck.getState().showToast(msg.error);
      return;
    }
    case 'ERROR':
      if (msg.code !== 'unauthorized') useDeck.getState().showToast(msg.message);
      return;
    case 'NOTICE':
      useDeck.getState().showToast(msg.text);
      return;
    case 'PREVIEW_FRAME':
      previewSink.onFrame(msg);
      return;
    case 'PONG':
      return;
  }
}

export const connection = new Connection(wsUrl, {
  hello: () => {
    const { auth, profile, seq } = useDeck.getState();
    if (!auth) return null;
    return {
      type: 'HELLO',
      protocol: PROTOCOL_VERSION,
      token: auth.token,
      deviceId: profile.deviceId,
      deviceName: profile.deviceName,
      role: profile.role,
      lastSeq: seq,
    };
  },
  onMessage,
  onState: (conn) => useDeck.setState({ conn }),
  onRtt: (rttMs) => useDeck.setState({ rttMs }),
  onUnauthorized: () => {
    saveAuth(null);
    useDeck.setState({ auth: null });
    useDeck.getState().showToast('This device is not paired anymore');
  },
});

/** Which page this device shows right now. */
export function effectiveMode(profile: DeviceProfile, serverMode: Mode | undefined): Mode {
  return profile.view === 'auto' ? (serverMode ?? 'system') : profile.view;
}
