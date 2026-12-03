import { EventEmitter } from 'node:events';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { applyOptimistic, dbToFader, faderToDb, type AppState } from '@snapdeck/shared';
import { runAction } from '../src/actions';
import { MockOSAdapter } from '../src/adapters/os';
import { ROOT_DIR } from '../src/config';
import { AutoMode, wantsBroadcast } from '../src/obs/auto-mode';
import { ObsBridge, type ObsClient } from '../src/obs/bridge';
import { initialState, loadDecks } from '../src/state/initial';
import { Store } from '../src/state/store';

const decks = loadDecks(join(ROOT_DIR, 'config', 'decks.json'));
const newStore = () => new Store(initialState('t', decks));

/** In-memory OBS: answers requests from a tiny scene model and emits events like obs-websocket. */
class FakeObs extends EventEmitter implements ObsClient {
  connectError: (Error & { code?: number }) | null = null;
  calls: Array<[string, Record<string, unknown> | undefined]> = [];
  studio = true;
  program = 'Cam 1';
  preview = 'Cam 2';
  transition = 'Fade';
  duration = 300;
  // UI order, top first (obs-websocket reports it reversed with sceneIndex).
  sceneNames = ['Cam 1', 'Cam 2', 'BRB'];
  keyer = { name: 'DSK 1', scene: '', scenes: [] as string[], tie: false };
  /** Scene items per scene, and inputs that exist (source names). */
  items: Record<string, Array<{ sourceName: string; sceneItemId: number }>> = {};
  inputs = new Map<string, Record<string, unknown>>();
  nextItem = 1;

