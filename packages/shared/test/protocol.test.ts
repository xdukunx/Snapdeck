import { describe, expect, it } from 'vitest';
import { ClientMessageSchema, PairRequestSchema, applyOptimistic, type AppState } from '../src';

const base = {
  mode: 'system',
  autoSwitchLock: false,
  system: { volume: 50, muted: true, activeWindow: null, adapter: 'mock' },
} as unknown as AppState;

describe('ClientMessageSchema', () => {
  it('accepts a valid ACTION', () => {
    const r = ClientMessageSchema.safeParse({
      type: 'ACTION',
      id: 'a1',
      action: { type: 'system.volume.step', delta: 5 },
    });
    expect(r.success).toBe(true);
  });

  it('rejects unknown action types', () => {
    const r = ClientMessageSchema.safeParse({ type: 'ACTION', id: 'a1', action: { type: 'rm.rf' } });
    expect(r.success).toBe(false);
  });

  it('rejects out-of-range volume', () => {
    const r = ClientMessageSchema.safeParse({
      type: 'ACTION',
      id: 'a1',
      action: { type: 'system.volume.set', value: 140 },
    });
    expect(r.success).toBe(false);
  });
});

describe('PairRequestSchema', () => {
  it('requires exactly six digits', () => {
    const ok = { deviceId: 'device-123', deviceName: 'iPhone', role: 'phone' };
    expect(PairRequestSchema.safeParse({ ...ok, code: '123456' }).success).toBe(true);
    expect(PairRequestSchema.safeParse({ ...ok, code: '12345' }).success).toBe(false);
    expect(PairRequestSchema.safeParse({ ...ok, code: '12a456' }).success).toBe(false);
  });
});

describe('applyOptimistic', () => {
  it('clamps volume steps and unmutes', () => {
    const s = applyOptimistic(base, { type: 'system.volume.step', delta: 80 });
    expect(s.system.volume).toBe(100);
    expect(s.system.muted).toBe(false);
  });

  it('toggles mute', () => {
    expect(applyOptimistic(base, { type: 'system.mute.toggle' }).system.muted).toBe(false);
  });

  it('returns the same object for actions with no state effect', () => {
    expect(applyOptimistic(base, { type: 'system.desktop.switch', direction: 'next' })).toBe(base);
  });
});
