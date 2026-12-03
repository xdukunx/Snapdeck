import { z } from 'zod';

const name = z.string().min(1).max(256);

/**
 * Every button press resolves to one Action. Actions only run on the server;
 * the client may predict their effect (see applyOptimistic).
 */
export const ActionSchema = z.discriminatedUnion('type', [
  // ---- system ----
  z.object({ type: z.literal('system.volume.step'), delta: z.number().min(-100).max(100) }),
  z.object({ type: z.literal('system.volume.set'), value: z.number().min(0).max(100) }),
  z.object({ type: z.literal('system.mute.toggle') }),
  z.object({ type: z.literal('system.desktop.switch'), direction: z.enum(['next', 'prev']) }),
  z.object({
    type: z.literal('system.window.snap'),
    position: z.enum(['left', 'right', 'maximize', 'minimize', 'restore']),
  }),
  z.object({ type: z.literal('system.window.layout'), layout: z.string().min(1).max(40) }),
  z.object({ type: z.literal('system.app.launch'), app: z.string().min(1).max(64) }),
  z.object({ type: z.literal('system.hotkey'), keys: z.array(z.string().min(1).max(20)).min(1).max(6) }),

  // ---- deck ----
  z.object({ type: z.literal('deck.mode.set'), mode: z.enum(['system', 'broadcast']) }),
  z.object({ type: z.literal('deck.autoSwitchLock.toggle') }),

  // ---- OBS ----
  /** Studio Mode: put the scene on Preview. Otherwise: switch Program. */
  z.object({ type: z.literal('obs.scene.select'), scene: name }),
  /** Always switch Program directly. */
  z.object({ type: z.literal('obs.scene.program'), scene: name }),
  /** Preview -> Program with a hard cut, whatever transition is selected. */
  z.object({ type: z.literal('obs.transition.cut') }),
  /** Preview -> Program with the selected transition (Fade, Stinger...). */
  z.object({ type: z.literal('obs.transition.auto') }),
  /** Pick the transition AUTO uses (an OBS transition name). */
  z.object({ type: z.literal('obs.transition.select'), name }),
  /** Set the shared OBS transition duration (the "rate"). */
  z.object({ type: z.literal('obs.transition.duration'), ms: z.number().int().min(50).max(20000) }),
  /** Studio Mode T-bar. Send release:false while dragging, release:true on let-go. */
  z.object({ type: z.literal('obs.tbar'), position: z.number().min(0).max(1), release: z.boolean().default(true) }),
  /** Fade Program to black, or back from black. */
  z.object({ type: z.literal('obs.ftb.toggle') }),
  // ---- graphics: Snapdeck lower thirds (edited and played from the deck) ----
  z.object({ type: z.literal('gfx.lt.add'), name: z.string().trim().min(1).max(80), title: z.string().trim().max(120) }),
  z.object({
    type: z.literal('gfx.lt.update'),
    id: z.string().min(1).max(40),
    name: z.string().trim().min(1).max(80),
    title: z.string().trim().max(120),
  }),
  z.object({ type: z.literal('gfx.lt.remove'), id: z.string().min(1).max(40) }),
  /** Show this lower third (replacing any other), or hide it if it is the one on air. */
  z.object({ type: z.literal('gfx.lt.toggle'), id: z.string().min(1).max(40) }),
  z.object({ type: z.literal('gfx.lt.hide') }),
  z.object({
    type: z.literal('gfx.settings'),
    autoHideSec: z.number().int().min(0).max(120).optional(),
    style: z.enum(['line', 'strap', 'card']).optional(),
    accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  }),
  /** Remove the logo (uploads go through POST /api/graphics/logo). */
  z.object({ type: z.literal('gfx.logo.remove') }),
  /** Create the overlay scene + browser source in OBS and put it on top of every scene. */
  z.object({ type: z.literal('gfx.setupObs') }),

  // ---- graphics: Downstream Keyer plugin ----
  /** Key a scene over Program on a DSK ('' = clear). Adds it to the keyer if needed. */
  z.object({ type: z.literal('obs.dsk.select'), dsk: name, scene: z.string().max(256) }),
  /** Show the scene on the DSK, or clear it if it is already showing. */
  z.object({ type: z.literal('obs.dsk.toggle'), dsk: name, scene: name }),
  /** Add a scene to a keyer's list without showing it. */
  z.object({ type: z.literal('obs.dsk.add'), dsk: name, scene: name }),
  z.object({ type: z.literal('obs.dsk.tie'), dsk: name, tie: z.boolean() }),


  z.object({ type: z.literal('obs.studioMode.toggle') }),
  z.object({ type: z.literal('obs.stream.toggle') }),
  z.object({ type: z.literal('obs.record.toggle') }),
  z.object({ type: z.literal('obs.replay.toggle') }),
  z.object({ type: z.literal('obs.replay.save') }),
  z.object({ type: z.literal('obs.input.mute.toggle'), input: name }),
  z.object({ type: z.literal('obs.input.volume.set'), input: name, db: z.number().min(-100).max(26) }),

  z.object({ type: z.literal('noop') }),
]);

export type Action = z.infer<typeof ActionSchema>;
export type ActionType = Action['type'];