  async connect() {
    if (this.connectError) throw this.connectError;
    return {};
  }
  async disconnect() {
    this.emit('ConnectionClosed', new Error('closed'));
  }
  async call(req: string, data?: Record<string, unknown>): Promise<any> {
    this.calls.push([req, data]);
    switch (req) {
      case 'GetSceneList':
        return {
          currentProgramSceneName: this.program,
          currentPreviewSceneName: this.preview,
          // obs-websocket lists bottom-up: index 0 is the last scene in the UI.
          scenes: this.sceneList(),
        };
      case 'CreateScene':
        this.sceneNames.push(String(data?.sceneName));
        this.emit('SceneListChanged', { scenes: this.sceneList() });
        return {};
      case 'GetCurrentSceneTransition':
        return { transitionName: this.transition, transitionFixed: this.transition !== 'Fade', transitionDuration: this.duration };
      case 'SetCurrentSceneTransitionDuration':
        this.duration = Number(data?.transitionDuration);
        this.emit('CurrentSceneTransitionDurationChanged', { transitionDuration: this.duration });
        return {};
      case 'GetStudioModeEnabled':
        return { studioModeEnabled: this.studio };
      case 'GetStreamStatus':
        return { outputActive: true };
      case 'GetRecordStatus':
        return { outputActive: false };
      case 'GetReplayBufferStatus':
        throw Object.assign(new Error('not configured'), { code: 604 });
      case 'GetInputList':
        return { inputs: [{ inputName: 'Mic/Aux' }, { inputName: 'Webcam' }, { inputName: 'Desktop Audio' }] };
      case 'GetInputMute':
        if (data?.inputName === 'Webcam') throw new Error('no audio');
        return { inputMuted: data?.inputName === 'Desktop Audio' };
      case 'GetInputVolume':
        if (data?.inputName === 'Webcam') throw new Error('no audio');
        return { inputVolumeDb: -6 };
      case 'CallVendorRequest': {
        if (data?.vendorName !== 'downstream-keyer') throw Object.assign(new Error('No vendor'), { code: 600 });
        const rd = (data.requestData ?? {}) as Record<string, any>;
        const k = this.keyer;
        switch (data.requestType) {
          case 'get_downstream_keyers':
            return { responseData: { downstream_keyers: [{ name: k.name, scene: k.scene, scenes: k.scenes.map((name) => ({ name })), tie: k.tie }] } };
          case 'dsk_add_scene':
            if (!k.scenes.includes(rd.scene)) k.scenes.push(rd.scene);
            return { responseData: { success: true } };
          case 'dsk_select_scene': {
            const old = k.scene;
            k.scene = rd.scene;
            this.emit('VendorEvent', { vendorName: 'downstream-keyer', eventType: 'dsk_scene_changed', eventData: { dsk_name: k.name, new_scene: rd.scene, old_scene: old } });
            return { responseData: { success: true } };
          }
          case 'dsk_set_tie':
            k.tie = !!rd.tie;
            return { responseData: { success: true } };
          default:
            return { responseData: { success: false, error: 'unknown' } };
        }
      }
      case 'GetVideoSettings':
        return { baseWidth: 1920, baseHeight: 1080 };
      case 'GetSceneItemList':
        if (!this.sceneNames.includes(String(data?.sceneName))) throw Object.assign(new Error('No scene'), { code: 600 });
        return { sceneItems: [...(this.items[String(data?.sceneName)] ?? [])] };
      case 'CreateSceneItem':
      case 'CreateInput': {
        const scene = String(data?.sceneName);
        const source = String(req === 'CreateInput' ? data?.inputName : data?.sourceName);
        if (req === 'CreateInput') this.inputs.set(source, data?.inputSettings as Record<string, unknown>);
        const item = { sourceName: source, sceneItemId: this.nextItem++ };
        (this.items[scene] ??= []).push(item);
        this.emit('SceneItemCreated', { sceneName: scene, sourceName: source, sceneItemId: item.sceneItemId });
        return { sceneItemId: item.sceneItemId };
      }
      case 'GetInputSettings':
        if (!this.inputs.has(String(data?.inputName))) throw Object.assign(new Error('No input'), { code: 600 });
        return { inputSettings: this.inputs.get(String(data?.inputName)) };
      case 'SetInputSettings':
        this.inputs.set(String(data?.inputName), data?.inputSettings as Record<string, unknown>);
        return {};
      case 'GetSceneTransitionList':
        return {
          currentSceneTransitionName: this.transition,
          transitions: [
            { transitionName: 'Cut', transitionKind: 'cut_transition', transitionFixed: true },
            { transitionName: 'Fade', transitionKind: 'fade_transition', transitionFixed: false },
            { transitionName: 'Stinger', transitionKind: 'obs_stinger_transition', transitionFixed: true },
          ],
        };
      case 'SetCurrentSceneTransition':
        this.transition = String(data?.transitionName);
        this.emit('CurrentSceneTransitionChanged', { transitionName: this.transition });
        return {};
      case 'TriggerStudioModeTransition': {
        const p = this.program;
        this.program = this.preview;
        this.preview = p;
        this.emit('CurrentProgramSceneChanged', { sceneName: this.program });
        this.emit('CurrentPreviewSceneChanged', { sceneName: this.preview });
        return {};
      }
      case 'SetCurrentPreviewScene':
        this.preview = String(data?.sceneName);
        this.emit('CurrentPreviewSceneChanged', { sceneName: this.preview });
        return {};
      case 'SetCurrentProgramScene': {
        // Like OBS in Studio Mode: the old Program moves to Preview.
        const old = this.program;
        this.program = String(data?.sceneName);
        this.emit('CurrentProgramSceneChanged', { sceneName: this.program });
        if (this.studio) {
          this.preview = old;
          this.emit('CurrentPreviewSceneChanged', { sceneName: this.preview });
        }
        return {};
      }
      default:
        return {};
    }
  }

  sceneList() {
    return this.sceneNames.map((sceneName, i) => ({ sceneName, sceneIndex: this.sceneNames.length - 1 - i })).reverse();
  }
}

async function connected() {
  const store = newStore();
  const fake = new FakeObs();
  const notices: string[] = [];
  const bridge = new ObsBridge(
    store,
    { url: 'ws://x', notice: (_l, t) => notices.push(t), backoff: [5], settleMs: 0, ftbMs: 40 },
    fake,
  );
  bridge.start();
  await vi.waitFor(() => expect(store.state.obs.connected).toBe(true));
  await vi.waitFor(() => expect(store.state.obs.inputs.length).toBe(2));
  await vi.waitFor(() => expect(store.state.obs.transitions.length).toBe(3));
  return { store, fake, bridge, notices };
}

