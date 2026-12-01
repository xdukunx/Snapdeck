// Runtime constants with no zod dependency, so the client bundle stays small.

export const PROTOCOL_VERSION = 1;

/** WebSocket close codes used by the server. */
export const CloseCode = {
  Unauthorized: 4001,
  BadMessage: 4002,
  Replaced: 4003,
  ProtocolMismatch: 4004,
} as const;

export const HeartbeatMs = {
  /** Client sends PING this often while visible. */
  interval: 2000,
  /** No message for this long means the link is dead. */
  timeout: 5000,
  /** After returning to the foreground, wait this long for PONG before reconnecting. */
  wakeProbe: 600,
} as const;
