import { readFileSync } from 'node:fs';
import { DeckConfigSchema, emptyGraphicsState, emptyObsState, type AppState, type DeckConfig } from '@snapdeck/shared';
import { SERVER_VERSION } from '../config';

export function loadDecks(path: string): DeckConfig {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    throw new Error(`Cannot read ${path}: ${err instanceof Error ? err.message : err}`);
  }
  const parsed = DeckConfigSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid ${path}:\n${issues}`);
  }
  return parsed.data;
}

export function initialState(
  serverName: string,
  decks: DeckConfig,
  features: AppState['server']['features'] = { screenshots: false, whep: false, liveLayout: 'hd' },
): AppState {
  return {
    mode: 'system',
    autoSwitchLock: false,
    system: { volume: 50, muted: false, activeWindow: null, adapter: 'mock' },
    obs: emptyObsState(),
    graphics: emptyGraphicsState(),
    decks,
    devices: [],
    server: { name: serverName, version: SERVER_VERSION, startedAt: Date.now(), features },
  };
}
