import { useEffect, useState } from 'react';
import type { DeckPage } from '@snapdeck/shared/client';
import { Monitor, MonitorMessage } from '../broadcast/Monitor';
import { HdMultiview, MultiviewOverlay, ScreenshotMultiview } from '../broadcast/Multiview';
import { usePreviewFeed } from '../broadcast/previewBus';
import { WhepPlayer } from '../broadcast/WhepPlayer';
import { useDeck } from '../store/deck';
import { SwitcherBus } from '../broadcast/SwitcherBus';
import { TBar } from '../broadcast/TBar';
import { GraphicsPanel } from '../broadcast/GraphicsPanel';
import { TransitionPanel } from '../broadcast/TransitionPanel';
import { useSwitcher } from '../broadcast/useSwitcher';
import { DeckGrid } from '../components/DeckGrid';
import { Mixer } from '../components/Mixer';
import { TouchStrip } from '../components/TouchStrip';

function useWide() {
  const q = '(min-width: 1024px)';
  const [wide, setWide] = useState(() => matchMedia(q).matches);
  useEffect(() => {
    const m = matchMedia(q);
    const on = () => setWide(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return wide;
}

/**
 * iPad broadcast console: 16:9 studio monitor, switcher bus with tally keys
 * and CUT/AUTO, and a sidebar with the broadcast deck or the OBS mixer next
 * to a touch strip for PC volume.
 */
export function TabletConsole({ page }: { page: DeckPage }) {
  const wide = useWide();
  const sw = useSwitcher();
  const [tab, setTab] = useState<'transition' | 'graphics' | 'keys' | 'mixer'>('transition');
  const [busRows, setBusRowsState] = useState<'single' | 'double'>(() => {
    try {
      return localStorage.getItem('snapdeck.busRows') === 'double' ? 'double' : 'single';
    } catch {
      return 'single';
    }
  });
  const setBusRows = (r: 'single' | 'double') => {
    setBusRowsState(r);
    try {
      localStorage.setItem('snapdeck.busRows', r);
    } catch {
      // storage blocked: choice lasts for this session
    }
  };
  const { obs } = sw;
  const features = useDeck((s) => s.view?.server.features) ?? { screenshots: false, whep: false, liveLayout: 'hd' as const };
  const layout = useDeck((s) => s.view?.decks.multiview?.layout);
  const [tier, setTierState] = useState<Tier>(loadTier);
  const [whepState, setWhepState] = useState('idle');
  const setTier = (t: Tier) => {
    setTierState(t);
    try {
      localStorage.setItem(TIER_KEY, t);
    } catch {
      // storage blocked: choice lasts for this session
    }
  };
  // Screenshots only while they are on screen and OBS is connected.
  const hd = features.whep && features.liveLayout === 'hd';
  // Snap: everything from screenshots. Live HD: only the scene tiles (Preview/Program come from video).
  usePreviewFeed(tier === 'snap' && obs.connected && !sw.demo, { fps: 4, width: 640 });
  usePreviewFeed(tier === 'live' && hd && obs.connected && !sw.demo, { fps: 4, width: 800, main: false });

  const deckPage: DeckPage = { ...page, buttons: page.buttons.filter((b) => b.widget !== 'touch-strip' && b.widget !== 'volume-slider') };

  return (
    <div className={`grid h-full gap-3.5 px-3.5 pb-3.5 pt-1 ${wide ? 'grid-cols-[minmax(0,1fr)_minmax(320px,31%)]' : 'grid-rows-[minmax(0,1fr)_auto]'}`}>
      <section className="flex min-h-0 min-w-0 flex-col gap-3.5">
        <Monitor
          obs={obs}
          label={tier === "live" && features.whep ? (hd ? "Live HD" : "Live · Multiview") : tier === "snap" ? "Snap" : "Monitor"}
          status={sw.demo ? <span className="rounded bg-amber-500/90 px-1.5 py-0.5 text-black">Demo</span> : null}
          controls={<TierSwitch tier={tier} whep={features.whep} onChange={setTier} detail={whepState} />}
        >
          {monitorBody()}
        </Monitor>
        <div className="shrink-0">
          <div className="mb-1.5 flex items-center justify-end gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">Bus</span>
            <div className="flex rounded-full bg-black/40 p-0.5" role="radiogroup" aria-label="Scene bus rows">
              {(['single', 'double'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  role="radio"
                  aria-checked={busRows === r}
                  aria-label={r === 'single' ? '1 row' : '2 rows'}
                  disabled={r === 'double' && !obs.studioMode}
                  className={`rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] disabled:opacity-30 ${busRows === r ? 'bg-white/15 text-zinc-100' : 'text-zinc-500'}`}
                  onPointerDown={() => setBusRows(r)}
                >
                  {r === 'single' ? '1 row' : '2 rows'}
                </button>
              ))}
            </div>
          </div>
          <SwitcherBus sw={sw} rows={busRows} columns={Math.max(4, Math.min(sw.busScenes.length || 4, wide ? 8 : 7))} />
        </div>
      </section>

      <aside className={`flex min-h-0 gap-3 ${wide ? '' : 'flex-col-reverse'}`}>
        <TBar
          orientation={wide ? 'vertical' : 'horizontal'}
          disabled={!sw.canTransition || !sw.adjustable}
          onMove={sw.tbar}
          className={wide ? 'w-[76px] shrink-0' : 'h-[64px] shrink-0'}
        />
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden">
          <div className="glass flex shrink-0 rounded-full p-1" role="tablist">
            {(['transition', 'graphics', 'keys', 'mixer'] as const).map((t) => (
              <button
                key={t}
                role="tab"
                aria-selected={tab === t}
                type="button"
                className={`h-8 min-w-0 flex-1 truncate whitespace-nowrap rounded-full px-1 text-[11px] font-semibold ${tab === t ? 'bg-white/12 text-zinc-100' : 'text-zinc-500'}`}
                onPointerDown={() => setTab(t)}
              >
                {t === 'transition' ? 'Transition' : t === 'graphics' ? 'Graphics' : t === 'keys' ? 'Keys' : `Mixer${obs.inputs.length ? ` ${obs.inputs.length}` : ''}`}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {tab === 'transition' && <TransitionPanel sw={sw} />}
            {tab === 'graphics' && <GraphicsPanel sw={sw} />}
            {tab === 'keys' && (
              <div className="flex h-full flex-col gap-3">
                <div className="min-h-0 flex-1">
                  <DeckGrid page={deckPage} columns={wide ? 2 : 7} maxKey={wide ? 150 : 120} center={wide} />
                </div>
                <TouchStrip orientation="horizontal" step={5} label="PC" className="h-[76px] shrink-0" />
              </div>
            )}
            {tab === 'mixer' && <MixerFor demo={sw.demo} inputs={obs.inputs} />}
          </div>
        </div>
      </aside>
    </div>
  );

  function monitorBody() {
    // Tier 2 does not need OBS WebSocket: go2rtc can stream the Multiview on its own.
    if (tier === 'live' && features.whep) {
      const player = <WhepPlayer onState={(s, d) => setWhepState(s === 'failed' ? d ?? 'failed' : s)} />;
      // Live HD: Preview | Program video on top, screenshot scene tiles below.
      if (hd) return <HdMultiview sw={sw} video={player} />;
      return (
        <>
          {player}
          <MultiviewOverlay sw={sw} layout={layout} />
        </>
      );
    }
    if (sw.demo) {
      return tier === 'snap' ? <ScreenshotMultiview sw={sw} layout={layout} /> : <MonitorMessage title="Demo mode" detail="Scenes, CUT and AUTO work locally." />;
    }
    if (obs.error) return <MonitorMessage title="OBS refused the connection" detail={obs.error} />;
    if (!obs.connected)
      return (
        <MonitorMessage
          title={obs.running ? 'OBS is open, connecting…' : 'OBS is not running'}
          detail={obs.running ? 'Enable Tools → WebSocket Server Settings in OBS' : 'Snapdeck connects automatically when OBS starts'}
        />
      );
    if (tier === 'snap') return <ScreenshotMultiview sw={sw} layout={layout} />;
    return <MonitorMessage title={`PGM ${obs.programScene ?? '—'}`} detail={obs.studioMode ? `PVW ${obs.previewScene ?? '—'}` : 'Studio Mode is off'} />;
  }
}

type Tier = 'off' | 'snap' | 'live';
const TIER_KEY = 'snapdeck.previewTier';

function loadTier(): Tier {
  try {
    const t = localStorage.getItem(TIER_KEY);
    if (t === 'off' || t === 'snap' || t === 'live') return t;
  } catch {
    // storage blocked
  }
  return 'snap';
}

function TierSwitch({ tier, whep, onChange, detail }: { tier: Tier; whep: boolean; onChange: (t: Tier) => void; detail: string }) {
  const tiers: Array<{ id: Tier; label: string; title: string }> = [
    { id: 'snap', label: 'Snap', title: 'OBS screenshots, a few per second' },
    ...(whep ? [{ id: 'live' as const, label: 'Live', title: `WebRTC from go2rtc (${detail})` }] : []),
    { id: 'off', label: 'Off', title: 'No preview' },
  ];
  return (
    <div className="flex items-center gap-1 rounded-full bg-black/60 p-0.5 backdrop-blur" role="radiogroup" aria-label="Preview">
      {tiers.map((t) => (
        <button
          key={t.id}
          type="button"
          role="radio"
          aria-checked={tier === t.id}
          aria-label={t.label}
          title={t.title}
          className={`rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] ${
            tier === t.id ? 'bg-white/15 text-zinc-100' : 'text-zinc-500'
          }`}
          onPointerDown={() => onChange(t.id)}
        >
          {t.label}
          {t.id === 'live' && tier === 'live' && (
            <span className={`ml-1.5 inline-block h-1.5 w-1.5 rounded-full ${detail === 'playing' ? 'bg-emerald-400' : detail === 'connecting' ? 'bg-amber-400' : 'bg-red-500'}`} />
          )}
        </button>
      ))}
    </div>
  );
}

/** In demo mode the real store has no inputs; show the simulated ones read-only. */
function MixerFor({ demo, inputs }: { demo: boolean; inputs: { name: string; muted: boolean; volumeDb: number }[] }) {
  if (!demo) return <Mixer className="h-full pr-0.5" />;
  return (
    <div className="flex h-full flex-col gap-2 overflow-y-auto">
      {inputs.map((i) => (
        <div key={i.name} className="keywell is-wide">
          <div className="lcd flex h-14 items-center justify-between px-4 text-[12px]">
            <span className="font-semibold text-zinc-200">{i.name}</span>
            <span className={`font-mono ${i.muted ? 'text-[var(--color-tally-program)]' : 'text-zinc-500'}`}>{i.muted ? 'MUTED' : `${i.volumeDb} dB`}</span>
          </div>
        </div>
      ))}
    </div>
  );
}
