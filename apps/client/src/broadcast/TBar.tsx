import { useRef, useState } from 'react';

/** Matches the server: letting go past this point takes the transition to air. */
const TAKE_AT = 0.9;

interface Props {
  orientation?: 'horizontal' | 'vertical';
  disabled?: boolean;
  /** Called at most once per frame while dragging, and once on let-go. */
  onMove: (position: number, release: boolean) => void;
  className?: string;
}

/**
 * Hardware-style T-bar. Drag to mix Preview into Program live in OBS; let go
 * past 90% to take it to air, anywhere lower to cancel. The lever always
 * springs back to the start, like OBS's own T-bar.
 */
export function TBar({ orientation = 'vertical', disabled, onMove, className = '' }: Props) {
  const [pos, setPos] = useState(0);
  const [dragging, setDragging] = useState(false);
  const track = useRef<HTMLDivElement>(null);
  const frame = useRef<number | null>(null);
  const queued = useRef(0);
  const vertical = orientation === 'vertical';

  const at = (e: React.PointerEvent) => {
    const r = track.current!.getBoundingClientRect();
    // Vertical: push the lever up (away from you) to take, like a hardware T-bar.
    const p = vertical ? 1 - (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
    return Math.min(1, Math.max(0, p));
  };

  const send = (p: number) => {
    queued.current = p;
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      onMove(queued.current, false);
    });
  };

  const end = () => {
    if (!dragging) return;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    onMove(pos, true);
    setDragging(false);
    setPos(0);
  };

  const pct = `${pos * 100}%`;
  const armed = pos >= TAKE_AT;

  return (
    <div className={`keywell is-wide ${className}`}>
      <div className={`lcd relative flex h-full ${vertical ? 'flex-col' : ''} items-center gap-1.5 p-2`}>
        <span className="text-[9px] font-semibold uppercase tracking-[0.14em] text-zinc-500">{vertical ? 'Take' : 'T-bar'}</span>
        <div
          ref={track}
          role="slider"
          aria-label="T-bar"
          aria-orientation={orientation}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(pos * 100)}
          aria-disabled={disabled}
          tabIndex={disabled ? -1 : 0}
          className={`relative flex-1 touch-none rounded-[10px] bg-white/[0.04] ${vertical ? 'w-full min-h-28' : 'h-full min-w-28'} ${disabled ? 'opacity-40' : ''}`}
          onPointerDown={(e) => {
            if (disabled || e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            setDragging(true);
            const p = at(e);
            setPos(p);
            send(p);
          }}
          onPointerMove={(e) => {
            if (!dragging) return;
            const p = at(e);
            setPos(p);
            send(p);
          }}
          onPointerUp={end}
          onPointerCancel={end}
        >
          {/* take zone */}
          <span
            aria-hidden
            className={`absolute rounded-[10px] ${armed ? 'bg-[var(--color-tally-program)]/30' : 'bg-white/[0.05]'} ${vertical ? 'inset-x-0 top-0 h-[10%]' : 'inset-y-0 right-0 w-[10%]'}`}
          />
          {/* fill */}
          <span
            aria-hidden
            className={`absolute rounded-[10px] bg-amber-400/25 ${vertical ? 'inset-x-0 bottom-0' : 'inset-y-0 left-0'}`}
            style={{ [vertical ? 'height' : 'width']: pct, transition: dragging ? 'none' : 'all 220ms cubic-bezier(.2,.8,.2,1)' }}
          />
          {/* lever handle */}
          <span
            aria-hidden
            className={`absolute rounded-md ${armed ? 'bg-[var(--color-tally-program)]' : 'bg-zinc-100'} ${vertical ? 'inset-x-1 h-4' : 'inset-y-1 w-4'}`}
            style={{
              [vertical ? 'bottom' : 'left']: `calc(${pct} - 8px)`,
              boxShadow: '0 2px 6px rgb(0 0 0 / .6), inset 0 1px 0 rgb(255 255 255 / .5)',
              transition: dragging ? 'none' : 'all 220ms cubic-bezier(.2,.8,.2,1)',
            }}
          />
        </div>
      </div>
    </div>
  );
}
