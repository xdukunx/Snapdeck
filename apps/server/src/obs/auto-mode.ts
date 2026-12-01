import type { AppState, Mode } from '@snapdeck/shared';
import type { Store } from '../state/store';

/**
 * When decks flip to Broadcast on their own.
 *  running  OBS is open (default). Closing OBS returns to System.
 *  focused  OBS is the focused window, or a stream/recording is live.
 *           Returns to System after `releaseMs` of neither, so a quick
 *           alt-tab during a show does not flip the deck.
 *  off      never switch automatically.
 * The deck's Auto Lock key freezes the current mode under any rule.
 */
export type AutoRule = 'running' | 'focused' | 'off';

const OBS_PROCESS = /^obs(64|32)?$/i;

export function obsFocused(s: AppState): boolean {
  return !!s.system.activeWindow && OBS_PROCESS.test(s.system.activeWindow.process);
}

export function wantsBroadcast(rule: AutoRule, s: AppState): boolean {
  const live = s.obs.streaming || s.obs.recording;
  switch (rule) {
    case 'running':
      return s.obs.running || s.obs.connected || obsFocused(s);
    case 'focused':
      return obsFocused(s) || live;
    case 'off':
      return false;
  }
}

export class AutoMode {
  #releaseTimer: NodeJS.Timeout | null = null;
  #listener = () => this.evaluate();

  constructor(
    private readonly store: Store,
    private readonly rule: AutoRule,
    private readonly releaseMs = 20_000,
    private readonly log: (msg: string) => void = () => {},
  ) {}

  start(): void {
    if (this.rule === 'off') return;
    this.store.on('patch', this.#listener);
    this.evaluate();
  }

  stop(): void {
    this.store.off('patch', this.#listener);
    if (this.#releaseTimer) clearTimeout(this.#releaseTimer);
  }

  evaluate(): void {
    const s = this.store.state;
    if (this.rule === 'off' || s.autoSwitchLock) return this.#cancelRelease();
    const want: Mode = wantsBroadcast(this.rule, s) ? 'broadcast' : 'system';
    if (want === s.mode) return this.#cancelRelease();

    if (want === 'broadcast' || this.rule === 'running') {
      this.#cancelRelease();
      this.#set(want);
      return;
    }
    // focused rule, leaving broadcast: wait before switching back.
    if (!this.#releaseTimer) {
      this.#releaseTimer = setTimeout(() => {
        this.#releaseTimer = null;
        const now = this.store.state;
        if (!now.autoSwitchLock && !wantsBroadcast(this.rule, now)) this.#set('system');
      }, this.releaseMs);
      this.#releaseTimer.unref?.();
    }
  }

  #set(mode: Mode): void {
    this.log(`auto mode -> ${mode}`);
    this.store.update({ mode });
  }

  #cancelRelease(): void {
    if (this.#releaseTimer) clearTimeout(this.#releaseTimer);
    this.#releaseTimer = null;
  }
}
