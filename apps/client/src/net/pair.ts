import type { PairErrorResponse, PairRequest, PairResponse } from '@snapdeck/shared/client';

export type PairOutcome = { ok: true; data: PairResponse } | { ok: false; message: string };

export async function requestPairing(req: PairRequest): Promise<PairOutcome> {
  let res: Response;
  try {
    res = await fetch('/api/pair', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(req),
    });
  } catch {
    return { ok: false, message: 'Cannot reach the Snapdeck server.' };
  }
  if (res.ok) return { ok: true, data: (await res.json()) as PairResponse };
  const err = (await res.json().catch(() => ({ error: 'bad_request' }))) as PairErrorResponse;
  switch (err.error) {
    case 'invalid_code':
      return { ok: false, message: 'Wrong or expired code. Check the server terminal.' };
    case 'too_many_attempts':
      return { ok: false, message: `Too many tries. Wait ${err.retryAfterSec ?? 60} s.` };
    default:
      return { ok: false, message: 'Pairing failed.' };
  }
}
