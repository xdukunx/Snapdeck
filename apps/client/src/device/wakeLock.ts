/**
 * Keeps the screen on while the deck is visible. The browser drops the lock
 * whenever the page is hidden, so it is re-requested on every return. Needs a
 * secure context (HTTPS) and iOS 16.4+; Home Screen apps work from iOS 18.4.
 */
export type WakeLockStatus = 'active' | 'released' | 'unsupported' | 'insecure' | 'error';

let sentinel: WakeLockSentinel | null = null;
let status: WakeLockStatus = 'released';
const listeners = new Set<(s: WakeLockStatus) => void>();

function set(s: WakeLockStatus) {
  status = s;
  for (const l of listeners) l(s);
}

export async function acquireWakeLock(): Promise<void> {
  if (!window.isSecureContext) return set('insecure');
  if (!('wakeLock' in navigator)) return set('unsupported');
  if (sentinel || document.visibilityState !== 'visible') return;
  try {
    sentinel = await navigator.wakeLock.request('screen');
    set('active');
    sentinel.addEventListener('release', () => {
      sentinel = null;
      set('released');
    });
  } catch {
    // Usually "not allowed" until the first user gesture; retried on the next press.
    set('error');
  }
}

export function initWakeLock(): void {
  void acquireWakeLock();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void acquireWakeLock();
  });
  // Some iOS versions only grant the lock inside a gesture.
  window.addEventListener('pointerdown', () => void acquireWakeLock(), { capture: true, passive: true });
}

export function onWakeLockChange(fn: (s: WakeLockStatus) => void): () => void {
  listeners.add(fn);
  fn(status);
  return () => listeners.delete(fn);
}
