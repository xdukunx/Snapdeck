import { useCallback, useEffect, useRef, useState } from 'react';
import { Delete } from 'lucide-react';
import { requestPairing } from '../net/pair';
import { useDeck } from '../store/deck';

const LENGTH = 6;
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'];

/**
 * Shown until this device has a token. iOS gives the Home Screen app its own
 * storage, separate from Safari, so the installed app usually lands here once:
 * type the six digits shown in the server terminal (or on /host).
 */
export function PairScreen() {
  const profile = useDeck((s) => s.profile);
  const updateProfile = useDeck((s) => s.updateProfile);
  const setAuth = useDeck((s) => s.setAuth);
  const lastToast = useDeck((s) => s.toast);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(profile.deviceName);
  const autoTried = useRef(false);

  const submit = useCallback(
    async (value: string) => {
      setBusy(true);
      setError(null);
      const deviceName = name.trim() || profile.deviceName;
      if (deviceName !== profile.deviceName) updateProfile({ deviceName });
      const r = await requestPairing({ code: value, deviceId: profile.deviceId, deviceName, role: profile.role });
      setBusy(false);
      if (r.ok) {
        setAuth({ token: r.data.token, serverName: r.data.serverName });
      } else {
        setError(r.message);
        setCode('');
      }
    },
    [name, profile, setAuth, updateProfile],
  );

  // QR codes open /?pair=123456: pair straight away and clean the URL.
  useEffect(() => {
    if (autoTried.current) return;
    autoTried.current = true;
    const params = new URLSearchParams(location.search);
    const fromUrl = params.get('pair');
    if (fromUrl && /^\d{6}$/.test(fromUrl)) {
      params.delete('pair');
      history.replaceState(null, '', `${location.pathname}${params.size ? `?${params}` : ''}`);
      setCode(fromUrl);
      void submit(fromUrl);
    }
  }, [submit]);

  const tap = (k: string) => {
    if (busy || !k) return;
    if (k === '⌫') return setCode(code.slice(0, -1));
    if (code.length >= LENGTH) return;
    const next = code + k;
    setCode(next);
    if (next.length === LENGTH) void submit(next);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.activeElement instanceof HTMLInputElement) return;
      if (/^\d$/.test(e.key)) tap(e.key);
      else if (e.key === 'Backspace') tap('⌫');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone;

  return (
    <div className="app-shell items-center justify-center overflow-y-auto">
      <div className="flex w-full max-w-sm flex-col items-center gap-6 px-6 py-8">
        <div className="text-center">
          <h1 className="text-xl font-semibold">Pair with your PC</h1>
          <p className="mt-1 text-sm text-zinc-400">Enter the 6-digit code shown in the Snapdeck server window.</p>
          {lastToast && <p className="mt-2 text-sm text-amber-400">{lastToast.text}</p>}
        </div>

        <div className="flex gap-2" aria-label="Pairing code" aria-live="polite">
          {Array.from({ length: LENGTH }, (_, i) => (
            <div
              key={i}
              className={`lcd grid h-14 w-11 place-items-center rounded-xl font-mono text-2xl text-sky-200 ${
                i === code.length && !busy ? 'ring-1 ring-sky-400/70' : ''
              }`}
            >
              {code[i] ?? ''}
            </div>
          ))}
        </div>

        <p className="h-5 text-sm text-red-400" role="alert">
          {busy ? <span className="text-zinc-400">Pairing…</span> : error}
        </p>

        <div className="grid w-full grid-cols-3 gap-2.5">
          {KEYS.map((k, i) =>
            k ? (
              <PadKey key={i} k={k} disabled={busy} onPress={() => tap(k)} />
            ) : (
              <span key={i} />
            ),
          )}
        </div>

        <label className="flex w-full flex-col gap-1 text-sm text-zinc-400">
          Device name
          <input
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
            className="rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-base text-zinc-100 outline-none focus:border-sky-500"
          />
        </label>

        {!standalone && (
          <p className="text-center text-xs text-zinc-500">
            Tip: Share → Add to Home Screen for a full-screen deck. The installed app asks for a code once, because iOS keeps its
            storage separate from Safari.
          </p>
        )}
      </div>
    </div>
  );
}

function PadKey({ k, disabled, onPress }: { k: string; disabled: boolean; onPress: () => void }) {
  const [down, setDown] = useState(false);
  return (
    <div className="keywell is-wide h-16">
      <button
        type="button"
        aria-label={k === '⌫' ? 'Delete' : k}
        className="keycap"
        data-pressed={down}
        disabled={disabled}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          setDown(true);
          onPress();
        }}
        onPointerUp={() => setDown(false)}
        onPointerCancel={() => setDown(false)}
        onPointerLeave={() => setDown(false)}
      >
        {k === '⌫' ? <Delete className="h-6 w-6" strokeWidth={2.25} /> : <span className="text-2xl font-semibold">{k}</span>}
      </button>
    </div>
  );
}
