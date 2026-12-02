import { useState } from 'react';
import { DeckButton } from '../components/DeckButton';
import type { Switcher } from './useSwitcher';

const SLOTS = Array.from({ length: 10 }, (_, i) => i + 1);

/**
 * Graphics: Downstream Keyers (overlay a scene on top of whatever is on air,
 * with live on-air LEDs) and Animated Lower Thirds (switches and saved slots,
 * driven through the plugin's own OBS hotkeys).
 */
export function GraphicsPanel({ sw, compact = false }: { sw: Switcher; compact?: boolean }) {
  const { obs } = sw;
  const [lt, setLt] = useState(1);
  const [adding, setAdding] = useState<string | null>(null);

  if (!obs.connected && !sw.demo) return <p className="px-1 text-sm text-zinc-500">OBS not connected</p>;

  return (
    <div className="flex flex-col gap-4">
      {/* ---- Downstream Keyers ---- */}
      {obs.dsk.length === 0 ? (
        <Section title="Downstream Keyer">
          <p className="px-1 text-[12px] text-zinc-500">Install the Downstream Keyer plugin in OBS to overlay scenes (lower thirds, timers, logos) on top of Program.</p>
        </Section>
      ) : (
        obs.dsk.map((k) => {
          const others = obs.scenes.map((s) => s.name).filter((s) => s !== obs.ftbScene && !k.scenes.includes(s));
          return (
            <Section
              key={k.name}
              title={k.name}
              right={
                <button
                  type="button"
                  aria-pressed={k.tie}
                  title="Tie: the keyer follows the next Program transition"
                  className={`rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] ${k.tie ? 'bg-amber-400/20 text-amber-300' : 'bg-white/5 text-zinc-500'}`}
                  onPointerDown={() => sw.dskTie(k.name, !k.tie)}
                >
                  Tie {k.tie ? 'on' : 'off'}
                </button>
              }
            >
              <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${compact ? 3 : 2}, minmax(0, 1fr))` }}>
                {k.scenes.map((scene) => (
                  <DeckButton
                    key={scene}
                    id={`dsk-${k.name}-${scene}`}
                    label={k.scene === scene ? 'On air' : 'Key'}
                    icon={<span className="max-w-full truncate px-1 text-[13px] font-bold">{scene}</span>}
                    accent="#ff3b30"
                    led={k.scene === scene}
                    shape="wide"
                    className="stack h-[56px]"
                    onPress={() => sw.dskToggle(k.name, scene)}
                  />
                ))}
                <DeckButton
                  id={`dsk-${k.name}-clear`}
                  label="Clear"
                  icon={<span className="font-mono text-[13px] font-bold">OFF</span>}
                  disabled={!k.scene}
                  shape="wide"
                  className="stack h-[56px]"
                  onPress={() => sw.dskClear(k.name)}
                />
              </div>
              {others.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5 px-1">
                  <button
                    type="button"
                    className="text-[11px] font-semibold text-zinc-500 underline-offset-2 hover:underline"
                    onPointerDown={() => setAdding(adding === k.name ? null : k.name)}
                  >
                    {adding === k.name ? 'Done' : '+ Add scene'}
                  </button>
                  {adding === k.name &&
                    others.map((s) => (
                      <button
                        key={s}
                        type="button"
                        className="rounded-full bg-white/[0.06] px-2.5 py-1 text-[11px] text-zinc-300 active:bg-white/15"
                        onPointerDown={() => sw.dskAdd(k.name, s)}
                      >
                        {s}
                      </button>
                    ))}
                </div>
              )}
            </Section>
          );
        })
      )}

      {/* ---- Animated Lower Thirds ---- */}
      <Section title="Lower thirds">
        {!obs.lowerThirds ? (
          <p className="px-1 text-[12px] text-zinc-500">Load lower-thirds_hotkeys.lua from Animated Lower Thirds in OBS (Tools → Scripts) and keep its control panel docked.</p>
        ) : (
          <>
            <div className="grid grid-cols-5 gap-2">
              {[0, 1, 2, 3, 4].map((n) => (
                <DeckButton
                  key={n}
                  id={`alt-${n}`}
                  label={n === 0 ? 'Main' : 'Flip'}
                  icon={<span className="font-mono text-[14px] font-bold">{n === 0 ? 'ALL' : `LT${n}`}</span>}
                  accent="#38bdf8"
                  shape="wide"
                  className="stack h-[52px]"
                  onPress={() => sw.altSwitch(n)}
                />
              ))}
            </div>
            <div className="mt-3 flex items-center justify-between px-1">
              <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">Slots for</span>
              <div className="flex rounded-full bg-black/40 p-0.5" role="radiogroup" aria-label="Lower third">
                {[1, 2, 3, 4].map((n) => (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={lt === n}
                    className={`rounded-full px-2.5 py-1 font-mono text-[11px] font-bold ${lt === n ? 'bg-white/15 text-zinc-100' : 'text-zinc-500'}`}
                    onPointerDown={() => setLt(n)}
                  >
                    LT{n}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-2 grid grid-cols-5 gap-2">
              {SLOTS.map((slot) => (
                <DeckButton
                  key={slot}
                  id={`alt-${lt}-${slot}`}
                  label="Slot"
                  icon={<span className="font-mono text-[15px] font-bold">{slot}</span>}
                  accent="#38bdf8"
                  shape="wide"
                  className="stack h-[48px]"
                  onPress={() => sw.altSlot(lt, slot)}
                />
              ))}
            </div>
            <p className="mt-2 px-1 text-[11px] text-zinc-500">
              Switches mirror the OBS panel but cannot report its state; put the lower-third source in a DSK scene to see on air.
            </p>
          </>
        )}
      </Section>
    </div>
  );
}

function Section({ title, right, children }: { title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex items-center justify-between px-1">
        <h3 className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">{title}</h3>
        {right}
      </div>
      {children}
    </section>
  );
}
