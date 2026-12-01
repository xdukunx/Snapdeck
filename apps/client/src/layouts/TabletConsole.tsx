import { useEffect, useState } from 'react';
import type { AppState, DeckPage, ObsState } from '@snapdeck/shared/client';
import { DeckButton } from '../components/DeckButton';
import { DeckGrid } from '../components/DeckGrid';
import { TouchStrip } from '../components/TouchStrip';

/** `?demo` fills the console with fake OBS scenes so the look can be checked without OBS. */
const DEMO = new URLSearchParams(location.search).has('demo');

const DEMO_OBS: ObsState = {
  connected: true,
  studioMode: true,
  programScene: 'Cam 1',
  previewScene: 'Cam 2',
  scenes: ['Cam 1', 'Cam 2', 'Cam 3', 'Wide', 'Slides', 'BRB'].map((name) => ({ name })),
  inputs: [],
  streaming: true,
  recording: false,
  replayBuffer: false,
};

const PLACEHOLDER_SCENES = ['Scene 1', 'Scene 2', 'Scene 3', 'Scene 4', 'Scene 5', 'Scene 6'];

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
 * iPad broadcast console: a 16:9 studio monitor (Multiview arrives in Phase 4),
 * a switcher bus of scene keys with tally LEDs, CUT / AUTO transition keys
 * (wired to OBS in Phase 3), and the broadcast deck with a vertical touch strip.
 */
export function TabletConsole({ state, page }: { state: AppState; page: DeckPage }) {
  const wide = useWide();
  const [demo, setDemo] = useState<ObsState>(DEMO_OBS);
  const useDemo = DEMO && !state.obs.connected;
  const obs = useDemo ? demo : state.obs;

  const scenes = obs.scenes.length ? obs.scenes.map((s) => s.name) : PLACEHOLDER_SCENES;
  const live = obs.connected;

  const tapScene = (name: string) => {
    if (!useDemo) return; // Phase 3: obs.scene.preview / obs.scene.program
    setDemo((d) => (d.studioMode ? { ...d, previewScene: name } : { ...d, programScene: name }));
  };
  const transition = () => {
    if (!useDemo) return; // Phase 3: obs.transition.cut / obs.transition.auto
    setDemo((d) => ({ ...d, programScene: d.previewScene, previewScene: d.programScene }));
  };

  const deckPage: DeckPage = { ...page, buttons: page.buttons.filter((b) => b.widget !== 'touch-strip' && b.widget !== 'volume-slider') };

  return (
    <div className={`grid h-full gap-3.5 px-3.5 pb-3.5 pt-1 ${wide ? 'grid-cols-[minmax(0,1fr)_minmax(320px,31%)]' : 'grid-rows-[minmax(0,1fr)_auto]'}`}>
      {/* Monitor + switcher bus */}
      <section className="flex min-h-0 min-w-0 flex-col gap-3.5">
        <Monitor obs={obs} live={live} />

        <div className="flex shrink-0 gap-3">
          <div className="grid flex-1 gap-2.5" style={{ gridTemplateColumns: `repeat(${Math.min(scenes.length, 6)}, minmax(0, 1fr))` }}>
            {scenes.slice(0, 6).map((name) => (
              <DeckButton
                key={name}
                id={`scene-${name}`}
                label={name}
                icon={<span className="font-mono text-[22px] font-bold leading-none text-zinc-200">{name.match(/\d+/)?.[0] ?? name.slice(0, 2).toUpperCase()}</span>}
                tally={name === obs.programScene ? 'program' : name === obs.previewScene ? 'preview' : 'none'}
                disabled={!live}
                onPress={() => tapScene(name)}
              />
            ))}
          </div>
          <div className="grid w-[24%] max-w-56 grid-cols-2 gap-2.5">
            <DeckButton id="cut" label="Cut" icon="sd:cut" accent="#f5f5f5" disabled={!live} onPress={transition} />
            <DeckButton id="auto" label="Auto" icon="sd:auto" accent="#fbbf24" disabled={!live} onPress={transition} />
          </div>
        </div>
      </section>

      {/* Broadcast deck */}
      <aside className={`flex min-h-0 gap-3 ${wide ? '' : 'flex-col-reverse'}`}>
        <TouchStrip
          orientation={wide ? 'vertical' : 'horizontal'}
          step={5}
          label="PC"
          className={wide ? 'w-[84px] shrink-0' : 'h-[84px] shrink-0'}
        />
        <div className="min-h-0 flex-1 overflow-hidden">
          <DeckGrid page={deckPage} columns={wide ? 2 : 7} maxKey={wide ? 150 : 120} center={wide} />
        </div>
      </aside>
    </div>
  );
}

function Monitor({ obs, live }: { obs: ObsState; live: boolean }) {
  return (
    // Container-size query lets the 16:9 screen fit inside whatever height is left.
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
          {/* Corner framing */}
          {(['left-3 top-3 border-l-2 border-t-2', 'right-3 top-3 border-r-2 border-t-2', 'left-3 bottom-3 border-l-2 border-b-2', 'right-3 bottom-3 border-r-2 border-b-2'] as const).map((c) => (
            <span key={c} aria-hidden className={`absolute h-5 w-5 border-white/25 ${c}`} />
          ))}

          {/* Top status chips */}
          <div className="absolute left-5 top-4 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em]">
            <span className="rounded bg-white/10 px-1.5 py-0.5 text-zinc-300">Multiview</span>
            {obs.streaming && <span className="rounded bg-[var(--color-tally-program)] px-1.5 py-0.5 text-white shadow-[0_0_10px_rgb(255_59_48/.6)]">Live</span>}
            {obs.recording && <span className="rounded bg-red-900 px-1.5 py-0.5 text-red-100">Rec</span>}
          </div>

          <div className="absolute inset-0 grid place-items-center text-center">
            <div>
              <div className="text-sm font-medium text-zinc-400">{live ? 'Live preview arrives in Phase 4' : 'OBS not connected'}</div>
              <div className="mt-1 text-xs text-zinc-600">{live ? 'Screenshots, then WebRTC via go2rtc' : 'Auto-connect to ws://127.0.0.1:4455 lands in Phase 3'}</div>
            </div>
          </div>

          {/* Bottom bus readout */}
          <div className="absolute inset-x-5 bottom-4 flex justify-between font-mono text-[11px] uppercase tracking-wider">
            <span className="text-[var(--color-tally-preview)]">PVW {obs.previewScene ?? '—'}</span>
            <span className="text-[var(--color-tally-program)]">PGM {obs.programScene ?? '—'}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
