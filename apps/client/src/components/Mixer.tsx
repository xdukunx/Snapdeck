import { useRef, useState } from 'react';
import { Mic, MicOff, Volume2, VolumeX } from 'lucide-react';
import { dbToFader, faderToDb, type ObsInput } from '@snapdeck/shared/client';
import { useDeck } from '../store/deck';

const MIC_HINT = /mic|aux|voice|input|headset|webcam/i;

/** OBS audio mixer: one compact channel strip per audio input. */
export function Mixer({ className = '' }: { className?: string }) {
  const inputs = useDeck((s) => s.view?.obs.inputs ?? []);
  const connected = useDeck((s) => s.view?.obs.connected ?? false);

  if (!connected) {
    return <div className={`grid place-items-center text-sm text-zinc-500 ${className}`}>OBS not connected</div>;
  }
  if (inputs.length === 0) {
    return <div className={`grid place-items-center text-sm text-zinc-500 ${className}`}>No audio sources in OBS</div>;
  }
  return (
    <div className={`flex flex-col gap-2 overflow-y-auto overscroll-contain ${className}`}>
      {inputs.map((i) => (
        <ChannelStrip key={i.name} input={i} />
      ))}
    </div>
  );
}

function ChannelStrip({ input }: { input: ObsInput }) {
  const press = useDeck((s) => s.press);
  const [drag, setDrag] = useState<number | null>(null);
  const track = useRef<HTMLDivElement>(null);
  const frame = useRef<number | null>(null);
  const queued = useRef<number | null>(null);

  const pos = drag ?? dbToFader(input.volumeDb);
  const db = drag !== null ? faderToDb(drag) : input.volumeDb;
  const isMic = MIC_HINT.test(input.name);
  const Icon = input.muted ? (isMic ? MicOff : VolumeX) : isMic ? Mic : Volume2;

  const send = (p: number) => {
    queued.current = p;
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      if (queued.current !== null) {
        press({ type: 'obs.input.volume.set', input: input.name, db: Math.round(faderToDb(queued.current) * 10) / 10 });
      }
    });
  };

  const scrub = (e: React.PointerEvent) => {
    const r = track.current!.getBoundingClientRect();
    const p = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    setDrag(p);
    send(p);
  };

  return (
    <div className="keywell is-wide shrink-0">
      <div className="lcd flex h-14 items-center gap-2 px-1.5">
        <button
          type="button"
          aria-label={`${input.muted ? 'Unmute' : 'Mute'} ${input.name}`}
          aria-pressed={input.muted}
          className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl active:scale-95 ${
            input.muted ? 'text-[var(--color-tally-program)]' : 'text-zinc-200'
          }`}
          style={input.muted ? { background: 'rgb(255 59 48 / .14)', boxShadow: 'inset 0 0 0 1px rgb(255 59 48 / .5), 0 0 12px rgb(255 59 48 / .35)' } : undefined}
          onPointerDown={(e) => e.button === 0 && press({ type: 'obs.input.mute.toggle', input: input.name })}
        >
          <Icon className="h-5 w-5" strokeWidth={2.25} />
        </button>
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-baseline justify-between gap-2">
            <span className="truncate text-[12px] font-semibold text-zinc-200">{input.name}</span>
            <span className="shrink-0 font-mono text-[10px] tabular-nums text-zinc-500">
              {db <= -100 ? '-∞' : db.toFixed(1)} dB
            </span>
          </div>
          <div
            ref={track}
            role="slider"
            aria-label={`${input.name} volume`}
            aria-valuemin={-100}
            aria-valuemax={0}
            aria-valuenow={Math.round(db)}
            tabIndex={0}
            className="relative h-5 touch-none rounded-md bg-white/[0.04] outline-none focus-visible:ring-2 focus-visible:ring-white/50"
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              scrub(e);
            }}
            onPointerMove={(e) => drag !== null && scrub(e)}
            onPointerUp={() => setDrag(null)}
            onPointerCancel={() => setDrag(null)}
            onKeyDown={(e) => {
              const d = e.key === 'ArrowRight' ? 0.03 : e.key === 'ArrowLeft' ? -0.03 : 0;
              if (d) {
                e.preventDefault();
                press({ type: 'obs.input.volume.set', input: input.name, db: faderToDb(Math.min(1, Math.max(0, pos + d))) });
              }
            }}
          >
            <div
              className={`strip-fill absolute inset-y-0 left-0 rounded-md ${input.muted ? 'is-muted' : ''}`}
              style={{ width: `${pos * 100}%` }}
            />
            <div
              aria-hidden
              className="absolute inset-y-0.5 w-[3px] rounded-full bg-white"
              style={{ left: `calc(${pos * 100}% - 1.5px)`, opacity: input.muted ? 0.35 : 1 }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
