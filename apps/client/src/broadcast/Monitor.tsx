import type { ReactNode } from 'react';
import type { ObsState } from './obsDefaults';

/**
 * Studio monitor bezel holding a 16:9 screen that fits whatever space is left
 * (container-size query). Children render inside the screen.
 */
export function Monitor({
  obs,
  children,
  status,
  controls,
  label = 'Multiview',
}: {
  obs: ObsState;
  children?: ReactNode;
  status?: ReactNode;
  /** Badge in the top-left corner naming what the screen shows. */
  label?: string;
  /** Interactive chips in the top-right corner (preview tier switch). */
  controls?: ReactNode;
}) {
  return (
    <div className="grid min-h-40 flex-1 place-items-center" style={{ containerType: 'size' }}>
      <div
        className="rounded-[18px] p-2.5"
        style={{
          width: 'min(100cqw, calc((100cqh - 20px) * 16 / 9 + 20px))',
          background: 'linear-gradient(180deg, #1a1d24 0%, #0f1115 100%)',
          boxShadow: 'inset 0 1px 0 rgb(255 255 255 / .07), inset 0 0 0 1px rgb(255 255 255 / .04), 0 10px 30px rgb(0 0 0 / .55)',
        }}
      >
        <div className="relative aspect-video w-full overflow-hidden rounded-[10px] bg-black shadow-[inset_0_0_0_1px_rgb(255_255_255/.05),inset_0_0_40px_rgb(0_0_0/.9)]">
          {children}

          {/* Corner framing */}
          {(['left-3 top-3 border-l-2 border-t-2', 'right-3 top-3 border-r-2 border-t-2', 'left-3 bottom-3 border-l-2 border-b-2', 'right-3 bottom-3 border-r-2 border-b-2'] as const).map((c) => (
            <span key={c} aria-hidden className={`pointer-events-none absolute z-10 h-5 w-5 border-white/25 ${c}`} />
          ))}

          {/* Status chips */}
          <div className="pointer-events-none absolute left-5 top-4 z-10 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em]">
            <span className="rounded bg-black/60 px-1.5 py-0.5 text-zinc-300 backdrop-blur">{label}</span>
            {obs.streaming && <span className="rounded bg-[var(--color-tally-program)] px-1.5 py-0.5 text-white shadow-[0_0_10px_rgb(255_59_48/.6)]">Live</span>}
            {obs.recording && <span className="rounded bg-red-900 px-1.5 py-0.5 text-red-100">Rec</span>}
            {status}
          </div>
          {controls && <div className="absolute right-4 top-3 z-10">{controls}</div>}
        </div>
      </div>
    </div>
  );
}

/** Centered message on an empty monitor. */
export function MonitorMessage({ title, detail }: { title: string; detail?: string }) {
  return (
    <div className="absolute inset-0 grid place-items-center px-6 text-center">
      <div>
        <div className="text-sm font-medium text-zinc-400">{title}</div>
        {detail && <div className="mt-1 text-xs text-zinc-600">{detail}</div>}
      </div>
    </div>
  );
}
