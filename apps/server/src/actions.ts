import type { Action } from '@snapdeck/shared';
import type { OSAdapter } from './adapters/os';
import type { Graphics } from './graphics/graphics';
import type { ObsBridge } from './obs/bridge';
import type { Store } from './state/store';

const clamp = (n: number) => Math.min(100, Math.max(0, Math.round(n)));

export interface ActionContext {
  store: Store;
  os: OSAdapter;
  obs?: ObsBridge;
  graphics?: Graphics;
}

function requireGraphics(ctx: ActionContext): Graphics {
  if (!ctx.graphics) throw new Error('Graphics are not available');
  return ctx.graphics;
}

function requireObs(ctx: ActionContext): ObsBridge {
  if (!ctx.obs) throw new Error('OBS integration is disabled');
  return ctx.obs;
}

/**
 * Runs one action against the adapters and writes the resulting truth to the
 * store. Store patches are emitted before this resolves, so clients always
 * receive the new state before the ACTION_ACK. OBS state arrives through OBS
 * events instead, usually within a few milliseconds.
 */
export async function runAction(action: Action, ctx: ActionContext): Promise<void> {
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

    case 'obs.scene.select':
      return requireObs(ctx).selectScene(action.scene);
    case 'obs.scene.program':
      return requireObs(ctx).programScene(action.scene);
    case 'obs.transition.cut':
      return requireObs(ctx).cut();
    case 'obs.transition.auto':
      return requireObs(ctx).auto();
    case 'obs.transition.select':
      return requireObs(ctx).selectTransition(action.name);
    case 'obs.transition.duration':
      return requireObs(ctx).setTransitionDuration(action.ms);
    case 'obs.tbar':
      return requireObs(ctx).tbar(action.position, action.release);
    case 'obs.ftb.toggle':
      return requireObs(ctx).toggleFtb();
    case 'obs.dsk.select':
      return requireObs(ctx).dskSelect(action.dsk, action.scene);
    case 'obs.dsk.toggle':
      return requireObs(ctx).dskToggle(action.dsk, action.scene);
    case 'obs.dsk.add':
      return requireObs(ctx).dskAdd(action.dsk, action.scene);
    case 'obs.dsk.tie':
      return requireObs(ctx).dskTie(action.dsk, action.tie);
    case 'gfx.lt.add':
      requireGraphics(ctx).add(action.name, action.title);
      return;
    case 'gfx.lt.update':
      return requireGraphics(ctx).update(action.id, action.name, action.title);
    case 'gfx.lt.remove':
      return requireGraphics(ctx).remove(action.id);
    case 'gfx.lt.toggle':
      return requireGraphics(ctx).toggle(action.id);
    case 'gfx.lt.hide':
      return requireGraphics(ctx).hide();
    case 'gfx.settings':
      return requireGraphics(ctx).settings(action);
    case 'gfx.logo.remove':
      return requireGraphics(ctx).removeLogo();
    case 'gfx.setupObs':
      await requireObs(ctx).setupGraphics();
      return;
    case 'obs.studioMode.toggle':
      return requireObs(ctx).toggleStudioMode();
    case 'obs.stream.toggle':
      return requireObs(ctx).toggleStream();
    case 'obs.record.toggle':
      return requireObs(ctx).toggleRecord();
    case 'obs.replay.toggle':
      return requireObs(ctx).toggleReplayBuffer();
    case 'obs.replay.save':
      return requireObs(ctx).saveReplayBuffer();
    case 'obs.input.mute.toggle':
      return requireObs(ctx).toggleInputMute(action.input);
    case 'obs.input.volume.set':
      return requireObs(ctx).setInputVolume(action.input, action.db);

    case 'noop':
      return;
  }
}
