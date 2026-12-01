import type { Action } from '@snapdeck/shared';
import type { OSAdapter } from './adapters/os';
import type { Store } from './state/store';

const clamp = (n: number) => Math.min(100, Math.max(0, Math.round(n)));

/**
 * Runs one action against the adapters and writes the resulting truth to the
 * store. Store patches are emitted before this resolves, so clients always
 * receive the new state before the ACTION_ACK.
 */
export async function runAction(action: Action, ctx: { store: Store; os: OSAdapter }): Promise<void> {
  const { store, os } = ctx;
  const sys = store.state.system;

  switch (action.type) {
    case 'system.volume.step': {
      const volume = clamp(sys.volume + action.delta);
      await os.setVolume(volume);
      if (sys.muted) await os.setMuted(false);
      store.update({ system: { ...store.state.system, volume, muted: false } });
      return;
    }
    case 'system.volume.set': {
      const volume = clamp(action.value);
      await os.setVolume(volume);
      store.update({ system: { ...store.state.system, volume } });
      return;
    }
    case 'system.mute.toggle': {
      const muted = !sys.muted;
      await os.setMuted(muted);
      store.update({ system: { ...store.state.system, muted } });
      return;
    }
    case 'system.desktop.switch':
      return os.switchDesktop(action.direction);
    case 'system.window.snap':
      return os.snapWindow(action.position);
    case 'system.window.layout':
      return os.applyLayout(action.layout);
    case 'system.app.launch':
      return os.launchApp(action.app);
    case 'system.hotkey':
      return os.sendHotkey(action.keys);
    case 'deck.mode.set':
      store.update({ mode: action.mode });
      return;
    case 'deck.autoSwitchLock.toggle':
      store.update({ autoSwitchLock: !store.state.autoSwitchLock });
      return;
    case 'noop':
      return;
  }
}
