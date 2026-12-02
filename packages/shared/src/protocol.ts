import { z } from 'zod';
import { ActionSchema } from './actions';
import type { AppState, StatePatch } from './state';

export { CloseCode, HeartbeatMs, PROTOCOL_VERSION } from './constants';

// ---------- client -> server ----------

export const HelloSchema = z.object({
  type: z.literal('HELLO'),
  protocol: z.number().int(),
  token: z.string().min(16).max(128),
  deviceId: z.string().min(8).max(64),
  deviceName: z.string().min(1).max(40),
  role: z.enum(['phone', 'tablet']),
  /** Last seq the client rendered, for diagnostics. */
  lastSeq: z.number().int().nonnegative().optional(),
});

export const ActionMsgSchema = z.object({
  type: z.literal('ACTION'),
  /** Client-generated id, echoed in ACTION_ACK. */
  id: z.string().min(1).max(64),
  action: ActionSchema,
});

export const PingSchema = z.object({ type: z.literal('PING'), t: z.number() });

/** Start Tier 1 preview frames (OBS screenshots) for this socket. */
export const PreviewSubscribeSchema = z.object({
  type: z.literal('PREVIEW_SUBSCRIBE'),
  /** Program/Preview frames per second. */
  fps: z.number().min(0.5).max(10).default(4),
  /** Width of Program/Preview frames in px; scene thumbnails use half. */
  width: z.number().int().min(160).max(1280).default(640),
  /** Also cycle through scene thumbnails. */
  scenes: z.boolean().default(true),
  /** Program/Preview frames too (off when they come from Live HD video). */
  main: z.boolean().default(true),
});

export const PreviewUnsubscribeSchema = z.object({ type: z.literal('PREVIEW_UNSUBSCRIBE') });

export const ClientMessageSchema = z.discriminatedUnion('type', [
  HelloSchema,
  ActionMsgSchema,
  PingSchema,
  PreviewSubscribeSchema,
  PreviewUnsubscribeSchema,
]);

export type HelloMsg = z.infer<typeof HelloSchema>;
export type ActionMsg = z.infer<typeof ActionMsgSchema>;
export type PingMsg = z.infer<typeof PingSchema>;
export type PreviewSubscribeMsg = z.input<typeof PreviewSubscribeSchema>;
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

// ---------- server -> client ----------

export interface StateSnapshotMsg {
  type: 'STATE_SNAPSHOT';
  seq: number;
  state: AppState;
  serverTime: number;
}

export interface StatePatchMsg {
  type: 'STATE_PATCH';
  seq: number;
  patch: StatePatch;
}

export interface ActionAckMsg {
  type: 'ACTION_ACK';
  id: string;
  ok: boolean;
  error?: string;
}

export interface PongMsg {
  type: 'PONG';
  t: number;
  serverTime: number;
}

export interface ErrorMsg {
  type: 'ERROR';
  code: 'unauthorized' | 'bad_message' | 'protocol_mismatch';
  message: string;
}

/** Something the user should see as a toast (config reloaded, OBS lost, ...). */
export interface NoticeMsg {
  type: 'NOTICE';
  level: 'info' | 'warn' | 'error';
  text: string;
}

/** One Tier 1 preview image. */
export interface PreviewFrameMsg {
  type: 'PREVIEW_FRAME';
  slot: 'program' | 'preview' | 'scene';
  scene: string;
  /** data:image/jpeg;base64,... */
  image: string;
  t: number;
}

export type ServerMessage =
  | StateSnapshotMsg
  | StatePatchMsg
  | ActionAckMsg
  | PongMsg
  | ErrorMsg
  | NoticeMsg
  | PreviewFrameMsg;

// ---------- HTTP API ----------

export const PairRequestSchema = z.object({
  code: z.string().regex(/^\d{6}$/),
  deviceId: z.string().min(8).max(64),
  deviceName: z.string().min(1).max(40),
  role: z.enum(['phone', 'tablet']),
});
export type PairRequest = z.infer<typeof PairRequestSchema>;

export interface PairResponse {
  token: string;
  serverName: string;
}

export interface PairErrorResponse {
  error: 'invalid_code' | 'too_many_attempts' | 'bad_request';
  retryAfterSec?: number;
}