describe('ObsBridge graphics (Downstream Keyer)', () => {
  it('reads the keyers', async () => {
    const { store, bridge } = await connected();
    await vi.waitFor(() => expect(store.state.obs.dsk).toHaveLength(1));
    expect(store.state.obs.dsk[0]).toEqual({ name: 'DSK 1', scene: '', scenes: [], tie: false });
    await bridge.stop();
  });

  it('toggle adds the scene to the keyer, keys it, and clears it on the second press', async () => {
    const { store, fake, bridge } = await connected();
    await vi.waitFor(() => expect(store.state.obs.dsk).toHaveLength(1));
    await bridge.dskToggle('DSK 1', 'BRB');
    expect(fake.keyer.scenes).toEqual(['BRB']);
    expect(store.state.obs.dsk[0]!.scene).toBe('BRB'); // from the dsk_scene_changed event
    expect(store.state.obs.dsk[0]!.scenes).toEqual(['BRB']);
    await bridge.dskToggle('DSK 1', 'BRB');
    expect(store.state.obs.dsk[0]!.scene).toBe('');
    await bridge.dskTie('DSK 1', true);
    expect(store.state.obs.dsk[0]!.tie).toBe(true);
    await expect(bridge.dskToggle('DSK 9', 'BRB')).rejects.toThrow(/No downstream keyer named/);
    await bridge.stop();
  });

  it('explains what is missing when the plugin is not installed', async () => {
    const store = newStore();
    class NoPlugins extends FakeObs {
      override async call(req: string, data?: Record<string, unknown>): Promise<any> {
        if (req === 'CallVendorRequest') throw Object.assign(new Error('No vendor was found'), { code: 600 });
        return super.call(req, data);
      }
    }
    const bridge = new ObsBridge(store, { url: 'ws://x', backoff: [5], settleMs: 0 }, new NoPlugins());
    bridge.start();
    await vi.waitFor(() => expect(store.state.obs.connected).toBe(true));
    await new Promise((r) => setTimeout(r, 20));
    expect(store.state.obs.dsk).toEqual([]);
    await expect(bridge.dskToggle('DSK 1', 'BRB')).rejects.toThrow(/plugin not found/);
    await bridge.stop();
  });
});

describe('ObsBridge graphics (Snapdeck overlay setup)', () => {
  const URL = 'http://127.0.0.1:7419/overlay';
  async function withOverlay() {
    const store = newStore();
    const fake = new FakeObs();
    const bridge = new ObsBridge(store, { url: 'ws://x', backoff: [5], settleMs: 0, overlayUrl: URL }, fake);
    bridge.start();
    await vi.waitFor(() => expect(store.state.graphics.obs).toBe('missing'));
    return { store, fake, bridge };
  }

  it('creates the scene and browser source, and puts it on top of every scene', async () => {
    const { store, fake, bridge } = await withOverlay();
    fake.items['Cam 1'] = [{ sourceName: 'Webcam', sceneItemId: 90 }];
    const { added } = await bridge.setupGraphics();
    expect(added).toEqual(['Cam 1', 'Cam 2', 'BRB']);
    expect(fake.sceneNames).toContain('Snapdeck Graphics');
    expect(fake.inputs.get('Snapdeck Overlay')).toMatchObject({ url: URL, width: 1920, height: 1080, shutdown: false });
    expect(fake.items['Snapdeck Graphics']!.map((i) => i.sourceName)).toEqual(['Snapdeck Overlay']);
    expect(fake.items['Cam 1']!.map((i) => i.sourceName)).toEqual(['Webcam', 'Snapdeck Graphics']);
    // Moved to the top (index = last) and locked.
    const cam1 = fake.items['Cam 1']![1]!.sceneItemId;
    expect(fake.calls).toContainEqual(['SetSceneItemIndex', { sceneName: 'Cam 1', sceneItemId: cam1, sceneItemIndex: 1 }]);
    expect(fake.calls).toContainEqual(['SetSceneItemLocked', { sceneName: 'Cam 1', sceneItemId: cam1, sceneItemLocked: true }]);
    await vi.waitFor(() => expect(store.state.graphics.obs).toBe('ready'));
    await bridge.stop();
  });

  it('running it again adds nothing twice and repairs the URL', async () => {
    const { fake, bridge } = await withOverlay();
    await bridge.setupGraphics();
    fake.inputs.set('Snapdeck Overlay', { url: 'http://old' });
    const { added } = await bridge.setupGraphics();
    expect(added).toEqual([]);
    expect(fake.inputs.get('Snapdeck Overlay')).toMatchObject({ url: URL });
    expect(fake.items['Cam 2']!.filter((i) => i.sourceName === 'Snapdeck Graphics')).toHaveLength(1);
    await bridge.stop();
  });

  it('reports scenes that lack the overlay, and adds it to scenes made later', async () => {
    const { store, fake, bridge } = await withOverlay();
    await bridge.setupGraphics();
    fake.items['BRB'] = [];
    fake.emit('SceneItemRemoved', { sceneName: 'BRB' });
    await vi.waitFor(() => expect(store.state.graphics).toMatchObject({ obs: 'partial', missingIn: ['BRB'] }));

    await bridge.setupGraphics();
    await vi.waitFor(() => expect(store.state.graphics.obs).toBe('ready'));
    fake.sceneNames.push('Cam 3');
    fake.emit('SceneCreated', { sceneName: 'Cam 3', isGroup: false });
    fake.emit('SceneListChanged', { scenes: fake.sceneList() });
    await vi.waitFor(() => expect(fake.items['Cam 3']?.map((i) => i.sourceName)).toEqual(['Snapdeck Graphics']));
    await vi.waitFor(() => expect(store.state.graphics.obs).toBe('ready'));
    await bridge.stop();
    expect(store.state.graphics.obs).toBe('no-obs');
  });
});

