import { DeckButton } from '../components/DeckButton';
import { formatRate, transitionLegend } from './obsDefaults';
import type { Switcher } from './useSwitcher';

const RATES = [500, 1000, 2000];

/**
 * Transition block of a hardware switcher: style keys (MIX / DIP / WIPE /
 * STING, from the transitions configured in OBS), rate keys, and FTB.
 * Picking a style changes what AUTO and the T-bar use, in OBS itself.
 */
export function TransitionPanel({ sw, compact = false }: { sw: Switcher; compact?: boolean }) {
  const { obs } = sw;
  const live = sw.live;
  const styles = sw.styles.slice(0, compact ? 4 : 6);
  const rateKnown = obs.transitionDuration;

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between px-1">
        <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">Transition</span>
        <span className="font-mono text-[11px] text-zinc-400">
          {sw.current ? `${sw.current.name}${sw.adjustable ? ` · ${formatRate(rateKnown)}` : ' · fixed'}` : '—'}
        </span>
      </div>

      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.min(Math.max(styles.length, 1), compact ? 4 : 3)}, minmax(0, 1fr))` }}>
        {styles.length === 0 && <div className="col-span-full text-center text-[12px] text-zinc-500">No transitions from OBS yet</div>}
        {styles.map((t) => (
          <DeckButton
            key={t.name}
            id={`tr-${t.name}`}
            label={t.name}
            icon={<span className="font-mono text-[15px] font-bold tracking-wider">{transitionLegend(t)}</span>}
            accent="#ffb020"
            led={obs.transition === t.name}
            disabled={!live}
            shape="wide"
            className="stack h-[60px]"
            onPress={() => sw.pickTransition(t.name)}
          />
        ))}
      </div>

      <div className="grid grid-cols-4 gap-2">
        {RATES.map((ms) => (
          <DeckButton
            key={ms}
            id={`rate-${ms}`}
            label="Rate"
            icon={<span className="whitespace-nowrap font-mono text-[14px] font-bold">{formatRate(ms)}</span>}
            accent="#ffb020"
            led={sw.adjustable && rateKnown === ms}
            disabled={!live || !sw.adjustable}
            shape="wide"
            className="stack h-[52px]"
            onPress={() => sw.setRate(ms)}
          />
        ))}
        <DeckButton
          id="ftb"
          label={sw.ftbActive ? 'On black' : 'To black'}
          icon={<span className="font-mono text-[14px] font-bold">FTB</span>}
          accent="#ff3b30"
          led={sw.ftbActive}
          disabled={!live}
          shape="wide"
          className={`stack h-[52px] ${sw.ftbActive ? 'ftb-blink' : ''}`}
          onPress={sw.ftb}
        />
      </div>
    </div>
  );
}
