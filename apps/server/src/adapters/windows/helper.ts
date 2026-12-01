import { spawn, execFile, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** Calls one helper command; resolves with its payload, rejects with its error. */
export type HelperCall = (cmd: string, ...args: string[]) => Promise<string>;

export function cscPath(): string | null {
  const win = process.env.WINDIR ?? 'C:\\Windows';
  for (const fw of ['Framework64', 'Framework']) {
    const p = join(win, 'Microsoft.NET', fw, 'v4.0.30319', 'csc.exe');
    if (existsSync(p)) return p;
  }
  return null;
}

/**
 * Compiles native/SnapdeckHelper.cs into data/bin once per source version.
 * The file name carries the source hash, so a running older helper (another
 * server instance) never blocks the build.
 */
export async function ensureHelperBuilt(rootDir: string): Promise<string> {
  const src = join(rootDir, 'apps', 'server', 'native', 'SnapdeckHelper.cs');
  const hash = createHash('sha256').update(readFileSync(src)).digest('hex').slice(0, 12);
  const binDir = join(rootDir, 'data', 'bin');
  const exe = join(binDir, `snapdeck-helper-${hash}.exe`);
  if (existsSync(exe)) return exe;

  const csc = cscPath();
  if (!csc) throw new Error('csc.exe (.NET Framework 4) not found; cannot build the Windows helper');
  mkdirSync(binDir, { recursive: true });
  try {
    await run(csc, ['/nologo', '/target:exe', '/platform:anycpu', '/optimize+', `/out:${exe}`, src], {
      windowsHide: true,
      timeout: 60_000,
    });
  } catch (err) {
    const out = (err as { stdout?: string }).stdout ?? '';
    throw new Error(`Building the Windows helper failed:\n${out || (err as Error).message}`);
  }
  // Remove builds of older sources (ignore ones still in use).
  for (const f of readdirSync(binDir)) {
    if (/^snapdeck-helper-[0-9a-f]+\.exe$/.test(f) && !exe.endsWith(f)) {
      try {
        rmSync(join(binDir, f));
      } catch {
        // locked by a running process
      }
    }
  }
  return exe;
}

interface Pending {
  resolve: (v: string) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
}

const TIMEOUT_MS = 2500;
const RESTART_DELAYS = [250, 1000, 3000, 10_000];

/**
 * Supervises the helper process: line-based request/response with ids,
 * per-call timeouts, and automatic restart if it ever exits.
 */
export class HelperProcess {
  #child: ChildProcessWithoutNullStreams | null = null;
  #pending = new Map<number, Pending>();
  #nextId = 1;
  #restarts = 0;
  #disposed = false;
  #restartTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly exe: string,
    private readonly log: (msg: string) => void = () => {},
  ) {}

  start(): void {
    if (this.#disposed) return;
    const child = spawn(this.exe, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    this.#child = child;
    child.stdout.setEncoding('utf8');
    child.stdin.setDefaultEncoding('utf8');

    createInterface({ input: child.stdout }).on('line', (line) => {
      const [id, status, ...rest] = line.split('\t');
      const p = this.#pending.get(Number(id));
      if (!p) return;
      this.#pending.delete(Number(id));
      clearTimeout(p.timer);
      if (status === 'ok') p.resolve(rest.join('\t'));
      else p.reject(new Error(rest.join('\t') || 'helper error'));
      this.#restarts = 0;
    });

    child.stderr.on('data', (d) => this.log(`[helper] ${String(d).trim()}`));
    child.on('error', (err) => this.log(`[helper] ${err.message}`));
    child.on('exit', (code) => {
      if (this.#child !== child) return;
      this.#child = null;
      for (const [, p] of this.#pending) {
        clearTimeout(p.timer);
        p.reject(new Error('helper exited'));
      }
      this.#pending.clear();
      if (this.#disposed) return;
      const delay = RESTART_DELAYS[Math.min(this.#restarts++, RESTART_DELAYS.length - 1)]!;
      this.log(`[helper] exited (code ${code}); restarting in ${delay} ms`);
      this.#restartTimer = setTimeout(() => this.start(), delay);
      this.#restartTimer.unref();
    });
  }

  call: HelperCall = (cmd, ...args) =>
    new Promise((resolve, reject) => {
      const child = this.#child;
      if (!child) return reject(new Error('Windows helper is not running'));
      if ([cmd, ...args].some((s) => /[\t\r\n]/.test(s))) return reject(new Error('invalid helper argument'));
      const id = this.#nextId++;
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new Error(`helper timed out on ${cmd}`));
      }, TIMEOUT_MS);
      this.#pending.set(id, { resolve, reject, timer });
      child.stdin.write(`${[id, cmd, ...args].join('\t')}\n`);
    });

  dispose(): void {
    this.#disposed = true;
    if (this.#restartTimer) clearTimeout(this.#restartTimer);
    this.#child?.stdin.end();
    this.#child?.kill();
    this.#child = null;
  }
}
