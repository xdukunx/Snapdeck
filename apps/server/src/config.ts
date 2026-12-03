import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SERVER_VERSION = '0.1.0';

/** Repo root: apps/server/src -> ../../.. */
export const ROOT_DIR = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../..');

export type TlsMode = 'auto' | 'tailscale' | 'mkcert' | 'custom' | 'none';

export interface ServerConfig {
  rootDir: string;
  port: number;
  clientDevPort: number;
  serverName: string;
  tlsMode: TlsMode;
  tlsCert?: string;
  tlsKey?: string;
  pairCodeTtlMs: number;
  decksPath: string;
  appsPath: string;
  /** auto: Windows adapter on win32, mock elsewhere. */
  osAdapter: 'auto' | 'mock';
  dataDir: string;
  clientDist: string;
  obsEnabled: boolean;
  obsUrl: string;
  obsPassword: string;
  autoBroadcast: 'running' | 'focused' | 'off';
  /** Tier 2 preview: go2rtc / MediaMTX WHEP endpoint; empty = off. */
  whepUrl: string;
  /** Empty OBS scene used for fade to black, and the fade length. */
  ftbScene: string;
  ftbMs: number;
  /** Titles of OBS's windowed projectors, which Live preview captures. */
  multiviewWindow: string;
  previewWindow: string;
  programWindow: string;
  /** Loopback-only port of the overlay page that OBS loads as a browser source. */
  overlayPort: number;
}

const TLS_MODES: TlsMode[] = ['auto', 'tailscale', 'mkcert', 'custom', 'none'];

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${name} must be a positive integer, got "${raw}"`);
  return n;
}

export function loadConfig(rootDir = ROOT_DIR): ServerConfig {
  const envFile = join(rootDir, '.env');
  if (existsSync(envFile)) process.loadEnvFile(envFile);

  const tlsMode = (process.env.TLS_MODE ?? 'auto') as TlsMode;
  if (!TLS_MODES.includes(tlsMode)) throw new Error(`TLS_MODE must be one of ${TLS_MODES.join(', ')}`);

  return {
    rootDir,
    port: int('PORT', 7420),
    clientDevPort: int('CLIENT_DEV_PORT', 5173),
    serverName: process.env.SERVER_NAME?.trim() || 'Snapdeck',
    tlsMode,
    tlsCert: process.env.TLS_CERT,
    tlsKey: process.env.TLS_KEY,
    pairCodeTtlMs: int('PAIR_CODE_TTL_MIN', 10) * 60_000,
    decksPath: join(rootDir, 'config', 'decks.json'),
    appsPath: join(rootDir, 'config', 'apps.json'),
    osAdapter: process.env.OS_ADAPTER === 'mock' ? 'mock' : 'auto',
    dataDir: join(rootDir, 'data'),
    clientDist: join(rootDir, 'apps', 'client', 'dist'),
    obsEnabled: process.env.OBS_ENABLED !== 'false',
    obsUrl: process.env.OBS_URL || 'ws://127.0.0.1:4455',
    obsPassword: process.env.OBS_PASSWORD ?? '',
    autoBroadcast: (['running', 'focused', 'off'] as const).find((r) => r === process.env.AUTO_BROADCAST) ?? 'running',
    whepUrl: process.env.WHEP_URL?.trim() ?? '',
    ftbScene: process.env.FTB_SCENE?.trim() || 'FTB',
    ftbMs: int('FTB_MS', 1000),
    multiviewWindow: process.env.MULTIVIEW_WINDOW?.trim() || 'Projector - Multiview',
    previewWindow: process.env.PREVIEW_WINDOW?.trim() || 'Projector - Preview',
    programWindow: process.env.PROGRAM_WINDOW?.trim() || 'Projector - Program',
    overlayPort: int('OVERLAY_PORT', 7419),
  };
}
