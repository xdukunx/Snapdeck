import { useRef, useState, type CSSProperties } from 'react';
import { Minus, Plus, Volume1, Volume2, VolumeX } from 'lucide-react';
import { useDeck } from '../store/deck';

interface Props {
  orientation?: 'horizontal' | 'vertical';
  /** Quick step size in percent; 0 hides the step keys. */
  step?: number;
  label?: string;
  style?: CSSProperties;
  className?: string;
}

/**
 * Touch strip for system volume, in the spirit of a Stream Deck+ LCD strip.
 * Scrub anywhere on the bar; the bar follows the finger (not the server) while
 * held so late patches never make it jump. Updates go out at most once per
 * animation frame and are applied optimistically. Tap the speaker to mute.
 */
export function TouchStrip({ orientation = 'horizontal', step = 5, label = 'Volume', style, className = '' }: Props) {
  const volume = useDeck((s) => s.view?.system.volume ?? 0);
  const muted = useDeck((s) => s.view?.system.muted ?? false);
  const press = useDeck((s) => s.press);
  const [drag, setDrag] = useState<number | null>(null);
  const [iconDown, setIconDown] = useState(false);
  const track = useRef<HTMLDivElement>(null);
  const frame = useRef<number | null>(null);
  const queued = useRef<number | null>(null);
  const lastSent = useRef<number | null>(null);

  const vertical = orientation === 'vertical';
  const shown = drag ?? volume;
  const SpeakerIcon = muted ? VolumeX : shown < 50 ? Volume1 : Volume2;

  const valueAt = (x: number, y: number) => {
    const r = track.current!.getBoundingClientRect();
    const ratio = vertical ? 1 - (y - r.top) / r.height : (x - r.left) / r.width;
    return Math.round(Math.min(1, Math.max(0, ratio)) * 100);
  };

  const send = (v: number) => {
    queued.current = v;
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const next = queued.current;
      if (next !== null && next !== lastSent.current) {
        lastSent.current = next;
        press({ type: 'system.volume.set', value: next });
      }
    });
  };

  const scrub = (e: React.PointerEvent) => {
    const v = valueAt(e.clientX, e.clientY);
    setDrag(v);
    send(v);
  };

  const end = () => {
    setDrag(null);
    lastSent.current = null;
  };

  const ticks = Array.from({ length: 9 }, (_, i) => (i + 1) * 10);

  const speaker = (
    <button
      type="button"
      aria-label={muted ? 'Unmute' : 'Mute'}
      aria-pressed={muted}
      className={`grid shrink-0 place-items-center rounded-xl transition-transform ${vertical ? 'h-12 w-full' : 'h-full w-14'} ${
        iconDown ? 'scale-95' : ''
      } ${muted ? 'text-[var(--color-tally-program)]' : 'text-sky-300'}`}
      style={muted ? { filter: 'drop-shadow(0 0 8px rgb(255 59 48 / .6))' } : undefined}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        setIconDown(true);
        press({ type: 'system.mute.toggle' });
      }}
      onPointerUp={() => setIconDown(false)}
      onPointerCancel={() => setIconDown(false)}
      onPointerLeave={() => setIconDown(false)}
    >
      <SpeakerIcon className="h-7 w-7" strokeWidth={2.25} />
    </button>
  );

  const readout = (
    <div className={`shrink-0 text-center ${vertical ? 'py-1' : 'w-14'}`}>
      <div className="font-mono text-lg font-semibold tabular-nums leading-none text-zinc-100">
        {muted ? 'MUTE' : shown}
        {!muted && <span className="text-[11px] text-zinc-500">%</span>}
      </div>
      <div className="mt-1 text-[9px] font-semibold uppercase tracking-[0.14em] text-zinc-500">{label}</div>
    </div>
  );

  const stepKey = (delta: number) => (
    <button
      type="button"
      aria-label={delta > 0 ? `Volume up ${delta}` : `Volume down ${-delta}`}
      className={`grid shrink-0 place-items-center rounded-lg text-zinc-400 active:scale-95 active:text-zinc-100 ${
        vertical ? 'h-9 w-full' : 'h-full w-9'
      }`}
      onPointerDown={(e) => e.button === 0 && press({ type: 'system.volume.step', delta })}
    >
      {delta > 0 ? <Plus className="h-4 w-4" strokeWidth={2.5} /> : <Minus className="h-4 w-4" strokeWidth={2.5} />}
    </button>
  );

  return (
    <div className={`keywell is-wide ${className}`} style={style}>
      <div className={`lcd flex h-full gap-1 p-1.5 ${vertical ? 'flex-col-reverse items-stretch' : 'items-center'}`}>
        {speaker}
        {step > 0 && stepKey(-step)}
        <div
          ref={track}
          role="slider"
          aria-label={`${label} level`}
          aria-orientation={orientation}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={shown}
          tabIndex={0}
          className={`relative flex-1 touch-none overflow-hidden rounded-[10px] bg-white/[0.03] outline-none focus-visible:ring-2 focus-visible:ring-white/50 ${
            vertical ? 'min-h-24 w-full' : 'h-full min-w-16'
          }`}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            scrub(e);
          }}
          onPointerMove={(e) => drag !== null && scrub(e)}
          onPointerUp={end}
          onPointerCancel={end}
          onKeyDown={(e) => {
            const d = { ArrowUp: 5, ArrowRight: 5, ArrowDown: -5, ArrowLeft: -5 }[e.key];
            if (d) {
              e.preventDefault();
              press({ type: 'system.volume.step', delta: d });
            }
          }}
        >
          {/* Scale ticks */}
          {ticks.map((t) => (
            <span
              key={t}
              aria-hidden
              className="absolute bg-white/[0.07]"
              style={vertical ? { left: '30%', right: '30%', bottom: `${t}%`, height: 1 } : { top: '30%', bottom: '30%', left: `${t}%`, width: 1 }}
            />
          ))}
          {/* Level */}
          <div
            className={`strip-fill absolute rounded-[10px] ${vertical ? 'is-vertical inset-x-0 bottom-0' : 'inset-y-0 left-0'} ${muted ? 'is-muted' : ''}`}
            style={{
              [vertical ? 'height' : 'width']: `${shown}%`,
              transition: drag === null ? 'width 90ms linear, height 90ms linear' : 'none',
            }}
          />
          {/* Playhead */}
          <div
            aria-hidden
            className={`absolute bg-white ${vertical ? 'inset-x-1 h-[3px]' : 'inset-y-1 w-[3px]'} rounded-full`}
            style={{
              [vertical ? 'bottom' : 'left']: `calc(${shown}% - 1.5px)`,
              boxShadow: '0 0 8px rgb(255 255 255 / .8)',
              opacity: muted ? 0.35 : 1,
              transition: drag === null ? 'left 90ms linear, bottom 90ms linear' : 'none',
            }}
          />
        </div>
        {step > 0 && stepKey(step)}
        {readout}
      </div>
    </div>
  );
}
