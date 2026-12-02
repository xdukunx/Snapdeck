import type { DeckPage } from '@snapdeck/shared/client';
import { SwitcherBus } from '../broadcast/SwitcherBus';
import { TBar } from '../broadcast/TBar';
import { GraphicsPanel } from '../broadcast/GraphicsPanel';
import { TransitionPanel } from '../broadcast/TransitionPanel';
import { useSwitcher } from '../broadcast/useSwitcher';
import { DeckGrid } from '../components/DeckGrid';
import { Mixer } from '../components/Mixer';

/**
 * iPhone broadcast page: a compact switcher (scenes with tally + CUT/AUTO),
 * the broadcast keys, and the OBS mixer, in one scrolling column.
 */
export function PhoneBroadcast({ page }: { page: DeckPage }) {
  const sw = useSwitcher();
  const { obs } = sw;

  return (
    <div className="h-full overflow-y-auto overscroll-contain px-3.5 py-3">
      <div className="mx-auto flex max-w-[528px] flex-col gap-4">
        {statusLine()}
        <SwitcherBus sw={sw} columns={4} transitions="below" maxScenes={12} />
        <TBar orientation="horizontal" disabled={!sw.canTransition || !sw.adjustable} onMove={sw.tbar} className="h-[60px]" />
        <TransitionPanel sw={sw} compact />
        {(obs.dsk.length > 0 || obs.lowerThirds || sw.demo) && <GraphicsPanel sw={sw} compact />}
        <DeckGrid page={page} columns={page.columns.phone} center={false} />
        {obs.connected && !sw.demo && (
          <section>
            <h2 className="mb-2 px-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">OBS Mixer</h2>
            <Mixer />
          </section>
        )}
      </div>
    </div>
  );

  function statusLine() {
    const text = sw.demo
      ? 'Demo mode: OBS simulated'
      : obs.error
        ? obs.error
        : !obs.connected
          ? obs.running
            ? 'OBS open: enable its WebSocket server'
            : 'OBS is not running'
          : obs.studioMode
            ? `PVW ${obs.previewScene ?? '—'}  ·  PGM ${obs.programScene ?? '—'}`
            : `On air: ${obs.programScene ?? '—'}  ·  Studio Mode off`;
    return (
      <div className="flex items-center gap-2 px-1 font-mono text-[11px] uppercase tracking-wider text-zinc-400">
        {obs.streaming && <span className="rounded bg-[var(--color-tally-program)] px-1.5 py-0.5 font-sans text-[10px] font-bold text-white">LIVE</span>}
        {obs.recording && <span className="rounded bg-red-900 px-1.5 py-0.5 font-sans text-[10px] font-bold text-red-100">REC</span>}
        <span className="truncate">{text}</span>
      </div>
    );
  }
}
