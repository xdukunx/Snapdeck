import type { AppState, DeckButton as DeckButtonDef, DeckPage } from '@snapdeck/shared/client';
import { effectiveMode, useDeck } from '../store/deck';
import { DeckButton } from './DeckButton';
import { TouchStrip } from './TouchStrip';

interface Props {
  page: DeckPage;
  columns: number;
  /** Largest key edge in px; keeps keys finger-sized on big screens. */
  maxKey?: number;
  /** Center the deck vertically when it is shorter than the screen. */
  center?: boolean;
}

export function DeckGrid({ page, columns, maxKey = 132, center = true }: Props) {
  return (
    <div className="flex h-full flex-col overflow-y-auto overscroll-contain px-3.5 py-3">
      <div
        className={`mx-auto grid w-full gap-2.5 ${center ? 'my-auto' : ''}`}
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, maxWidth: columns * maxKey }}
      >
        {page.buttons.map((b) => (
          <DeckItem key={b.id} def={b} columns={columns} />
        ))}
      </div>
    </div>
  );
}

function readoutText(def: DeckButtonDef, s: AppState | null): string | undefined {
  if (!s || !def.readout) return undefined;
  if (def.readout === 'volume') return s.system.muted ? 'M' : `${s.system.volume}%`;
  if (def.readout === 'mode') return s.mode === 'system' ? 'SYS' : 'LIVE';
  return undefined;
}

function ledOn(def: DeckButtonDef, s: AppState | null): boolean {
  if (!s) return false;
  // DSK keys light up on their own while their scene is keyed over Program.
  const a = def.action;
  if (a?.type === 'obs.dsk.toggle' || (a?.type === 'obs.dsk.select' && a.scene)) {
    return s.obs.dsk.some((k) => k.name === a.dsk && k.scene === a.scene);
  }
  if (!def.led) return false;
  if (def.led === 'muted') return s.system.muted;
  if (def.led === 'autoSwitchLock') return s.autoSwitchLock;
  switch (def.led) {
    case 'broadcast':
      return s.mode === 'broadcast';
    case 'obsConnected':
      return s.obs.connected;
    case 'streaming':
      return s.obs.streaming;
    case 'recording':
      return s.obs.recording;
    case 'replayBuffer':
      return s.obs.replayBuffer;
    case 'studioMode':
      return s.obs.studioMode;
  }
  return false;
}

function DeckItem({ def, columns }: { def: DeckButtonDef; columns: number }) {
  const press = useDeck((s) => s.press);
  const view = useDeck((s) => s.view);
  const profile = useDeck((s) => s.profile);
  const updateProfile = useDeck((s) => s.updateProfile);

  const cols = Math.min(def.span?.cols ?? 1, columns);
  const style = { gridColumn: `span ${cols}`, gridRow: `span ${def.span?.rows ?? 1}` };
  const accent = def.accent ?? def.color;

  if (def.widget === 'touch-strip' || def.widget === 'volume-slider') {
    const vertical = def.strip?.orientation === 'vertical';
    return (
      <TouchStrip
        orientation={def.strip?.orientation}
        step={def.strip?.step ?? 5}
        label={def.label}
        style={{ ...style, height: vertical ? undefined : 'clamp(72px, 11vh, 92px)' }}
      />
    );
  }

  if (def.widget === 'mode-toggle') {
    const mode = effectiveMode(profile, view?.mode);
    return (
      <DeckButton
        id={def.id}
        label={mode === 'system' ? 'Broadcast' : 'System'}
        icon={mode === 'system' ? 'clapperboard' : 'layout-grid'}
        accent={accent}
        badge={profile.view === 'auto' ? 'AUTO' : undefined}
        style={style}
        onPress={() => updateProfile({ view: mode === 'system' ? 'broadcast' : 'system' })}
      />
    );
  }

  if (def.widget === 'auto-lock') {
    const locked = view?.autoSwitchLock ?? false;
    return (
      <DeckButton
        id={def.id}
        label={def.label}
        icon={locked ? 'lock' : 'lock-open'}
        accent={accent ?? '#fbbf24'}
        led={locked}
        badge={locked ? 'LOCK' : 'AUTO'}
        style={style}
        onPress={() => press({ type: 'deck.autoSwitchLock.toggle' }, def.id)}
      />
    );
  }

  const lit = ledOn(def, view);
  // A lit mute key swaps to the struck-through speaker.
  const icon = def.led === 'muted' && lit && def.icon?.startsWith('volume') ? 'volume-x' : def.icon;
  return (
    <DeckButton
      id={def.id}
      label={def.label}
      icon={icon}
      accent={accent}
      led={lit}
      badge={readoutText(def, view)}
      disabled={!def.action}
      style={style}
      onPress={() => def.action && press(def.action, def.id)}
    />
  );
}
