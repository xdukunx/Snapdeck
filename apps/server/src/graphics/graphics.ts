import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { GraphicsState, LowerThird, LowerThirdStyle } from '@snapdeck/shared';
import type { Store } from '../state/store';

/** What survives a restart. What is on air does not: after a restart nothing is. */
interface SavedGraphics {
  lowerThirds: LowerThird[];
  autoHideSec: number;
  style: LowerThirdStyle;
  accent: string;
}

const STYLES: LowerThirdStyle[] = ['line', 'strap', 'card'];
/** Largest logo accepted; the app scales logos down before uploading. */
export const MAX_LOGO_BYTES = 2 * 1024 * 1024;

/** PNG, JPEG or WebP by their magic bytes; anything else is refused. */
export function imageType(buf: Buffer): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (buf.length > 8 && buf.readUInt32BE(0) === 0x89504e47) return 'image/png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

const version = (buf: Buffer) => createHash('sha256').update(buf).digest('hex').slice(0, 10);
const MAX_ITEMS = 100;

/**
 * Owns state.graphics: the saved lower thirds (data/graphics.json), which one
 * is on air, and auto-hide. The overlay page in OBS renders whatever this says.
 */
export class Graphics {
  #hideTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly store: Store,
    private readonly file: string,
  ) {}

  /** Loads saved lower thirds and settings into the store. A missing or broken file starts empty. */
  load(): void {
    let saved: Partial<SavedGraphics> = {};
    try {
      saved = JSON.parse(readFileSync(this.file, 'utf8'));
    } catch {
      // First run.
    }
    const lowerThirds = Array.isArray(saved.lowerThirds)
      ? saved.lowerThirds
          .filter((l): l is LowerThird => !!l && typeof l.id === 'string' && typeof l.name === 'string')
          .map((l) => ({ id: l.id, name: l.name, title: typeof l.title === 'string' ? l.title : '' }))
          .slice(0, MAX_ITEMS)
      : [];
    this.#set({
      lowerThirds,
      autoHideSec: Number.isInteger(saved.autoHideSec) && saved.autoHideSec! >= 0 ? Math.min(120, saved.autoHideSec!) : 0,
      style: STYLES.includes(saved.style as LowerThirdStyle) ? (saved.style as LowerThirdStyle) : 'line',
      accent: typeof saved.accent === 'string' && /^#[0-9a-f]{6}$/i.test(saved.accent) ? saved.accent : this.state.accent,
      live: null,
      logo: this.#readLogo() ? version(this.#readLogo()!) : null,
    });
  }

  /** Where the logo lives (next to graphics.json). */
  get logoFile(): string {
    return join(dirname(this.file), 'graphics-logo');
  }

  #readLogo(): Buffer | null {
    try {
      return existsSync(this.logoFile) ? readFileSync(this.logoFile) : null;
    } catch {
      return null;
    }
  }

  /** The logo bytes and type, for the overlay page. */
  logo(): { data: Buffer; type: string } | null {
    const data = this.#readLogo();
    const type = data && imageType(data);
    return data && type ? { data, type } : null;
  }

  setLogo(data: Buffer): void {
    if (data.length > MAX_LOGO_BYTES) throw new Error('Logo is too large (2 MB max)');
    if (!imageType(data)) throw new Error('Logo must be a PNG, JPEG or WebP image');
    mkdirSync(dirname(this.logoFile), { recursive: true });
    const tmp = `${this.logoFile}.tmp`;
    writeFileSync(tmp, data);
    renameSync(tmp, this.logoFile);
    this.#set({ logo: version(data) });
  }

  removeLogo(): void {
    rmSync(this.logoFile, { force: true });
    this.#set({ logo: null });
  }

  get state(): GraphicsState {
    return this.store.state.graphics;
  }

  add(name: string, title: string): LowerThird {
    if (this.state.lowerThirds.length >= MAX_ITEMS) throw new Error(`At most ${MAX_ITEMS} lower thirds`);
    const item: LowerThird = { id: randomUUID().slice(0, 8), name, title };
    this.#set({ lowerThirds: [...this.state.lowerThirds, item] }, true);
    return item;
  }

  update(id: string, name: string, title: string): void {
    this.#require(id);
    this.#set({ lowerThirds: this.state.lowerThirds.map((l) => (l.id === id ? { ...l, name, title } : l)) }, true);
  }

  remove(id: string): void {
    this.#require(id);
    if (this.state.live === id) this.hide();
    this.#set({ lowerThirds: this.state.lowerThirds.filter((l) => l.id !== id) }, true);
  }

  /** Puts this lower third on air (replacing any other), or takes it off if it is the one on air. */
  toggle(id: string): void {
    this.#require(id);
    if (this.state.live === id) return this.hide();
    this.#set({ live: id });
    this.#armAutoHide();
  }

  hide(): void {
    this.#clearTimer();
    this.#set({ live: null });
  }

  settings(p: { autoHideSec?: number; style?: LowerThirdStyle; accent?: string }): void {
    const next: Partial<GraphicsState> = {};
    if (p.autoHideSec !== undefined) next.autoHideSec = p.autoHideSec;
    if (p.style !== undefined) next.style = p.style;
    if (p.accent !== undefined) next.accent = p.accent;
    this.#set(next, true);
    if (p.autoHideSec !== undefined && this.state.live) this.#armAutoHide();
  }

  dispose(): void {
    this.#clearTimer();
  }

  #armAutoHide(): void {
    this.#clearTimer();
    const sec = this.state.autoHideSec;
    if (!sec) return;
    const id = this.state.live;
    this.#hideTimer = setTimeout(() => {
      if (this.state.live === id) this.hide();
    }, sec * 1000);
    this.#hideTimer.unref?.();
  }

  #clearTimer(): void {
    if (this.#hideTimer) clearTimeout(this.#hideTimer);
    this.#hideTimer = null;
  }

  #require(id: string): void {
    if (!this.state.lowerThirds.some((l) => l.id === id)) throw new Error('That lower third no longer exists');
  }

  #set(p: Partial<GraphicsState>, persist = false): void {
    this.store.update((s) => ({ graphics: { ...s.graphics, ...p } }));
    if (persist) this.#save();
  }

  #save(): void {
    const { lowerThirds, autoHideSec, style, accent } = this.state;
    const data: SavedGraphics = { lowerThirds, autoHideSec, style, accent };
    mkdirSync(dirname(this.file), { recursive: true });
    // Write then rename, so a crash never leaves half a file.
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(data, null, 2));
    renameSync(tmp, this.file);
  }
}
