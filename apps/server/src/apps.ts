import { readFileSync } from 'node:fs';
import { z } from 'zod';

/**
 * config/apps.json: the only programs a deck can start. Clients send an app
 * id, never a command line, so a paired phone cannot run arbitrary programs.
 */
export const AppEntrySchema = z.object({
  name: z.string().optional(),
  /** Process names to bring to the front if already running (without .exe). */
  focus: z.array(z.string().min(1)).optional(),
  /** How to start it when nothing in `focus` is running. %VARS% are expanded. */
  launch: z
    .object({
      command: z.string().min(1),
      args: z.array(z.string()).optional(),
      cwd: z.string().optional(),
    })
    .optional(),
});

export const AppsConfigSchema = z.object({
  version: z.literal(1),
  apps: z.record(z.string().regex(/^[a-z0-9][a-z0-9-_]*$/i), AppEntrySchema),
});

export type AppEntry = z.infer<typeof AppEntrySchema>;
export type AppsConfig = z.infer<typeof AppsConfigSchema>;

export function loadApps(path: string): AppsConfig {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    throw new Error(`Cannot read ${path}: ${err instanceof Error ? err.message : err}`);
  }
  const parsed = AppsConfigSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid ${path}:\n${issues}`);
  }
  return parsed.data;
}

/** Expands %VAR% using the server's environment. */
export const expandEnv = (s: string) => s.replace(/%([^%]+)%/g, (m, name: string) => process.env[name] ?? m);