describe('ObsBridge transitions (hardware-style controls)', () => {
  it('mirrors the transition list, current transition and duration', async () => {
    const { store, bridge } = await connected();
    expect(store.state.obs.transitions.map((t) => `${t.name}:${t.fixed}`)).toEqual(['Cut:true', 'Fade:false', 'Stinger:true']);
    expect(store.state.obs.transition).toBe('Fade');
    expect(store.state.obs.transitionDuration).toBe(300);
    await bridge.stop();
  });

  it('picks a transition and sets the rate, refusing rate on fixed ones', async () => {
    const { store, fake, bridge } = await connected();
    await bridge.setTransitionDuration(1000);
    expect(store.state.obs.transitionDuration).toBe(1000);
    await bridge.selectTransition('Stinger');
    expect(store.state.obs.transition).toBe('Stinger');
    await expect(bridge.setTransitionDuration(500)).rejects.toThrow(/fixed length/);
    await expect(bridge.selectTransition('Nope')).rejects.toThrow(/No transition/);
    expect(fake.duration).toBe(1000);
    await bridge.stop();
  });

  it('T-bar: drag sends release=false, let-go past 90% takes with a hard cut', async () => {
    const { store, fake, bridge } = await connected();
    await bridge.tbar(0.5, false);
    expect(fake.calls.at(-1)).toEqual(['SetTBarPosition', { position: 0.5, release: false }]);
    await bridge.tbar(0.95, true);
    expect(store.state.obs.programScene).toBe('Cam 2');
    expect(fake.transition).toBe('Fade'); // selection restored after the cut
    const tail = fake.calls.slice(-5).map(([r]) => r);
    expect(tail).toEqual(['SetTBarPosition', 'GetSceneTransitionList', 'SetCurrentSceneTransition', 'TriggerStudioModeTransition', 'SetCurrentSceneTransition']);
    await bridge.stop();
  });

  it('T-bar: let-go below 90% cancels', async () => {
    const { store, bridge } = await connected();
    await bridge.tbar(0.6, true);
    expect(store.state.obs.programScene).toBe('Cam 1');
    await bridge.stop();
  });

  it('T-bar refuses fixed transitions', async () => {
    const { bridge } = await connected();
    await bridge.selectTransition('Stinger');
    await expect(bridge.tbar(0.5, false)).rejects.toThrow(/T-bar cannot drive Stinger/);
    await bridge.stop();
  });

  it('FTB creates the black scene once, fades to it, and comes back restoring Preview', async () => {
    const { store, fake, bridge, notices } = await connected();
    await bridge.toggleFtb();
    expect(store.state.obs.programScene).toBe('FTB');
    expect(fake.sceneNames).toContain('FTB');
    expect(notices.some((n) => /Created an empty scene "FTB"/.test(n))).toBe(true);
    expect(fake.transition).toBe('Fade');
    expect(fake.duration).toBe(300); // FTB length was temporary
    await bridge.toggleFtb();
    expect(store.state.obs.programScene).toBe('Cam 1');
    expect(store.state.obs.previewScene).toBe('Cam 2');
    const creates = fake.calls.filter(([r]) => r === 'CreateScene');
    await bridge.toggleFtb();
    await bridge.toggleFtb();
    expect(fake.calls.filter(([r]) => r === 'CreateScene')).toHaveLength(creates.length); // only once
    await bridge.stop();
  });

  it('Program bus takes a scene with a hard cut and restores the transition', async () => {
    const { store, fake, bridge } = await connected();
    await bridge.programScene('BRB');
    expect(store.state.obs.programScene).toBe('BRB');
    expect(fake.calls.filter(([r]) => r === 'SetCurrentSceneTransition').map(([, d]) => d?.transitionName)).toEqual(['Cut', 'Fade']);
    await bridge.stop();
  });
});

