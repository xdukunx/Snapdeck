import type { DeviceRole } from '@snapdeck/shared/client';

export type ViewPref = 'auto' | 'system' | 'broadcast';

export interface DeviceProfile {
  deviceId: string;
  deviceName: string;
  role: DeviceRole;
  /** 'auto' follows the server mode; otherwise this device stays put. */
  view: ViewPref;
}

export interface Auth {
  token: string;
  serverName: string;
}

const KEYS = {
  profile: 'snapdeck.profile',
  auth: 'snapdeck.auth',
  snapshot: 'snapdeck.snapshot',
} as const;

export { KEYS as STORAGE_KEYS };

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: the app still works, it just forgets on reload.
  }
}

/** Works without a secure context (crypto.randomUUID needs HTTPS). */
export function randomId(bytes = 12): string {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

function detect(): Pick<DeviceProfile, 'deviceName' | 'role'> {
  const ua = navigator.userAgent;
  // iPadOS reports itself as a Mac; touch support gives it away.
  const isIPad = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const isIPhone = /iPhone/.test(ua);
  const minSide = Math.min(screen.width, screen.height);
  const role: DeviceRole = isIPad || (!isIPhone && minSide >= 600) ? 'tablet' : 'phone';
  const deviceName = isIPad ? 'iPad' : isIPhone ? 'iPhone' : role === 'tablet' ? 'Tablet' : 'Phone';
  return { deviceName, role };
}

export function loadProfile(): DeviceProfile {
  const saved = read<DeviceProfile>(KEYS.profile);
  if (saved?.deviceId) return saved;
  const d = detect();
  const profile: DeviceProfile = {
    deviceId: randomId(),
    ...d,
    // iPad opens on the broadcast console, iPhone follows the server mode.
    view: d.role === 'tablet' ? 'broadcast' : 'auto',
  };
  write(KEYS.profile, profile);
  return profile;
}

export const saveProfile = (p: DeviceProfile) => write(KEYS.profile, p);
export const loadAuth = () => read<Auth>(KEYS.auth);
export const saveAuth = (a: Auth | null) => write(KEYS.auth, a);
export const loadCachedSnapshot = <T>() => read<T>(KEYS.snapshot);
export const saveCachedSnapshot = (s: unknown) => write(KEYS.snapshot, s);
