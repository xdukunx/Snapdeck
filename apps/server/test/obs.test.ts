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
          scenes: [
            { sceneName: 'BRB', sceneIndex: 0 },
            { sceneName: 'Cam 2', sceneIndex: 1 },
            { sceneName: 'Cam 1', sceneIndex: 2 },
          ],
        };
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
      case 'GetSceneTransitionList':
        return {
          currentSceneTransitionName: this.transition,
          transitions: [
            { transitionName: 'Cut', transitionKind: 'cut_transition' },
            { transitionName: 'Fade', transitionKind: 'fade_transition' },
          ],
        };
      case 'SetCurrentSceneTransition':
        this.transition = String(data?.transitionName);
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
      case 'SetCurrentProgramScene':
        this.program = String(data?.sceneName);
        this.emit('CurrentProgramSceneChanged', { sceneName: this.program });
        return {};
      default:
        return {};
    }
  }
}

async function connected() {
  const store = newStore();
  const fake = new FakeObs();
  const notices: string[] = [];
  const bridge = new ObsBridge(store, { url: 'ws://x', notice: (_l, t) => notices.push(t), backoff: [5] }, fake);
  bridge.start();
  await vi.waitFor(() => expect(store.state.obs.connected).toBe(true));
  await vi.waitFor(() => expect(store.state.obs.inputs.length).toBe(2));
  return { store, fake, bridge, notices };
}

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

