import {
  AppWindow,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Clapperboard,
  Eye,
  Folder,
  Gauge,
  Globe,
  Keyboard,
  Layers,
  LayoutGrid,
  Lock,
  LockOpen,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Minus,
  Monitor,
  PanelLeft,
  PanelRight,
  Plus,
  Power,
  Scissors,
  Settings2,
  SlidersHorizontal,
  SquareTerminal,
  Timer,
  Video,
  Volume,
  Volume1,
  Volume2,
  VolumeX,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import type { SVGProps } from 'react';

/**
 * Icons a deck key can name in config/decks.json. Only these are bundled, so
 * lucide-react stays tree-shaken: add an import and an entry here to use more.
 */
const LUCIDE: Record<string, LucideIcon> = {
  'app-window': AppWindow,
  'chevron-left': ChevronLeft,
  'chevron-right': ChevronRight,
  'chevrons-left': ChevronsLeft,
  'chevrons-right': ChevronsRight,
  clapperboard: Clapperboard,
  eye: Eye,
  folder: Folder,
  gauge: Gauge,
  globe: Globe,
  keyboard: Keyboard,
  layers: Layers,
  'layout-grid': LayoutGrid,
  lock: Lock,
  'lock-open': LockOpen,
  'maximize-2': Maximize2,
  mic: Mic,
  'mic-off': MicOff,
  'minimize-2': Minimize2,
  minus: Minus,
  monitor: Monitor,
  'panel-left': PanelLeft,
  'panel-right': PanelRight,
  plus: Plus,
  power: Power,
  scissors: Scissors,
  'settings-2': Settings2,
  'sliders-horizontal': SlidersHorizontal,
  'square-terminal': SquareTerminal,
  timer: Timer,
  video: Video,
  volume: Volume,
  'volume-1': Volume1,
  'volume-2': Volume2,
  'volume-x': VolumeX,
  wrench: Wrench,
};

type Glyph = (p: SVGProps<SVGSVGElement>) => React.JSX.Element;

const base = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2.25,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

/** Broadcast glyphs drawn for Snapdeck (prefix "sd:" in decks.json). */
const CUSTOM: Record<string, Glyph> = {
  // Hard cut: two frames with a slash between them.
  cut: (p) => (
    <svg {...base} {...p}>
      <rect x="2.5" y="6" width="7" height="12" rx="1.5" />
      <rect x="14.5" y="6" width="7" height="12" rx="1.5" />
      <path d="M13 3.5 11 20.5" />
    </svg>
  ),
  // Auto transition: two frames crossfading.
  auto: (p) => (
    <svg {...base} {...p}>
      <rect x="2.5" y="4.5" width="11" height="9" rx="1.5" />
      <rect x="10.5" y="10.5" width="11" height="9" rx="1.5" fill="currentColor" fillOpacity="0.25" />
      <path d="M6 18h3M18 6h-3" />
    </svg>
  ),
  // Live stream: dot with radiating waves.
  broadcast: (p) => (
    <svg {...base} {...p}>
      <circle cx="12" cy="12" r="2" fill="currentColor" />
      <path d="M8.2 15.8a5.4 5.4 0 0 1 0-7.6M15.8 8.2a5.4 5.4 0 0 1 0 7.6" />
      <path d="M5.1 18.9a9.8 9.8 0 0 1 0-13.8M18.9 5.1a9.8 9.8 0 0 1 0 13.8" />
    </svg>
  ),
  // Record: filled dot inside a ring.
  record: (p) => (
    <svg {...base} {...p}>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="4.5" fill="currentColor" stroke="none" />
    </svg>
  ),
  // Replay buffer: circular arrow around a frame.
  replay: (p) => (
    <svg {...base} {...p}>
      <path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1" />
      <path d="M3 3.5v4.2h4.2" />
      <path d="m10.5 9 4 3-4 3z" fill="currentColor" />
    </svg>
  ),
  // Studio mode: preview and program monitors side by side.
  studio: (p) => (
    <svg {...base} {...p}>
      <rect x="1.5" y="6" width="9.5" height="8" rx="1.2" />
      <rect x="13" y="6" width="9.5" height="8" rx="1.2" />
      <path d="M6.25 17.5v1.5M17.75 17.5v1.5M4 19h4.5M15.5 19h4.5" />
    </svg>
  ),
};

export function KeyIcon({ name, className = '' }: { name?: string; className?: string }) {
  if (!name) return null;
  if (name.startsWith('sd:')) {
    const G = CUSTOM[name.slice(3)];
    if (G)
      return (
        <span className={`key-icon ${className}`}>
          <G aria-hidden />
        </span>
      );
  }
  const L = LUCIDE[name];
  if (L)
    return (
      <span className={`key-icon ${className}`}>
        <L aria-hidden strokeWidth={2.25} absoluteStrokeWidth={false} />
      </span>
    );
  // Emoji or short text.
  return <span className={`key-icon is-text ${className}`}>{name}</span>;
}

export { CUSTOM as customGlyphs };