describe('ObsBridge', () => {
  it('pulls the full state on connect, in OBS UI order', async () => {
    const { store, bridge, notices } = await connected();
    const o = store.state.obs;
    expect(o.scenes.map((s) => s.name)).toEqual(['Cam 1', 'Cam 2', 'BRB']);
    expect(o.programScene).toBe('Cam 1');
    expect(o.previewScene).toBe('Cam 2');
    expect(o.studioMode).toBe(true);
    expect(o.streaming).toBe(true);
    expect(o.replayBuffer).toBe(false); // request failed -> treated as off
    expect(o.inputs).toEqual([
      { name: 'Mic/Aux', muted: false, volumeDb: -6 },
      { name: 'Desktop Audio', muted: true, volumeDb: -6 },
    ]); // Webcam has no audio
    expect(notices).toContain('OBS connected');
    await bridge.stop();
  });

  it('selects Preview in Studio Mode and Program without it', async () => {
    const { store, fake, bridge } = await connected();
    await bridge.selectScene('BRB');
    expect(store.state.obs.previewScene).toBe('BRB');
    fake.emit('StudioModeStateChanged', { studioModeEnabled: false });
    expect(store.state.obs.previewScene).toBeNull();
    await bridge.selectScene('Cam 2');
    expect(fake.calls.at(-1)).toEqual(['SetCurrentProgramScene', { sceneName: 'Cam 2' }]);
    await bridge.stop();
  });

  it('CUT forces the cut transition and restores the selected one', async () => {
    const { store, fake, bridge } = await connected();
    await bridge.cut();
    expect(store.state.obs.programScene).toBe('Cam 2');
    expect(store.state.obs.previewScene).toBe('Cam 1');
    const order = fake.calls.filter(([r]) => r === 'SetCurrentSceneTransition' || r === 'TriggerStudioModeTransition');
    expect(order).toEqual([
      ['SetCurrentSceneTransition', { transitionName: 'Cut' }],
      ['TriggerStudioModeTransition', undefined],
      ['SetCurrentSceneTransition', { transitionName: 'Fade' }],
    ]);
    expect(fake.transition).toBe('Fade');
    await bridge.stop();
  });

  it('refuses CUT/AUTO without Studio Mode with a clear message', async () => {
    const { fake, bridge } = await connected();
    fake.emit('StudioModeStateChanged', { studioModeEnabled: false });
    await expect(bridge.auto()).rejects.toThrow(/Studio Mode/);
    await bridge.stop();
  });

  it('mirrors mute, volume and output events', async () => {
    const { store, fake, bridge } = await connected();
    fake.emit('InputMuteStateChanged', { inputName: 'Mic/Aux', inputMuted: true });
    fake.emit('InputVolumeChanged', { inputName: 'Mic/Aux', inputVolumeDb: -12.5 });
    fake.emit('RecordStateChanged', { outputActive: true });
    expect(store.state.obs.inputs[0]).toEqual({ name: 'Mic/Aux', muted: true, volumeDb: -12.5 });
    expect(store.state.obs.recording).toBe(true);
    await bridge.stop();
  });

  it('clears state and reconnects after OBS closes', async () => {
    const { store, fake, bridge, notices } = await connected();
    fake.emit('ConnectionClosed', new Error('gone'));
    expect(store.state.obs.connected).toBe(false);
    expect(store.state.obs.scenes).toEqual([]);
    expect(notices).toContain('OBS disconnected');
    await vi.waitFor(() => expect(store.state.obs.connected).toBe(true));
    await bridge.stop();
  });

  it('reports a wrong password once and keeps retrying', async () => {
    const store = newStore();
    const fake = new FakeObs();
    fake.connectError = Object.assign(new Error('auth'), { code: 4009 });
    const notices: string[] = [];
    const bridge = new ObsBridge(store, { url: 'ws://x', notice: (_l, t) => notices.push(t), backoff: [5] }, fake);
    bridge.start();
    await new Promise((r) => setTimeout(r, 60));
    expect(store.state.obs.error).toMatch(/password/);
    expect(notices.filter((n) => /password/.test(n))).toHaveLength(1);
    fake.connectError = null;
    await vi.waitFor(() => expect(store.state.obs.connected).toBe(true));
    expect(store.state.obs.error).toBeNull();
    await bridge.stop();
  });

  it('routes OBS actions and rejects them when OBS is missing', async () => {
    const { store, fake, bridge } = await connected();
    const os = new MockOSAdapter();
    await runAction({ type: 'obs.input.mute.toggle', input: 'Mic/Aux' }, { store, os, obs: bridge });
    await runAction({ type: 'obs.input.volume.set', input: 'Mic/Aux', db: -3 }, { store, os, obs: bridge });
    expect(fake.calls.slice(-2)).toEqual([
      ['ToggleInputMute', { inputName: 'Mic/Aux' }],
      ['SetInputVolume', { inputName: 'Mic/Aux', inputVolumeDb: -3 }],
    ]);
    await expect(runAction({ type: 'obs.stream.toggle' }, { store, os })).rejects.toThrow(/disabled/);
    await bridge.stop();
  });
});

