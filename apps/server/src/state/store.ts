import { EventEmitter } from 'node:events';
import type { AppState, StatePatch } from '@snapdeck/shared';

export interface PatchEvent {
  seq: number;
  patch: StatePatch;
}

/**
 * Single source of truth. Every change goes through update(), which bumps
 * `seq` and emits one 'patch' event carrying only the changed top-level slices.
 */
export class Store extends EventEmitter<{ patch: [PatchEvent] }> {
  #state: AppState;
  #seq = 0;

  constructor(initial: AppState) {
    super();
    this.#state = initial;
  }

  get state(): Readonly<AppState> {
    return this.#state;
  }

  get seq(): number {
    return this.#seq;
  }

  update(patch: StatePatch | ((s: AppState) => StatePatch)): PatchEvent | null {
    const p = typeof patch === 'function' ? patch(this.#state) : patch;
    const changed: StatePatch = {};
    for (const key of Object.keys(p) as Array<keyof AppState>) {
      if (p[key] !== undefined && p[key] !== this.#state[key]) {
        (changed as Record<string, unknown>)[key] = p[key];
      }
    }
    if (Object.keys(changed).length === 0) return null;
    this.#state = { ...this.#state, ...changed };
    const event = { seq: ++this.#seq, patch: changed };
    this.emit('patch', event);
    return event;
  }
}
