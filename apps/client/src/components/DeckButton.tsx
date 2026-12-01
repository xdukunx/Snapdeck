import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useDeck } from '../store/deck';
import { KeyIcon } from './icons';

export interface DeckButtonProps {
  id: string;
  label: string;
  /** Icon name (see icons.tsx) or a ready element. */
  icon?: string | ReactNode;
  /** Accent for the backlight and LED glow. */
  accent?: string;
  /** LED lit: the key glows in its accent color. */
  led?: boolean;
  /** Small value badge in the top-right corner. */
  badge?: string;
  /** Broadcast tally: green bar for preview, red for program. */
  tally?: 'program' | 'preview' | 'none';
  disabled?: boolean;
  /** Square keycap (default) or a free-size wide cap. */
  shape?: 'square' | 'wide';
  style?: CSSProperties;
  className?: string;
  children?: ReactNode;
  /** Fires on pointerdown: no click delay, no waiting for release. */
  onPress: () => void;
}

/**
 * A hardware-style key: a recessed well with a backlit cap. The action fires
 * the moment a finger lands; the pressed look is applied in the same frame and
 * release only eases it back.
 */
export function DeckButton({
  id,
  label,
  icon,
  accent,
  led,
  badge,
  tally,
  disabled,
  shape = 'square',
  style,
  className = '',
  children,
  onPress,
}: DeckButtonProps) {
  const [pressed, setPressed] = useState(false);
  const flash = useDeck((s) => (s.flash?.buttonId === id ? s.flash : null));
  const [flashClass, setFlashClass] = useState('');
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!flash) return;
    setFlashClass(flash.ok ? 'flash-ok' : 'flash-fail');
    const t = setTimeout(() => setFlashClass(''), 460);
    return () => clearTimeout(t);
  }, [flash]);

  const release = () => setPressed(false);
  const capStyle = accent ? ({ '--accent': accent } as CSSProperties) : undefined;

  return (
    <div
      className={`keywell ${shape === 'square' ? 'aspect-square' : 'is-wide'} ${flashClass} ${className}`}
      style={style}
    >
      <button
        ref={ref}
        type="button"
        disabled={disabled}
        className="keycap"
        style={capStyle}
        data-accent={accent ? 'true' : undefined}
        data-pressed={pressed}
        data-led={led ? 'on' : undefined}
        data-tally={tally && tally !== 'none' ? tally : undefined}
        aria-pressed={led}
        aria-label={badge ? `${label}, ${badge}` : label}
        onPointerDown={(e) => {
          if (e.button !== 0 || disabled) return;
          // Keep receiving pointerup even if the finger slides off.
          ref.current?.setPointerCapture(e.pointerId);
          setPressed(true);
          onPress();
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
            e.preventDefault();
            onPress();
          }
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        {tally !== undefined && <span className="tally-bar" aria-hidden />}
        {typeof icon === 'string' ? <KeyIcon name={icon} /> : icon}
        {children}
        <span className="key-label">{label}</span>
        {badge && <span className="key-badge">{badge}</span>}
      </button>
    </div>
  );
}
