import { useState } from 'react';
import { DeckGrid } from './components/DeckGrid';
import { Header } from './components/Header';
import { PairScreen } from './components/PairScreen';
import { SettingsSheet } from './components/SettingsSheet';
import { Toast } from './components/Toast';
import { PhoneBroadcast } from './layouts/PhoneBroadcast';
import { TabletConsole } from './layouts/TabletConsole';
import { effectiveMode, useDeck } from './store/deck';

export function App() {
  const auth = useDeck((s) => s.auth);
  const view = useDeck((s) => s.view);
  const profile = useDeck((s) => s.profile);
  const [settingsOpen, setSettingsOpen] = useState(false);

  if (!auth) return <PairScreen />;

  const mode = effectiveMode(profile, view?.mode);
  const page = view?.decks.pages[mode];

  let body;
  if (!view || !page) {
    body = <div className="grid h-full place-items-center text-sm text-zinc-500">Connecting to your PC…</div>;
  } else if (mode === 'broadcast') {
    body = profile.role === 'tablet' ? <TabletConsole page={page} /> : <PhoneBroadcast page={page} />;
  } else {
    body = <DeckGrid page={page} columns={page.columns[profile.role]} />;
  }

  return (
    <div className="app-shell">
      <Header mode={mode} onOpenSettings={() => setSettingsOpen(true)} />
      <main className="min-h-0 flex-1">{body}</main>
      <Toast />
      {settingsOpen && <SettingsSheet onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}
