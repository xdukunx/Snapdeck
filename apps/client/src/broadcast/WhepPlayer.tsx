import { useEffect, useRef, useState } from 'react';
import { useDeck } from '../store/deck';

export type WhepState = 'connecting' | 'playing' | 'failed' | 'idle';

/** Wait for ICE gathering (non-trickle WHEP), but never longer than `ms`. */
function gatheringDone(pc: RTCPeerConnection, ms: number): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState === 'complete') {
        clearTimeout(t);
        resolve();
      }
    });
  });
}

/**
 * Tier 2: plays a WebRTC stream from go2rtc / MediaMTX via WHEP. Signaling
 * goes through the Snapdeck server (/api/whep, device-authenticated);
 * media flows peer-to-peer over the LAN or Tailscale. Reconnects on failure
 * and when the page becomes visible again; tears down while hidden.
 */
export function WhepPlayer({ onState }: { onState?: (s: WhepState, detail?: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [attempt, setAttempt] = useState(0);
  // Last failure stays on screen until video actually plays.
  const [error, setError] = useState<string | null>(null);
  const failures = useRef(0);
  const auth = useDeck((s) => s.auth);
  const deviceId = useDeck((s) => s.profile.deviceId);
  const report = useRef(onState);
  report.current = onState;

  useEffect(() => {
    if (!auth) return;
    let closed = false;
    let retry: number | undefined;
    const pc = new RTCPeerConnection({ bundlePolicy: 'max-bundle' });
    pc.addTransceiver('video', { direction: 'recvonly' });
    pc.addTransceiver('audio', { direction: 'recvonly' });

    pc.ontrack = (e) => {
      const v = video.current;
      if (!v) return;
      // Ask the jitter buffer for the lowest latency where supported.
      try {
        (e.receiver as RTCRtpReceiver & { jitterBufferTarget?: number }).jitterBufferTarget = 0;
      } catch {
        // not supported
      }
      if (!v.srcObject) v.srcObject = e.streams[0] ?? new MediaStream([e.track]);
      void v.play().catch(() => {});
    };

    const fail = (detail: string) => {
      if (closed) return;
      report.current?.('failed', detail);
      setError(detail);
      // 3 s, 6 s, 12 s ... capped at 30 s.
      const delay = Math.min(30_000, 3000 * 2 ** failures.current++);
      retry = window.setTimeout(() => setAttempt((a) => a + 1), delay);
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        failures.current = 0;
        setError(null);
        report.current?.('playing');
      }
      if (pc.connectionState === 'failed') fail('Media connection failed (check UDP 8555 / ICE candidates)');
    };

    (async () => {
      report.current?.('connecting');
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await gatheringDone(pc, 1500);
        const res = await fetch('/api/whep', {
          method: 'POST',
          headers: {
            'content-type': 'application/sdp',
            authorization: `Bearer ${auth.token}`,
            'x-snapdeck-device': deviceId,
          },
          body: pc.localDescription!.sdp,
        });
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string; hint?: string };
          return fail(err.hint ?? err.error ?? `WHEP ${res.status}`);
        }
        const answer = await res.text();
        if (closed) return;
        await pc.setRemoteDescription({ type: 'answer', sdp: answer });
      } catch (err) {
        fail(err instanceof Error ? err.message : 'WHEP failed');
      }
    })();

    const onVis = () => {
      if (document.visibilityState === 'visible' && pc.connectionState !== 'connected') {
        failures.current = 0;
        setAttempt((a) => a + 1);
      }
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      closed = true;
      clearTimeout(retry);
      document.removeEventListener('visibilitychange', onVis);
      pc.close();
      if (video.current) video.current.srcObject = null;
      report.current?.('idle');
    };
  }, [auth, deviceId, attempt]);

  return (
    <>
      <video ref={video} className="absolute inset-0 h-full w-full bg-black object-contain" autoPlay playsInline muted disablePictureInPicture />
      {error && (
        <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 px-6 text-center">
          <div className="text-sm font-medium text-zinc-300">Live preview unavailable</div>
          <div className="mt-1 text-xs text-zinc-500">{error} · retrying</div>
        </div>
      )}
    </>
  );
}
