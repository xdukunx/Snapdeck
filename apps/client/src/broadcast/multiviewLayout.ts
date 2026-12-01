import type { MultiviewLayout } from '@snapdeck/shared/client';

export interface Cell {
  kind: 'preview' | 'program' | 'scene';
  /** Scene slot index (OBS fills them in scene-list order). */
  index: number;
  /** Percent of the 16:9 frame. */
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Geometry of OBS's Multiview layouts (Settings → General → Multiview).
 * The same cells place Tier 1 screenshot tiles and the Tier 2 touch hitboxes
 * laid over the live Multiview video, so taps land on the camera you see.
 */
export function multiviewCells(layout: MultiviewLayout = 'top-8'): Cell[] {
  const big = (top: boolean): Cell[] => [
    { kind: 'preview', index: -1, x: 0, y: top ? 0 : 50, w: 50, h: 50 },
    { kind: 'program', index: -1, x: 50, y: top ? 0 : 50, w: 50, h: 50 },
  ];
  const grid = (rows: number, cols: number, y0: number): Cell[] =>
    Array.from({ length: rows * cols }, (_, i) => ({
      kind: 'scene' as const,
      index: i,
      x: (i % cols) * (100 / cols),
      y: y0 + Math.floor(i / cols) * (50 / rows),
      w: 100 / cols,
      h: 50 / rows,
    }));

  switch (layout) {
    case 'bottom-8':
      return [...grid(2, 4, 0), ...big(false)];
    case 'top-18':
      return [...big(true), ...grid(3, 6, 50)];
    case 'top-24':
      return [...big(true), ...grid(4, 6, 50)];
    case 'top-8':
    default:
      return [...big(true), ...grid(2, 4, 50)];
  }
}
