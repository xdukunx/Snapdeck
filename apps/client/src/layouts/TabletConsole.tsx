import { useEffect, useState } from 'react';
import type { DeckPage } from '@snapdeck/shared/client';
import { Monitor, MonitorMessage } from '../broadcast/Monitor';
import { SwitcherBus } from '../broadcast/SwitcherBus';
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
  const [tab, setTab] = useState<'keys' | 'mixer'>('keys');
  const { obs } = sw;

  const deckPage: DeckPage = { ...page, buttons: page.buttons.filter((b) => b.widget !== 'touch-strip' && b.widget !== 'volume-slider') };

  return (
    <div className={`grid h-full gap-3.5 px-3.5 pb-3.5 pt-1 ${wide ? 'grid-cols-[minmax(0,1fr)_minmax(320px,31%)]' : 'grid-rows-[minmax(0,1fr)_auto]'}`}>
      <section className="flex min-h-0 min-w-0 flex-col gap-3.5">
        <Monitor obs={obs} status={sw.demo ? <span className="rounded bg-amber-500/90 px-1.5 py-0.5 text-black">Demo</span> : null}>
          {monitorBody()}
        </Monitor>
        <div className="shrink-0">
          <SwitcherBus sw={sw} columns={Math.max(4, Math.min(obs.scenes.length || 4, wide ? 6 : 6))} />
        </div>
      </section>

      <aside className={`flex min-h-0 gap-3 ${wide ? '' : 'flex-col-reverse'}`}>
        <TouchStrip orientation={wide ? 'vertical' : 'horizontal'} step={5} label="PC" className={wide ? 'w-[84px] shrink-0' : 'h-[84px] shrink-0'} />
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden">
          <div className="glass flex shrink-0 rounded-full p-1" role="tablist">
            {(['keys', 'mixer'] as const).map((t) => (
              <button
                key={t}
                role="tab"
                aria-selected={tab === t}
                type="button"
                className={`h-8 flex-1 rounded-full text-[12px] font-semibold tracking-wide ${tab === t ? 'bg-white/12 text-zinc-100' : 'text-zinc-500'}`}
                onPointerDown={() => setTab(t)}
              >
                {t === 'keys' ? 'Keys' : `Mixer${obs.inputs.length ? ` · ${obs.inputs.length}` : ''}`}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-hidden">
            {tab === 'keys' ? (
              <DeckGrid page={deckPage} columns={wide ? 2 : 7} maxKey={wide ? 150 : 120} center={wide} />
            ) : (
              <MixerFor demo={sw.demo} inputs={obs.inputs} />
            )}
          </div>
        </div>
      </aside>
    </div>
  );

  function monitorBody() {
    if (sw.demo) return <MonitorMessage title="Demo mode" detail="Scenes, CUT and AUTO work locally. Connect OBS for the real thing." />;
    if (obs.error) return <MonitorMessage title="OBS refused the connection" detail={obs.error} />;
    if (!obs.connected)
      return (
        <MonitorMessage
          title={obs.running ? 'OBS is open, connecting…' : 'OBS is not running'}
          detail={obs.running ? 'Enable Tools → WebSocket Server Settings in OBS' : 'Snapdeck connects automatically when OBS starts'}
        />
      );
    return <MonitorMessage title={`PGM ${obs.programScene ?? '—'}`} detail={obs.studioMode ? `PVW ${obs.previewScene ?? '—'}` : 'Studio Mode is off'} />;
  }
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
