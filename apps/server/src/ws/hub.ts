import type { FastifyBaseLogger } from 'fastify';
import type { WebSocket } from 'ws';
import {
  ClientMessageSchema,
  CloseCode,
  PROTOCOL_VERSION,
  type ActionAckMsg,
  type ConnectedDevice,
  type HelloMsg,
  type ServerMessage,
} from '@snapdeck/shared';
import { runAction } from '../actions';
import type { Graphics } from '../graphics/graphics';
import type { OSAdapter } from '../adapters/os';
import type { ObsBridge } from '../obs/bridge';
import type { PreviewService } from '../obs/preview';
import type { Pairing } from '../pairing/pairing';
import type { PatchEvent, Store } from '../state/store';

/** Close sockets that have not sent HELLO within this window. */
const HELLO_TIMEOUT_MS = 3000;
/** Transport-level ping to drop sockets whose peer vanished (e.g. phone slept). */
const LIVENESS_INTERVAL_MS = 15_000;

interface Client {
  socket: WebSocket;
  device: ConnectedDevice | null;
  alive: boolean;
  /** Cancels this socket's preview subscription. */
  unpreview?: () => void;
}

export class Hub {
  #clients = new Set<Client>();
  #liveness: NodeJS.Timeout;

  constructor(
    private readonly ctx: {
      store: Store;
      pairing: Pairing;
      os: OSAdapter;
      obs?: ObsBridge;
      graphics?: Graphics;
      preview?: PreviewService;
      log: FastifyBaseLogger;
    },
  ) {
    ctx.store.on('patch', (e) => this.#broadcastPatch(e));
    this.#liveness = setInterval(() => this.#checkLiveness(), LIVENESS_INTERVAL_MS);
    this.#liveness.unref();
  }

  get size(): number {
    return this.#clients.size;
  }

  accept(socket: WebSocket, ip: string): void {
    const client: Client = { socket, device: null, alive: true };
    this.#clients.add(client);

    const helloTimer = setTimeout(() => {
      if (!client.device) socket.close(CloseCode.Unauthorized, 'HELLO timeout');
    }, HELLO_TIMEOUT_MS);

    socket.on('pong', () => {
      client.alive = true;
    });

    socket.on('message', (data, isBinary) => {
      client.alive = true;
      if (isBinary) return socket.close(CloseCode.BadMessage, 'binary not supported');
      let json: unknown;
      try {
        json = JSON.parse(data.toString());
      } catch {
        return socket.close(CloseCode.BadMessage, 'invalid JSON');
      }
      const parsed = ClientMessageSchema.safeParse(json);
      if (!parsed.success) {
        this.#send(client, { type: 'ERROR', code: 'bad_message', message: parsed.error.issues[0]?.message ?? 'bad message' });
        return;
      }
      const msg = parsed.data;

      if (msg.type === 'PING') {
        this.#send(client, { type: 'PONG', t: msg.t, serverTime: Date.now() });
        return;
      }
      if (msg.type === 'HELLO') {
        clearTimeout(helloTimer);
        this.#hello(client, msg, ip);
        return;
      }
      if (!client.device) {
        socket.close(CloseCode.Unauthorized, 'HELLO first');
        return;
      }
      if (msg.type === 'PREVIEW_SUBSCRIBE') {
        client.unpreview?.();
        client.unpreview = this.ctx.preview?.subscribe(
          { send: (f) => socket.readyState === socket.OPEN && socket.send(f), buffered: () => socket.bufferedAmount },
          { fps: msg.fps, width: msg.width, scenes: msg.scenes, main: msg.main },
        );
        return;
      }
      if (msg.type === 'PREVIEW_UNSUBSCRIBE') {
        client.unpreview?.();
        client.unpreview = undefined;
        return;
      }
      void this.#action(client, msg.id, msg.action);
    });

    socket.on('close', () => {
      clearTimeout(helloTimer);
      client.unpreview?.();
      this.#clients.delete(client);
      if (client.device) this.#removeDevice(client.device.deviceId, client);
    });

    socket.on('error', (err) => this.ctx.log.warn({ err }, 'websocket error'));
  }

  /** Toast on every paired deck. */
  notice(level: 'info' | 'warn' | 'error', text: string): void {
    const frame = JSON.stringify({ type: 'NOTICE', level, text } satisfies ServerMessage);
    for (const c of this.#clients) {
      if (c.device && c.socket.readyState === c.socket.OPEN) c.socket.send(frame);
    }
  }

  close(): void {
    clearInterval(this.#liveness);
    for (const c of this.#clients) c.socket.terminate();
    this.#clients.clear();
  }

  #hello(client: Client, msg: HelloMsg, ip: string): void {
    const { store, pairing, log } = this.ctx;
    if (msg.protocol !== PROTOCOL_VERSION) {
      this.#send(client, { type: 'ERROR', code: 'protocol_mismatch', message: `server speaks protocol ${PROTOCOL_VERSION}` });
      client.socket.close(CloseCode.ProtocolMismatch, 'protocol mismatch');
      return;
    }
    const paired = pairing.verify(msg.deviceId, msg.token);
    if (!paired) {
      this.#send(client, { type: 'ERROR', code: 'unauthorized', message: 'device is not paired' });
      client.socket.close(CloseCode.Unauthorized, 'unauthorized');
      return;
    }

    // One live socket per device: a fresh connection after wake replaces the stale one.
    for (const other of this.#clients) {
      if (other !== client && other.device?.deviceId === msg.deviceId) {
        other.device = null;
        other.socket.close(CloseCode.Replaced, 'replaced by newer connection');
        this.#clients.delete(other);
      }
    }

    client.device = { deviceId: msg.deviceId, deviceName: msg.deviceName, role: msg.role, connectedAt: Date.now() };
    pairing.touch(msg.deviceId, { deviceName: msg.deviceName, role: msg.role });

    // Snapshot first, then the device-list patch, so the client sees itself listed.
    this.#send(client, { type: 'STATE_SNAPSHOT', seq: store.seq, state: store.state, serverTime: Date.now() });
    store.update((s) => ({
      devices: [...s.devices.filter((d) => d.deviceId !== msg.deviceId), client.device!],
    }));
    log.info({ device: msg.deviceName, role: msg.role, ip }, 'device connected');
  }

  async #action(client: Client, id: string, action: Parameters<typeof runAction>[0]): Promise<void> {
    const ack: ActionAckMsg = { type: 'ACTION_ACK', id, ok: true };
    const started = performance.now();
    try {
      await runAction(action, this.ctx);
    } catch (err) {
      ack.ok = false;
      ack.error = err instanceof Error ? err.message : String(err);
      this.ctx.log.warn({ action: action.type, device: client.device?.deviceName, err: ack.error }, 'action failed');
    }
    // One line per press (not per drag frame), so "the button did nothing" can be told apart from "OBS did nothing".
    const continuous = action.type === 'system.volume.set' || action.type === 'obs.input.volume.set' || (action.type === 'obs.tbar' && !action.release);
    if (ack.ok && !continuous) {
      this.ctx.log.info({ action: action.type, device: client.device?.deviceName, ms: Math.round(performance.now() - started) }, 'action');
    }
    this.#send(client, ack);
  }

  #removeDevice(deviceId: string, client: Client): void {
    // Only drop it if no newer socket took over this device.
    for (const other of this.#clients) {
      if (other !== client && other.device?.deviceId === deviceId) return;
    }
    this.ctx.store.update((s) => ({ devices: s.devices.filter((d) => d.deviceId !== deviceId) }));
  }

  #broadcastPatch(e: PatchEvent): void {
    const frame = JSON.stringify({ type: 'STATE_PATCH', seq: e.seq, patch: e.patch } satisfies ServerMessage);
    for (const c of this.#clients) {
      if (c.device && c.socket.readyState === c.socket.OPEN) c.socket.send(frame);
    }
  }

  #send(client: Client, msg: ServerMessage): void {
    if (client.socket.readyState === client.socket.OPEN) client.socket.send(JSON.stringify(msg));
  }

  #checkLiveness(): void {
    for (const c of this.#clients) {
      if (!c.alive) {
        c.socket.terminate();
        continue;
      }
      c.alive = false;
      c.socket.ping();
    }
  }
}
