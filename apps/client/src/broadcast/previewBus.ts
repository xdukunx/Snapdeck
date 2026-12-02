import { useEffect, useSyncExternalStore } from 'react';
import type { PreviewFrameMsg, PreviewSubscribeMsg } from '@snapdeck/shared/client';
import { connection, previewSink, useDeck } from '../store/deck';

/**
 * Tier 1 preview frames live outside the zustand store: they arrive several
 * times a second and only the tile showing a frame should re-render.
 * Keys: "program", "preview", and "scene:<name>".
 */
const frames = new Map<string, string>();
const listeners = new Set<() => void>();
let flushQueued = false;

function notify() {
  if (flushQueued) return;
  flushQueued = true;
  requestAnimationFrame(() => {
    flushQueued = false;
    for (const l of listeners) l();
  });
}

export function putFrame(msg: PreviewFrameMsg): void {
  if (msg.slot === 'scene') frames.set(`scene:${msg.scene}`, msg.image);
  else {
    frames.set(msg.slot, msg.image);
    // Program/Preview are also the freshest picture of that scene.
    frames.set(`scene:${msg.scene}`, msg.image);
  }
  notify();
}

previewSink.onFrame = putFrame;

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export function useFrame(key: string): string | undefined {
  return useSyncExternalStore(subscribe, () => frames.get(key));
}

/**
 * Subscribes this deck to screenshot frames while `enabled`, the socket is
 * open and the page is visible; unsubscribes otherwise so OBS is not asked
 * for screenshots nobody sees.
 */
export function usePreviewFeed(enabled: boolean, opts: Omit<PreviewSubscribeMsg, 'type'> = {}): void {
  const conn = useDeck((s) => s.conn);
  const { fps = 4, width = 640, scenes = true, main = true } = opts;

  useEffect(() => {
    if (!enabled || conn !== 'open') return;
    const sub = () => connection.send({ type: 'PREVIEW_SUBSCRIBE', fps, width, scenes, main });
    const unsub = () => connection.send({ type: 'PREVIEW_UNSUBSCRIBE' });
    const onVis = () => (document.visibilityState === 'visible' ? sub() : unsub());
    if (document.visibilityState === 'visible') sub();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      unsub();
    };
  }, [enabled, conn, fps, width, scenes, main]);
}
