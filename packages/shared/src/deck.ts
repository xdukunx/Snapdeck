import { z } from 'zod';
import { ActionSchema } from './actions';

/** Live values a key can show as a small readout badge. */
export const ReadoutSchema = z.enum(['volume', 'mode']);

/** States that light a key's LED/backlight in its accent color. */
export const LedSchema = z.enum([
  'muted',
  'autoSwitchLock',
  'broadcast',
  'obsConnected',
  'streaming',
  'recording',
  'replayBuffer',
  'studioMode',
]);

export const DeckButtonSchema = z.object({
  id: z.string().min(1),
  label: z.string(),
  /**
   * Icon name. Lucide names in kebab-case ("volume-2", "panel-left"), custom
   * broadcast glyphs with an "sd:" prefix ("sd:cut", "sd:record"), or any
   * short text/emoji as a fallback. The client's registry lists what is bundled.
   */
  icon: z.string().optional(),
  /** Accent color for the key's backlight and LED glow (any CSS color). */
  accent: z.string().optional(),
  /** @deprecated use `accent`. */
  color: z.string().optional(),
  /** Grid span, defaults to 1x1. */
  span: z
    .object({ cols: z.number().int().min(1).max(12), rows: z.number().int().min(1).max(4) })
    .partial()
    .optional(),
  /** A built-in widget instead of a plain key. 'volume-slider' is the old name of 'touch-strip'. */
  widget: z.enum(['touch-strip', 'volume-slider', 'mode-toggle', 'auto-lock']).optional(),
  readout: ReadoutSchema.optional(),
  led: LedSchema.optional(),
  /** Touch strip options. */
  strip: z
    .object({
      orientation: z.enum(['horizontal', 'vertical']),
      /** Size of the quick step buttons; 0 hides them. */
      step: z.number().int().min(0).max(25),
    })
    .partial()
    .optional(),
  action: ActionSchema.optional(),
});

export const DeckPageSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  columns: z.object({
    phone: z.number().int().min(2).max(8),
    tablet: z.number().int().min(2).max(12),
  }),
  buttons: z.array(DeckButtonSchema),
});

/**
 * How the OBS Multiview projector is laid out, so touch hitboxes line up with
 * the live video (OBS → Settings → General → Multiview → Layout).
 */
export const MultiviewLayoutSchema = z.enum(['top-8', 'bottom-8', 'top-18', 'top-24']);

export const DeckConfigSchema = z.object({
  version: z.literal(1),
  multiview: z.object({ layout: MultiviewLayoutSchema }).partial().optional(),
  pages: z.object({
    system: DeckPageSchema,
    broadcast: DeckPageSchema,
  }),
});

export type DeckButton = z.infer<typeof DeckButtonSchema>;
export type DeckPage = z.infer<typeof DeckPageSchema>;
export type DeckConfig = z.infer<typeof DeckConfigSchema>;
export type Readout = z.infer<typeof ReadoutSchema>;
export type MultiviewLayout = z.infer<typeof MultiviewLayoutSchema>;
export type Led = z.infer<typeof LedSchema>;
