import { useRef, useState } from 'react';
import { ImagePlus, Pencil, Plus, Trash2, X } from 'lucide-react';
import { GRAPHICS_SCENE, type GraphicsState, type LowerThird, type LowerThirdStyle } from '@snapdeck/shared/client';
import { DeckButton } from '../components/DeckButton';
import { useGraphics, type GraphicsControls } from './useGraphics';
import type { Switcher } from './useSwitcher';

const STYLES: Array<{ id: LowerThirdStyle; label: string }> = [
  { id: 'line', label: 'Line' },
  { id: 'strap', label: 'Strap' },
  { id: 'card', label: 'Card' },
];
const ACCENTS = ['#e11d48', '#f97316', '#ca8a04', '#16a34a', '#0284c7', '#7c3aed'];
const AUTO_HIDE = [0, 5, 8, 15];

/**
 * Graphics: Snapdeck's own lower thirds (written and played from here,
 * rendered in OBS by the overlay browser source) and, when the Downstream
 * Keyer plugin is in OBS, its overlay scenes as simple on/off keys.
 */
export function GraphicsPanel({ sw, compact = false }: { sw: Switcher; compact?: boolean }) {
  const gfx = useGraphics();
  const { g } = gfx;
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const live = g.lowerThirds.find((l) => l.id === g.live) ?? null;

  return (
    <div className="flex flex-col gap-5">
      <Section
        title="Lower thirds"
        right={
          live && (
            <button
              type="button"
              className="flex items-center gap-1.5 rounded-full bg-[var(--color-tally-program)] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-white"
              onClick={gfx.hide}
            >
              On air · Hide
            </button>
          )
        }
      >
        <SetupBanner gfx={gfx} />

        <ul className="flex flex-col gap-1.5">
          {g.lowerThirds.map((lt) =>
            editing === lt.id ? (
              <li key={lt.id}>
                <Editor
                  initial={lt}
                  onSave={(name, title) => {
                    gfx.update(lt.id, name, title);
                    setEditing(null);
                  }}
                  onCancel={() => setEditing(null)}
                  onDelete={() => {
                    gfx.remove(lt.id);
                    setEditing(null);
                  }}
                />
              </li>
            ) : (
              <li key={lt.id}>
                <Row lt={lt} live={g.live === lt.id} onToggle={() => gfx.toggle(lt.id)} onEdit={() => setEditing(lt.id)} />
              </li>
            ),
          )}
        </ul>

        {editing === 'new' ? (
          <div className="mt-1.5">
            <Editor
              onSave={(name, title) => {
                gfx.add(name, title);
                setEditing(null);
              }}
              onCancel={() => setEditing(null)}
            />
          </div>
        ) : (
          <button
            type="button"
            className="mt-1.5 flex h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-white/15 text-[13px] font-semibold text-zinc-400 active:bg-white/5"
            onClick={() => setEditing('new')}
          >
            <Plus size={16} strokeWidth={2.4} /> New lower third
          </button>
        )}

        {g.lowerThirds.length === 0 && editing !== 'new' && (
          <p className="mt-2 px-1 text-[12px] text-zinc-500">Add a name and title, then tap it to put it on air.</p>
        )}
      </Section>

      <Section title="Look">
        <div className="flex flex-col gap-2.5 px-1">
          <Choice label="Style">
            <Segmented
              value={g.style}
              options={STYLES.map((s) => ({ value: s.id, label: s.label }))}
              onChange={(style) => gfx.settings({ style })}
            />
          </Choice>
          <Choice label="Colour">
            <div className="flex gap-1.5" role="radiogroup" aria-label="Colour">
              {ACCENTS.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={g.accent === c}
                  aria-label={c}
                  className={`h-7 w-7 rounded-full ring-offset-2 ring-offset-zinc-950 ${g.accent === c ? 'ring-2 ring-white' : ''}`}
                  style={{ background: c }}
                  onClick={() => gfx.settings({ accent: c })}
                />
              ))}
            </div>
          </Choice>
          <Choice label="Logo">
            <LogoPicker gfx={gfx} />
          </Choice>
          <Choice label="Auto-hide">
            <Segmented
              value={g.autoHideSec}
              options={AUTO_HIDE.map((s) => ({ value: s, label: s ? `${s}s` : 'Off' }))}
              onChange={(autoHideSec) => gfx.settings({ autoHideSec })}
            />
          </Choice>
        </div>
      </Section>

      <Overlays sw={sw} compact={compact} />
    </div>
  );
}

