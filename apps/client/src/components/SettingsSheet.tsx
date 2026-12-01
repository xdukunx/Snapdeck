import { useEffect, useState } from 'react';
import type { DeviceRole } from '@snapdeck/shared/client';
import { onWakeLockChange, type WakeLockStatus } from '../device/wakeLock';
import { useDeck } from '../store/deck';

const WAKE_TEXT: Record<WakeLockStatus, string> = {
  active: 'On: screen stays awake',
  released: 'Off (re-requested on next tap)',
  unsupported: 'Not supported on this iOS version',
  insecure: 'Needs HTTPS',
  error: 'Blocked until the next tap',
};

export function SettingsSheet({ onClose }: { onClose: () => void }) {
  const profile = useDeck((s) => s.profile);
  const updateProfile = useDeck((s) => s.updateProfile);
  const setAuth = useDeck((s) => s.setAuth);
  const hydrateMs = useDeck((s) => s.hydrateMs);
  const rtt = useDeck((s) => s.rttMs);
  const devices = useDeck((s) => s.view?.devices ?? []);
  const server = useDeck((s) => s.view?.server);
  const [name, setName] = useState(profile.deviceName);
  const [wake, setWake] = useState<WakeLockStatus>('released');

  useEffect(() => onWakeLockChange(setWake), []);

  const saveName = () => {
    const n = name.trim();
    if (n && n !== profile.deviceName) updateProfile({ deviceName: n });
  };

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 sm:items-center" onPointerDown={onClose}>
      <div
        role="dialog"
        aria-label="Settings"
        className="w-full max-w-md rounded-t-3xl border border-white/10 bg-[#121419]/95 p-5 backdrop-blur-xl sm:rounded-3xl"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 20px)' }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold">This device</h2>
          <button type="button" className="rounded-full px-3 py-1 text-sm text-zinc-400" onClick={onClose}>
            Done
          </button>
        </div>

        <label className="mb-3 flex flex-col gap-1 text-sm text-zinc-400">
          Name
          <input
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
            onBlur={saveName}
            onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget.blur(), saveName())}
            className="rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-base text-zinc-100 outline-none focus:border-sky-500"
          />
        </label>

        <div className="mb-4 flex flex-col gap-1 text-sm text-zinc-400">
          Layout
          <div className="grid grid-cols-2 gap-2">
            {(['phone', 'tablet'] as DeviceRole[]).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => updateProfile({ role: r })}
                className={`rounded-xl border px-3 py-2.5 text-sm ${
                  profile.role === r ? 'border-sky-500 text-zinc-100' : 'border-white/10 text-zinc-400'
                }`}
              >
                {r === 'phone' ? 'Phone · dense deck' : 'Tablet · console'}
              </button>
            ))}
          </div>
        </div>

        <dl className="mb-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          <dt className="text-zinc-500">Wake lock</dt>
          <dd className="text-zinc-300">{WAKE_TEXT[wake]}</dd>
          <dt className="text-zinc-500">Load → live</dt>
          <dd className="font-mono text-zinc-300">{hydrateMs !== null ? `${hydrateMs} ms` : '—'}</dd>
          <dt className="text-zinc-500">Round trip</dt>
          <dd className="font-mono text-zinc-300">{rtt !== null ? `${rtt} ms` : '—'}</dd>
          <dt className="text-zinc-500">Connected</dt>
          <dd className="text-zinc-300">{devices.map((d) => d.deviceName).join(', ') || '—'}</dd>
          <dt className="text-zinc-500">Server</dt>
          <dd className="text-zinc-300">{server ? `${server.name} v${server.version}` : '—'}</dd>
        </dl>

        <button
          type="button"
          className="w-full rounded-xl border border-red-900/60 px-3 py-2.5 text-sm text-red-400"
          onClick={() => {
            if (confirm('Unpair this device? You will need a new code to connect again.')) {
              setAuth(null);
              onClose();
            }
          }}
        >
          Unpair this device
        </button>
      </div>
    </div>
  );
}
