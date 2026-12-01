import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { DeviceRole, PairRequest } from '@snapdeck/shared';

export interface PairedDevice {
  deviceId: string;
  deviceName: string;
  role: DeviceRole;
  /** sha256 of the bearer token; the token itself is never stored. */
  tokenHash: string;
  pairedAt: number;
  lastSeen: number;
}

export interface PairingCode {
  code: string;
  expiresAt: number;
}

export type PairResult =
  | { ok: true; token: string; device: PairedDevice }
  | { ok: false; error: 'invalid_code' | 'too_many_attempts'; retryAfterSec?: number };

interface Options {
  file: string;
  codeTtlMs: number;
  /** Failed attempts per IP before a lockout. */
  maxFailures?: number;
  lockoutMs?: number;
  now?: () => number;
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/**
 * Six-digit pairing codes plus long-lived device tokens.
 *
 * A code stays valid for its whole TTL and may be used more than once, so the
 * same code works in Safari and again inside the installed Home Screen app
 * (iOS keeps their storage separate). It then rotates.
 */
export class Pairing extends EventEmitter<{ rotate: [PairingCode] }> {
  #devices = new Map<string, PairedDevice>();
  #code: PairingCode;
  #failures = new Map<string, { count: number; until: number }>();
  #timer: NodeJS.Timeout | null = null;
  readonly #opts: Required<Options>;

  constructor(opts: Options) {
    super();
    this.#opts = { maxFailures: 5, lockoutMs: 60_000, now: Date.now, ...opts };
    this.#load();
    this.#code = this.#newCode();
  }

  /** Rotates the code on a timer; call once at startup. */
  start(): void {
    this.#schedule();
  }

  stop(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
  }

  get code(): PairingCode {
    if (this.#opts.now() >= this.#code.expiresAt) this.rotate();
    return this.#code;
  }

  rotate(): PairingCode {
    this.#code = this.#newCode();
    this.emit('rotate', this.#code);
    this.#schedule();
    return this.#code;
  }

  pair(req: PairRequest, ip: string): PairResult {
    const now = this.#opts.now();
    const f = this.#failures.get(ip);
    if (f && f.count >= this.#opts.maxFailures && now < f.until) {
      return { ok: false, error: 'too_many_attempts', retryAfterSec: Math.ceil((f.until - now) / 1000) };
    }

    const current = this.code;
    const a = Buffer.from(req.code);
    const b = Buffer.from(current.code);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      const next = f && now < f.until ? f.count + 1 : 1;
      this.#failures.set(ip, { count: next, until: now + this.#opts.lockoutMs });
      return { ok: false, error: 'invalid_code' };
    }
    this.#failures.delete(ip);

    const token = randomBytes(32).toString('base64url');
    const device: PairedDevice = {
      deviceId: req.deviceId,
      deviceName: req.deviceName,
      role: req.role,
      tokenHash: sha256(token),
      pairedAt: now,
      lastSeen: now,
    };
    this.#devices.set(device.deviceId, device);
    this.#save();
    return { ok: true, token, device };
  }

  /** Returns the device when the token belongs to it. */
  verify(deviceId: string, token: string): PairedDevice | null {
    const device = this.#devices.get(deviceId);
    if (!device) return null;
    const a = Buffer.from(sha256(token), 'hex');
    const b = Buffer.from(device.tokenHash, 'hex');
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    return device;
  }

  /** Records name/role changes and last-seen time. */
  touch(deviceId: string, patch: Partial<Pick<PairedDevice, 'deviceName' | 'role'>> = {}): void {
    const device = this.#devices.get(deviceId);
    if (!device) return;
    Object.assign(device, patch, { lastSeen: this.#opts.now() });
    this.#save();
  }

  revoke(deviceId: string): boolean {
    const removed = this.#devices.delete(deviceId);
    if (removed) this.#save();
    return removed;
  }

  list(): PairedDevice[] {
    return [...this.#devices.values()];
  }

  #newCode(): PairingCode {
    let code: string;
    do code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    while (code === this.#code?.code);
    return { code, expiresAt: this.#opts.now() + this.#opts.codeTtlMs };
  }

  #schedule(): void {
    if (this.#timer) clearTimeout(this.#timer);
    const ms = Math.max(1000, this.#code.expiresAt - this.#opts.now());
    this.#timer = setTimeout(() => this.rotate(), ms);
    this.#timer.unref();
  }

  #load(): void {
    if (!existsSync(this.#opts.file)) return;
    try {
      const data = JSON.parse(readFileSync(this.#opts.file, 'utf8')) as { devices?: PairedDevice[] };
      for (const d of data.devices ?? []) this.#devices.set(d.deviceId, d);
    } catch {
      // A corrupt file only means devices pair again.
    }
  }

  #save(): void {
    mkdirSync(dirname(this.#opts.file), { recursive: true });
    const tmp = `${this.#opts.file}.tmp`;
    writeFileSync(tmp, JSON.stringify({ devices: this.list() }, null, 2));
    renameSync(tmp, this.#opts.file);
  }
}
