import { Clapperboard, LayoutGrid, Settings2 } from 'lucide-react';
import type { Mode } from '@snapdeck/shared/client';
import type { ViewPref } from '../device/profile';
import type { ConnState } from '../net/socket';
import { useDeck } from '../store/deck';

const CONN: Record<ConnState, { dot: string; text: string }> = {
  open: { dot: 'bg-emerald-400 shadow-[0_0_6px_rgb(52_211_153/.9)]', text: '' },
  connecting: { dot: 'bg-amber-400 animate-pulse', text: 'Connecting' },
  reconnecting: { dot: 'bg-amber-400 animate-pulse', text: 'Reconnecting' },
  offline: { dot: 'bg-red-500', text: 'Offline' },
  unauthorized: { dot: 'bg-red-500', text: 'Not paired' },
  stopped: { dot: 'bg-zinc-600', text: 'Stopped' },
};

const NEXT_VIEW: Record<ViewPref, ViewPref> = { auto: 'system', system: 'broadcast', broadcast: 'auto' };

/** Ultra-compact status bar: name on the left, one glass pill on the right. */
export function Header({ mode, onOpenSettings }: { mode: Mode; onOpenSettings: () => void }) {
  const conn = useDeck((s) => s.conn);
  const rtt = useDeck((s) => s.rttMs);
  const stale = useDeck((s) => s.stale);
  const serverName = useDeck((s) => s.view?.server.name ?? s.auth?.serverName ?? 'Snapdeck');
  const profile = useDeck((s) => s.profile);
  const updateProfile = useDeck((s) => s.updateProfile);
  const c = CONN[conn];
  const ModeIcon = mode === 'system' ? LayoutGrid : Clapperboard;

  return (
    <header className="flex h-11 shrink-0 items-center gap-2 px-3.5">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <span aria-hidden className="grid h-5 w-5 shrink-0 grid-cols-2 gap-[2px] rounded-[5px] bg-black/40 p-[3px]">
          <span className="rounded-[1.5px] bg-zinc-500" />
          <span className="rounded-[1.5px] bg-[var(--color-tally-program)]" />
          <span className="rounded-[1.5px] bg-[var(--color-tally-preview)]" />
          <span className="rounded-[1.5px] bg-zinc-500" />
        </span>
        <span className="truncate text-[13px] font-semibold tracking-wide text-zinc-300">{serverName}</span>
      </div>

      <div className="glass flex h-9 items-center rounded-full pl-1 pr-1">
        <button
          type="button"
          aria-label={`Page: ${mode}${profile.view === 'auto' ? ' (follows PC)' : ''}. Tap to change.`}
          className="flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium text-zinc-200 active:bg-white/10"
          onPointerDown={() => updateProfile({ view: NEXT_VIEW[profile.view] })}
        >
          <ModeIcon className="h-3.5 w-3.5" strokeWidth={2.5} />
          {mode === 'system' ? 'System' : 'Broadcast'}
          {profile.view === 'auto' && <span className="rounded bg-white/10 px-1 text-[9px] font-semibold tracking-wider text-zinc-400">AUTO</span>}
        </button>

        <span aria-hidden className="mx-0.5 h-4 w-px bg-white/10" />

        <div className="flex h-7 items-center gap-1.5 px-2.5" aria-live="polite" aria-label={`Connection: ${c.text || 'live'}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${c.dot}`} />
          <span className="font-mono text-[11px] tabular-nums text-zinc-400">
            {conn === 'open' ? (rtt !== null ? `${rtt}ms` : 'live') : c.text}
            {stale && conn !== 'open' ? ' · cached' : ''}
          </span>
        </div>

        <span aria-hidden className="mx-0.5 h-4 w-px bg-white/10" />

        <button
          type="button"
          aria-label="Settings"
          className="grid h-7 w-8 place-items-center rounded-full text-zinc-400 active:bg-white/10 active:text-zinc-100"
          onPointerDown={onOpenSettings}
        >
          <Settings2 className="h-4 w-4" strokeWidth={2.25} />
        </button>
      </div>
    </header>
  );
}
