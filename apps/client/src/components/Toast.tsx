import { useEffect, useState } from 'react';
import { useDeck } from '../store/deck';

export function Toast() {
  const toast = useDeck((s) => s.toast);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!toast) return;
    setVisible(true);
    const t = setTimeout(() => setVisible(false), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  if (!toast || !visible) return null;
  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-0 z-50 flex justify-center px-4"
      style={{ bottom: 'calc(env(safe-area-inset-bottom) + 16px)' }}
    >
      <div className="max-w-md rounded-xl glass border-white/10 px-4 py-2.5 text-sm text-zinc-200 shadow-lg backdrop-blur">
        {toast.text}
      </div>
    </div>
  );
}
