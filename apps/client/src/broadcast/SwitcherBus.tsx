import { DeckButton } from '../components/DeckButton';
import type { Switcher } from './useSwitcher';

const PLACEHOLDER = ['Scene 1', 'Scene 2', 'Scene 3', 'Scene 4'];

/** Short keycap legend: the scene's number if it has one, else two letters. */
const legend = (name: string) => name.match(/\d+/)?.[0] ?? name.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2).toUpperCase();

interface Props {
  sw: Switcher;
  /** Scene keys per row. */
  columns: number;
  /** Where CUT/AUTO sit: to the right of the scenes, or in their own row below. */
  transitions?: 'side' | 'below';
  maxScenes?: number;
}

/**
 * Switcher bus: one key per OBS scene with tally LEDs (green = Preview,
 * red = Program), plus hardware-style CUT and AUTO keys.
 * Studio Mode: a tap cues the scene on Preview, CUT/AUTO take it to air.
 * Without Studio Mode: a tap switches Program directly.
 */
export function SwitcherBus({ sw, columns, transitions = 'side', maxScenes = 16 }: Props) {
  const { obs } = sw;
  const scenes = obs.scenes.length ? obs.scenes.map((s) => s.name).slice(0, maxScenes) : PLACEHOLDER;
  const placeholders = !obs.scenes.length;

  // Below the bus they span half the width each, so they become wide, short keys.
  const wide = transitions === 'below';
  const tKey = wide ? { shape: 'wide' as const, className: 'h-[72px]' } : {};
  const transitionKeys = (
    <>
      <DeckButton
        id="cut"
        label="Cut"
        icon="sd:cut"
        accent="#f4f4f5"
        disabled={!sw.canTransition}
        onPress={sw.cut}
        {...tKey}
      />
      <DeckButton
        id="auto"
        label="Auto"
        icon="sd:auto"
        accent="#fbbf24"
        led={sw.canTransition}
        disabled={!sw.canTransition}
        onPress={sw.auto}
        {...tKey}
      />
    </>
  );

  const bus = (
    <div className="grid flex-1 gap-2.5" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {scenes.map((name) => (
        <DeckButton
          key={name}
          id={`scene-${name}`}
          label={name}
          icon={<span className="font-mono text-[22px] font-bold leading-none text-zinc-100">{legend(name)}</span>}
          tally={name === obs.programScene ? 'program' : name === obs.previewScene ? 'preview' : 'none'}
          disabled={!sw.live || placeholders}
          onPress={() => sw.select(name)}
        />
      ))}
    </div>
  );

  if (transitions === 'below') {
    return (
      <div className="flex flex-col gap-2.5">
        {bus}
        <div className="grid grid-cols-2 gap-2.5">{transitionKeys}</div>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-3">
      {bus}
      <div className="grid w-[22%] max-w-56 shrink-0 grid-cols-2 gap-2.5">{transitionKeys}</div>
    </div>
  );
}