/** Says whether OBS shows the graphics, with the one tap that fixes it when not. */
function SetupBanner({ gfx }: { gfx: GraphicsControls }) {
  const { g } = gfx;
  if (g.obs === 'ready') return null;
  const text: Record<Exclude<GraphicsState['obs'], 'ready'>, string> = {
    'no-obs': 'OBS is not connected. You can still write lower thirds now.',
    missing: 'One-time setup: add the Snapdeck graphics layer to your OBS scenes.',
    partial: `Not on ${g.missingIn.join(', ')} yet.`,
  };
  return (
    <div className="mb-2.5 flex items-center gap-3 rounded-xl border border-amber-400/25 bg-amber-400/[0.07] p-2.5">
      <p className="min-w-0 flex-1 text-[12px] leading-snug text-amber-100/90">{text[g.obs]}</p>
      {g.obs !== 'no-obs' && (
        <DeckButton
          id="gfx-setup"
          label={g.obs === 'missing' ? 'Set up in OBS' : 'Add to all'}
          accent="#f59e0b"
          shape="wide"
          className="h-[44px] w-[132px] shrink-0"
          onPress={gfx.setupObs}
        />
      )}
    </div>
  );
}

function Row({ lt, live, onToggle, onEdit }: { lt: LowerThird; live: boolean; onToggle: () => void; onEdit: () => void }) {
  return (
    <div
      className={`flex items-stretch overflow-hidden rounded-xl border transition-colors ${
        live ? 'border-[var(--color-tally-program)] bg-[var(--color-tally-program)]/15' : 'border-white/[0.07] bg-white/[0.035]'
      }`}
    >
      <button
        type="button"
        aria-pressed={live}
        className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-left active:bg-white/5"
        onClick={onToggle}
      >
        <span
          aria-hidden
          className={`h-2.5 w-2.5 shrink-0 rounded-full ${live ? 'bg-[var(--color-tally-program)] shadow-[0_0_10px_var(--color-tally-program)]' : 'bg-zinc-700'}`}
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold text-zinc-100">{lt.name}</span>
          {lt.title && <span className="block truncate text-[12px] text-zinc-400">{lt.title}</span>}
        </span>
        <span className={`shrink-0 text-[10px] font-bold uppercase tracking-[0.12em] ${live ? 'text-red-200' : 'text-zinc-600'}`}>
          {live ? 'On air' : 'Show'}
        </span>
      </button>
      <button
        type="button"
        aria-label={`Edit ${lt.name}`}
        className="flex w-11 shrink-0 items-center justify-center border-l border-white/[0.07] text-zinc-500 active:bg-white/5"
        onClick={onEdit}
      >
        <Pencil size={15} />
      </button>
    </div>
  );
}

