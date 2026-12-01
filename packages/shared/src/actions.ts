import { z } from 'zod';

/**
 * Every button press resolves to one Action. Actions only run on the server;
 * the client may predict their effect (see applyOptimistic).
 */
export const ActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('system.volume.step'), delta: z.number().min(-100).max(100) }),
  z.object({ type: z.literal('system.volume.set'), value: z.number().min(0).max(100) }),
  z.object({ type: z.literal('system.mute.toggle') }),
  z.object({ type: z.literal('system.desktop.switch'), direction: z.enum(['next', 'prev']) }),
  z.object({
    type: z.literal('system.window.snap'),
    position: z.enum(['left', 'right', 'maximize', 'minimize', 'restore']),
  }),
  z.object({ type: z.literal('system.window.layout'), layout: z.string().min(1) }),
  z.object({ type: z.literal('system.app.launch'), app: z.string().min(1) }),
  z.object({ type: z.literal('system.hotkey'), keys: z.array(z.string().min(1)).min(1) }),
  z.object({ type: z.literal('deck.mode.set'), mode: z.enum(['system', 'broadcast']) }),
  z.object({ type: z.literal('deck.autoSwitchLock.toggle') }),
  z.object({ type: z.literal('noop') }),
]);

export type Action = z.infer<typeof ActionSchema>;
export type ActionType = Action['type'];
