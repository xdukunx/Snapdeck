import { DeckButton } from '../components/DeckButton';
import { formatRate } from './obsDefaults';
import type { Switcher } from './useSwitcher';

const PLACEHOLDER = ['Scene 1', 'Scene 2', 'Scene 3', 'Scene 4'];

/**
 * Short keycap legend that tells scenes apart: initials of the words
 * ("Hima Barat" -> HB, "Lorong Akademik Timur" -> LAT), with the number kept
 * ("Cam 2" -> C2, "Scene 3" -> S3). Single words use two letters.
 */
export function legend(name: string, all: string[] = []): string {
  const words = name.split(/[\s_\-·.]+/).filter(Boolean);
  const num = name.match(/\d+/)?.[0] ?? '';
  const letters = words.filter((w) => !/^\d+$/.test(w)).map((w) => w[0]!.toUpperCase());
  let out = words.length <= 1 ? name.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2).toUpperCase() : letters.join('').slice(0, 3) + num;
  // Two scenes with the same initials: use more of the last word for this one.
  const clash = all.some((o) => o !== name && legendBase(o) === out);
  if (clash && words.length > 1) out = letters.slice(0, -1).join('') + words.at(-1)!.slice(0, 2).replace(/^./, (c) => c.toUpperCase()) + num;
  return out.slice(0, 4) || '?';
}

function legendBase(name: string): string {
  const words = name.split(/[\s_\-·.]+/).filter(Boolean);
  const num = name.match(/\d+/)?.[0] ?? '';
  if (words.length <= 1) return name.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2).toUpperCase();
  return words.filter((w) => !/^\d+$/.test(w)).map((w) => w[0]!.toUpperCase()).join('').slice(0, 3) + num;
}

interface Props {
  sw: Switcher;
  /** Scene keys per row. */
  columns: number;
  /** Where CUT/AUTO sit: to the right of the scenes, or in their own row below. */
  transitions?: 'side' | 'below';
  maxScenes?: number;
  /**
   * 'single': one row, tap = Preview (Studio Mode) or air (without).
   * 'double': hardware layout, Program row on top (tap = hard cut to air),
   * Preview row below (tap = cue). Needs Studio Mode; otherwise single.
   */
  rows?: 'single' | 'double';
}

/**
 * Switcher bus: one key per OBS scene with tally LEDs (green = Preview,
 * red = Program), plus hardware-style CUT and AUTO keys. AUTO shows the
 * transition and rate it will use.
 */
export function SwitcherBus({ sw, columns, transitions = 'side', maxScenes = 16, rows = 'single' }: Props) {
  const { obs } = sw;
  const scenes = sw.busScenes.length ? sw.busScenes.slice(0, maxScenes) : PLACEHOLDER;
  const placeholders = !sw.busScenes.length;
  const double = rows === 'double' && obs.studioMode;

  const wide = transitions === 'below';
  const tKey = wide ? { shape: 'wide' as const, className: 'h-[72px]' } : {};
  const autoBadge = sw.current ? `${sw.current.name.slice(0, 8)}${sw.adjustable ? ` ${formatRate(obs.transitionDuration)}` : ''}` : undefined;
  const transitionKeys = (
    <>
      <DeckButton id="cut" label="Cut" icon="sd:cut" accent="#f4f4f5" disabled={!sw.canTransition} onPress={sw.cut} {...tKey} />
      <DeckButton
        id="auto"
        label="Auto"
        icon="sd:auto"
        accent="#fbbf24"
        led={sw.canTransition}
        badge={wide ? undefined : autoBadge}
        disabled={!sw.canTransition}
        onPress={sw.auto}
        {...tKey}
      >
        {wide && autoBadge && <span className="font-mono text-[10px] text-amber-200/80">{autoBadge}</span>}
      </DeckButton>
    </>
  );

  const row = (kind: 'program' | 'preview' | 'mixed') => (
    <div className="grid gap-2.5" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {scenes.map((name) => {
        const onPgm = name === obs.programScene;
        const onPvw = name === obs.previewScene;
        const tally = kind === 'program' ? (onPgm ? 'program' : 'none') : kind === 'preview' ? (onPvw ? 'preview' : 'none') : onPgm ? 'program' : onPvw ? 'preview' : 'none';
        return (
          <DeckButton
            key={`${kind}-${name}`}
            id={`${kind === 'program' ? 'pgm' : 'scene'}-${name}`}
            label={name}
            icon={<span className="font-mono text-[20px] font-bold leading-none text-zinc-100">{legend(name, scenes)}</span>}
            tally={tally}
            disabled={!sw.live || placeholders}
            onPress={() => (kind === 'program' ? sw.take(name) : sw.select(name))}
          />
        );
      })}
    </div>
  );

  const bus = double ? (
    <div className="flex flex-1 flex-col gap-1.5">
      <span className="px-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--color-tally-program)]">Program</span>
      {row('program')}
      <span className="mt-1 px-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--color-tally-preview)]">Preview</span>
      {row('preview')}
    </div>
  ) : (
    <div className="flex-1">{row('mixed')}</div>
  );

  if (wide) {
    return (
      <div className="flex flex-col gap-2.5">
        {bus}
        <div className="grid grid-cols-2 gap-2.5">{transitionKeys}</div>
      </div>
    );
  }
  return (
    <div className="flex items-end gap-3">
      {bus}
      <div className="grid w-[22%] max-w-56 shrink-0 grid-cols-2 gap-2.5">{transitionKeys}</div>
    </div>
  );
}