function Editor({
  initial,
  onSave,
  onCancel,
  onDelete,
}: {
  initial?: LowerThird;
  onSave: (name: string, title: string) => void;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [title, setTitle] = useState(initial?.title ?? '');
  const valid = name.trim().length > 0;
  const submit = () => valid && onSave(name.trim(), title.trim());

  return (
    <form
      className="flex flex-col gap-2 rounded-xl border border-white/15 bg-white/[0.05] p-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {/* 16px text stops iOS from zooming into the field. */}
      <input
        autoFocus
        value={name}
        maxLength={80}
        placeholder="Name"
        aria-label="Name"
        className="h-10 rounded-lg bg-black/40 px-3 text-[16px] font-semibold text-zinc-100 outline-none placeholder:text-zinc-600 focus:ring-2 focus:ring-white/25"
        onChange={(e) => setName(e.target.value)}
      />
      <input
        value={title}
        maxLength={120}
        placeholder="Title or role (optional)"
        aria-label="Title"
        className="h-10 rounded-lg bg-black/40 px-3 text-[16px] text-zinc-200 outline-none placeholder:text-zinc-600 focus:ring-2 focus:ring-white/25"
        onChange={(e) => setTitle(e.target.value)}
      />
      <div className="flex items-center gap-2">
        {onDelete && (
          <button
            type="button"
            aria-label="Delete"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-red-300/80 active:bg-red-500/15"
            onClick={onDelete}
          >
            <Trash2 size={16} />
          </button>
        )}
        <span className="flex-1" />
        <button type="button" className="h-9 rounded-lg px-3 text-[13px] font-semibold text-zinc-400 active:bg-white/5" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="submit"
          disabled={!valid}
          className="h-9 rounded-lg bg-zinc-100 px-4 text-[13px] font-bold text-zinc-900 disabled:opacity-40"
        >
          {initial ? 'Save' : 'Add'}
        </button>
      </div>
    </form>
  );
}

/** Downstream Keyer scenes (timers, logos...) as plain on/off keys. Hidden without the plugin. */
function Overlays({ sw, compact }: { sw: Switcher; compact: boolean }) {
  const keyers = sw.obs.dsk
    .map((k) => ({ ...k, scenes: k.scenes.filter((s) => s !== GRAPHICS_SCENE) }))
    .filter((k) => k.scenes.length > 0);
  if (keyers.length === 0) return null;

  return (
    <Section title="Overlay scenes">
      <div className="flex flex-col gap-3">
        {keyers.map((k) => (
          <div key={k.name}>
            {keyers.length > 1 && <p className="mb-1.5 px-1 text-[11px] text-zinc-500">{k.name}</p>}
            <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${compact ? 3 : 2}, minmax(0, 1fr))` }}>
              {k.scenes.map((scene) => (
                <DeckButton
                  key={scene}
                  id={`dsk-${k.name}-${scene}`}
                  label={k.scene === scene ? 'On air' : 'Off'}
                  icon={<span className="max-w-full truncate px-1 text-[13px] font-bold">{scene}</span>}
                  accent="#ff3b30"
                  led={k.scene === scene}
                  shape="wide"
                  className="stack h-[56px]"
                  onPress={() => sw.dskToggle(k.name, scene)}
                />
              ))}
            </div>
          </div>
        ))}
        <p className="px-1 text-[11px] text-zinc-500">Scenes on your OBS Downstream Keyer. One shows at a time per keyer.</p>
      </div>
    </Section>
  );
}

/** Pick a logo from Photos / Files; shown on every lower third until removed. */
function LogoPicker({ gfx }: { gfx: GraphicsControls }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      await gfx.uploadLogo(file);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  return (
    <div className="flex items-center gap-1.5">
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/*" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
      {gfx.logoUrl ? (
        <>
          <button
            type="button"
            className="flex h-9 items-center rounded-lg bg-[repeating-conic-gradient(#3f3f46_0_25%,#27272a_0_50%)] bg-[length:12px_12px] px-2"
            aria-label="Change logo"
            onClick={() => input.current?.click()}
          >
            <img src={gfx.logoUrl} alt="Logo" className="h-6 max-w-[96px] object-contain" />
          </button>
          <button
            type="button"
            aria-label="Remove logo"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-zinc-500 active:bg-white/5"
            onClick={gfx.removeLogo}
          >
            <X size={16} />
          </button>
        </>
      ) : (
        <button
          type="button"
          disabled={busy}
          className="flex h-8 items-center gap-1.5 rounded-full bg-black/40 px-3 text-[12px] font-semibold text-zinc-300 disabled:opacity-50"
          onClick={() => input.current?.click()}
        >
          <ImagePlus size={14} /> {busy ? 'Uploading…' : 'Add logo'}
        </button>
      )}
    </div>
  );
}

function Choice({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-[12px] text-zinc-400">{label}</span>
      {children}
    </div>
  );
}

function Segmented<T extends string | number>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex rounded-full bg-black/40 p-0.5" role="radiogroup">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          className={`h-7 rounded-full px-2.5 text-[12px] font-semibold ${value === o.value ? 'bg-white/15 text-zinc-100' : 'text-zinc-500'}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Section({ title, right, children }: { title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex min-h-6 items-center justify-between px-1">
        <h3 className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">{title}</h3>
        {right}
      </div>
      {children}
    </section>
  );
}