describe('Auto Broadcast Mode', () => {
  const withState = (p: { running?: boolean; connected?: boolean; focused?: boolean; streaming?: boolean }) => {
    const s = initialState('t', decks) as AppState;
    s.obs = { ...s.obs, running: !!p.running, connected: !!p.connected, streaming: !!p.streaming };
    s.system = { ...s.system, activeWindow: p.focused ? { process: 'obs64', title: 'OBS' } : { process: 'Code', title: 'x' } };
    return s;
  };

  it('running: follows whether OBS is open', () => {
    expect(wantsBroadcast('running', withState({ running: true }))).toBe(true);
    expect(wantsBroadcast('running', withState({ connected: true }))).toBe(true);
    expect(wantsBroadcast('running', withState({}))).toBe(false);
  });

  it('focused: OBS focused or live', () => {
    expect(wantsBroadcast('focused', withState({ running: true }))).toBe(false);
    expect(wantsBroadcast('focused', withState({ focused: true }))).toBe(true);
    expect(wantsBroadcast('focused', withState({ streaming: true }))).toBe(true);
  });

  it('switches the store mode and respects Auto Lock', () => {
    const store = newStore();
    const auto = new AutoMode(store, 'running');
    auto.start();
    store.update((s) => ({ obs: { ...s.obs, running: true } }));
    expect(store.state.mode).toBe('broadcast');
    store.update({ autoSwitchLock: true });
    store.update((s) => ({ obs: { ...s.obs, running: false } }));
    expect(store.state.mode).toBe('broadcast'); // locked
    store.update({ autoSwitchLock: false });
    expect(store.state.mode).toBe('system');
    auto.stop();
  });

  it('focused: waits before leaving Broadcast', async () => {
    const store = newStore();
    const auto = new AutoMode(store, 'focused', 40);
    auto.start();
    store.update((s) => ({ system: { ...s.system, activeWindow: { process: 'obs64', title: 'OBS' } } }));
    expect(store.state.mode).toBe('broadcast');
    store.update((s) => ({ system: { ...s.system, activeWindow: { process: 'Code', title: 'x' } } }));
    expect(store.state.mode).toBe('broadcast'); // grace period
    await new Promise((r) => setTimeout(r, 80));
    expect(store.state.mode).toBe('system');
    auto.stop();
  });
});

describe('OBS optimistic + fader curve', () => {
  it('predicts scene selection by Studio Mode', () => {
    const s = initialState('t', decks) as AppState;
    s.obs = { ...s.obs, connected: true, studioMode: true, programScene: 'A', previewScene: 'B' };
    expect(applyOptimistic(s, { type: 'obs.scene.select', scene: 'C' }).obs.previewScene).toBe('C');
    s.obs.studioMode = false;
    expect(applyOptimistic(s, { type: 'obs.scene.select', scene: 'C' }).obs.programScene).toBe('C');
  });

  it('round-trips fader position and dB', () => {
    for (const p of [0.1, 0.5, 0.8, 1]) expect(dbToFader(faderToDb(p))).toBeCloseTo(p, 6);
    expect(faderToDb(1)).toBeCloseTo(0, 6);
    expect(faderToDb(0)).toBe(-100);
    expect(dbToFader(-100)).toBe(0);
  });
});

