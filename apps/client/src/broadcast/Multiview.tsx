import type { CSSProperties } from 'react';
import type { MultiviewLayout } from '@snapdeck/shared/client';
import { multiviewCells, type Cell } from './multiviewLayout';
import { useFrame } from './previewBus';
import type { Switcher } from './useSwitcher';

const pos = (c: Cell): CSSProperties => ({ left: `${c.x}%`, top: `${c.y}%`, width: `${c.w}%`, height: `${c.h}%` });

type Tally = 'program' | 'preview' | null;

/**
 * What a cell shows. `scenes` is the tile order: the OBS Multiview video uses
 * every OBS scene in OBS order; screenshot tiles skip non-shots (FTB, graphics).
 */
function cellInfo(c: Cell, sw: Switcher, scenes: string[]): { scene: string | null; tally: Tally; label: string } {
  const o = sw.obs;
  if (c.kind === 'program') return { scene: o.programScene, tally: 'program', label: 'Program' };
  if (c.kind === 'preview') return { scene: o.previewScene, tally: o.studioMode ? 'preview' : null, label: 'Preview' };
  const scene = scenes[c.index] ?? null;
  const tally: Tally = scene && scene === o.programScene ? 'program' : scene && scene === o.previewScene ? 'preview' : null;
  return { scene, tally, label: scene ?? '' };
}

// Crisp solid rings like OBS's Multiview: a blurred inner glow smears colour
// over live video and reads as a mess on the iPad.
const TALLY_RING: Record<'program' | 'preview', string> = {
  program: 'inset 0 0 0 3px var(--color-tally-program)',
  preview: 'inset 0 0 0 3px var(--color-tally-preview)',
};

// iOS Safari may put <video> on its own compositing layer above later
// siblings; give overlays an explicit layer so rings and labels stay on top.
const OVER_VIDEO: CSSProperties = { zIndex: 2, transform: 'translateZ(0)' };

/**
 * Tier 1: a Multiview built from OBS screenshots. Same geometry as the OBS
 * Multiview projector; tap a scene tile to cue it (or take it, without
 * Studio Mode).
 */
export function ScreenshotMultiview({ sw, layout }: { sw: Switcher; layout?: MultiviewLayout }) {
  return (
    <div className="absolute inset-0">
      {multiviewCells(layout).map((c) => (
        <ScreenshotTile key={`${c.kind}-${c.index}`} cell={c} sw={sw} />
      ))}
    </div>
  );
}

function ScreenshotTile({ cell, sw }: { cell: Cell; sw: Switcher }) {
  const { scene, tally, label } = cellInfo(cell, sw, sw.busScenes);
  const image = useFrame(cell.kind === 'scene' ? `scene:${scene}` : cell.kind);
  const tappable = cell.kind === 'scene' && !!scene && sw.live;
  return (
    <button
      type="button"
      disabled={!tappable}
      aria-label={tappable ? `Cue ${scene}` : `${label}${scene && cell.kind !== 'scene' ? `: ${scene}` : ''}`}
      className="absolute overflow-hidden border border-black bg-[#07080a] text-left outline-none active:brightness-125"
      style={pos(cell)}
      onPointerDown={(e) => e.button === 0 && tappable && sw.select(scene!)}
    >
      {image && <img src={image} alt="" decoding="async" draggable={false} className="h-full w-full object-cover" />}
      {!image && scene && (
        <span className="absolute inset-0 grid place-items-center text-[11px] text-zinc-600">{sw.demo ? scene : 'waiting for frame…'}</span>
      )}
      <span className="pointer-events-none absolute inset-0" style={tally ? { boxShadow: TALLY_RING[tally] } : undefined} />
      {(label || scene) && (
        <span className="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-black/65 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-zinc-200">
          {cell.kind === 'scene' ? label : `${label.toUpperCase()}${scene ? ` · ${scene}` : ''}`}
        </span>
      )}
    </button>
  );
}

