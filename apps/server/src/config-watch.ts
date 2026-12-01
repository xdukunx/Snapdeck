import { watch, type FSWatcher } from 'node:fs';
import { basename, dirname } from 'node:path';

export interface WatchedFile<T> {
  path: string;
  load: (path: string) => T;
  apply: (value: T) => void;
}

/**
 * Hot-reloads JSON config files. Watches the directory (editors often save by
 * replacing the file, which breaks a file-level watch), debounces bursts of
 * events, and only applies a file that parses and validates; a broken edit
 * keeps the previous version and reports why.
 */
export class ConfigWatcher {
  #watchers: FSWatcher[] = [];
  #timers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly onResult: (r: { file: string; ok: boolean; error?: string }) => void,
    private readonly debounceMs = 150,
  ) {}

  add<T>(file: WatchedFile<T>): void {
    const name = basename(file.path);
    const w = watch(dirname(file.path), (_event, changed) => {
      if (changed && changed.toString() !== name) return;
      clearTimeout(this.#timers.get(file.path));
      this.#timers.set(
        file.path,
        setTimeout(() => this.#reload(file), this.debounceMs),
      );
    });
    w.on('error', (err) => this.onResult({ file: name, ok: false, error: `watch failed: ${err.message}` }));
    this.#watchers.push(w);
  }

  close(): void {
    for (const w of this.#watchers) w.close();
    for (const t of this.#timers.values()) clearTimeout(t);
    this.#watchers = [];
    this.#timers.clear();
  }

  #reload<T>(file: WatchedFile<T>): void {
    const name = basename(file.path);
    let value: T;
    try {
      value = file.load(file.path);
    } catch (err) {
      this.onResult({ file: name, ok: false, error: err instanceof Error ? err.message : String(err) });
      return;
    }
    file.apply(value);
    this.onResult({ file: name, ok: true });
  }
}
