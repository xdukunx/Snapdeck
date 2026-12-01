/**
 * Browser entry point: types, constants and the optimistic reducer, without
 * the zod schemas (only the server validates incoming messages).
 */
export type { Action, ActionType } from './actions';
export type { DeckButton, DeckConfig, DeckPage, Led, Readout } from './deck';
export type * from './state';
export type {
  ActionAckMsg,
  ClientMessage,
  ErrorMsg,
  HelloMsg,
  NoticeMsg,
  PairErrorResponse,
  PairRequest,
  PairResponse,
  PongMsg,
  ServerMessage,
  StatePatchMsg,
  StateSnapshotMsg,
} from './protocol';
export * from './constants';
export { applyOptimistic, dbToFader, faderToDb } from './optimistic';