/**
 * Live HD: the top half is the Preview | Program video at full resolution
 * (rendered by the caller), the bottom half is scene thumbnails from OBS
 * screenshots. Same geometry as OBS's "top" Multiview layouts, so it reads
 * like a hardware multiviewer.
 */
export function HdMultiview({ sw, video }: { sw: Switcher; video: React.ReactNode }) {
  const scenes = sw.busScenes;
  const cells = multiviewCells(scenes.length > 8 ? 'top-18' : 'top-8');
  return (
    <div className="absolute inset-0">
      <div className="absolute inset-x-0 top-0 h-1/2 bg-black" style={{ zIndex: 1 }}>
        {video}
      </div>
      {cells.map((c) => {
        if (c.kind !== 'scene') {
          const scene = c.kind === 'program' ? sw.obs.programScene : sw.obs.previewScene;
          const tally = c.kind === 'program' ? 'program' : sw.obs.studioMode ? 'preview' : null;
          return (
            <div key={c.kind} className="pointer-events-none absolute" style={{ ...pos(c), ...OVER_VIDEO, boxShadow: tally ? TALLY_RING[tally] : undefined }}>
              <span className="absolute inset-x-0 bottom-0 truncate bg-black/60 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-zinc-100">
                {c.kind.toUpperCase()}
                {scene ? ` · ${scene}` : ''}
              </span>
            </div>
          );
        }
        const name = scenes[c.index];
        return name ? <HdSceneTile key={`s-${c.index}`} cell={c} sw={sw} scene={name} /> : <div key={`s-${c.index}`} className="absolute border border-black bg-[#07080a]" style={pos(c)} />;
      })}
    </div>
  );
}

function HdSceneTile({ cell, sw, scene }: { cell: Cell; sw: Switcher; scene: string }) {
  const image = useFrame(`scene:${scene}`);
  const tally: Tally = scene === sw.obs.programScene ? 'program' : scene === sw.obs.previewScene ? 'preview' : null;
  return (
    <button
      type="button"
      disabled={!sw.live}
      aria-label={`Cue ${scene}`}
      className="absolute overflow-hidden border border-black bg-[#07080a] outline-none active:brightness-125"
      style={pos(cell)}
      onPointerDown={(e) => e.button === 0 && sw.live && sw.select(scene)}
    >
      {image ? (
        <img src={image} alt="" decoding="async" draggable={false} className="h-full w-full object-cover" />
      ) : (
        <span className="absolute inset-0 grid place-items-center text-[11px] text-zinc-600">{scene}</span>
      )}
      <span className="pointer-events-none absolute inset-0" style={tally ? { boxShadow: TALLY_RING[tally] } : undefined} />
      <span className="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-black/65 px-1.5 py-0.5 text-left text-[10px] font-semibold tracking-wide text-zinc-200">
        {scene}
      </span>
    </button>
  );
}

/**
 * Tier 2 overlay: transparent hitboxes and tally rings laid exactly over the
 * live Multiview video. Tapping a camera box switches OBS.
 */
export function MultiviewOverlay({ sw, layout }: { sw: Switcher; layout?: MultiviewLayout }) {
  return (
    <div className="absolute inset-0">
      {multiviewCells(layout).map((c) => {
        const { scene, tally } = cellInfo(c, sw, sw.obs.scenes.map((x) => x.name));
        const tappable = c.kind === 'scene' && !!scene && sw.live;
        return (
          <button
            key={`${c.kind}-${c.index}`}
            type="button"
            disabled={!tappable}
            aria-label={tappable ? `Cue ${scene}` : undefined}
            className="absolute outline-none active:bg-white/10"
            style={{ ...pos(c), ...OVER_VIDEO, boxShadow: tally ? TALLY_RING[tally] : undefined }}
            onPointerDown={(e) => e.button === 0 && tappable && sw.select(scene!)}
          />
        );
      })}
    </div>
  );
}
