import { CloseCode, HeartbeatMs, type ClientMessage, type HelloMsg, type ServerMessage } from '@snapdeck/shared/client';

export type ConnState = 'connecting' | 'open' | 'reconnecting' | 'offline' | 'unauthorized' | 'stopped';

export interface ConnectionHandlers {
  hello: () => HelloMsg | null;
  onMessage: (msg: ServerMessage) => void;
  onState: (state: ConnState) => void;
  onRtt?: (ms: number) => void;
  onUnauthorized: () => void;
}

/** Reconnect delays. The first retry is immediate: a dropped socket on wake is the common case. */
const BACKOFF_MS = [0, 100, 250, 500, 1000, 2000];

/**
 * WebSocket link tuned for iOS. Safari suspends pages in the background and
 * often leaves a socket that looks OPEN but is dead. So on every return to the
 * foreground we either reconnect right away or probe with a PING and reconnect
 * if nothing comes back within a few hundred milliseconds.
 */
export class Connection {
  #ws: WebSocket | null = null;
  #attempt = 0;
  #retryTimer: number | undefined;
  #heartbeat: number | undefined;
  #probeTimer: number | undefined;
  #lastRx = 0;
  #state: ConnState = 'stopped';
  #started = false;

  constructor(
    private readonly url: string,
    private readonly h: ConnectionHandlers,
  ) {}

  get state(): ConnState {
    return this.#state;
  }

  start(): void {
    if (this.#started) return;
    this.#started = true;
    document.addEventListener('visibilitychange', this.#onVisibility);
    window.addEventListener('focus', this.#wake);
    window.addEventListener('pageshow', this.#wake);
    window.addEventListener('online', this.#wake);
    window.addEventListener('offline', this.#onOffline);
    this.#connect();
  }

  stop(): void {
    this.#started = false;
    document.removeEventListener('visibilitychange', this.#onVisibility);
    window.removeEventListener('focus', this.#wake);
    window.removeEventListener('pageshow', this.#wake);
    window.removeEventListener('online', this.#wake);
    window.removeEventListener('offline', this.#onOffline);
    this.#teardown();
    this.#setState('stopped');
  }

  /** Reconnect now, e.g. after pairing. */
  restart(): void {
    if (!this.#started) return this.start();
    this.#attempt = 0;
    this.#connect();
  }

  send(msg: ClientMessage): boolean {
    if (this.#ws?.readyState !== WebSocket.OPEN || this.#state !== 'open') return false;
    this.#ws.send(JSON.stringify(msg));
    return true;
  }

  #connect(): void {
    this.#teardown();
    if (!navigator.onLine) return this.#setState('offline');
    const hello = this.h.hello();
    if (!hello) return this.#setState('unauthorized');

    this.#setState(this.#attempt === 0 ? 'connecting' : 'reconnecting');
    const ws = new WebSocket(this.url);
    this.#ws = ws;

    ws.onopen = () => {
      if (ws !== this.#ws) return;
      this.#lastRx = performance.now();
      ws.send(JSON.stringify(hello));
    };

    ws.onmessage = (ev) => {
      if (ws !== this.#ws) return;
      this.#lastRx = performance.now();
      clearTimeout(this.#probeTimer);
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(ev.data)) as ServerMessage;
      } catch {
        return;
      }
      if (msg.type === 'STATE_SNAPSHOT') {
        this.#attempt = 0;
        this.#setState('open');
        this.#startHeartbeat();
      } else if (msg.type === 'PONG') {
        this.h.onRtt?.(Math.round(performance.now() - msg.t));
        return;
      }
      this.h.onMessage(msg);
    };

    ws.onclose = (ev) => {
      if (ws !== this.#ws) return;
      this.#ws = null;
      this.#stopHeartbeat();
      if (ev.code === CloseCode.Unauthorized) {
        this.#setState('unauthorized');
        this.h.onUnauthorized();
        return;
      }
      if (ev.code === CloseCode.ProtocolMismatch) {
        // Server was updated; a reload fetches the matching client.
        location.reload();
        return;
      }
      this.#scheduleRetry();
    };

    ws.onerror = () => {
      // onclose follows and handles retry.
    };
  }

  #scheduleRetry(): void {
    if (!this.#started) return;
    if (!navigator.onLine) return this.#setState('offline');
    const base = BACKOFF_MS[Math.min(this.#attempt, BACKOFF_MS.length - 1)]!;
    const delay = base === 0 ? 0 : base + Math.random() * base * 0.3;
    this.#attempt++;
    this.#setState('reconnecting');
    clearTimeout(this.#retryTimer);
    this.#retryTimer = window.setTimeout(() => this.#connect(), delay);
  }

  #startHeartbeat(): void {
    this.#stopHeartbeat();
    this.#heartbeat = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (performance.now() - this.#lastRx > HeartbeatMs.timeout) {
        this.#attempt = 0;
        this.#connect();
        return;
      }
      this.send({ type: 'PING', t: performance.now() });
    }, HeartbeatMs.interval);
  }

  #stopHeartbeat(): void {
    clearInterval(this.#heartbeat);
    clearTimeout(this.#probeTimer);
  }

  #teardown(): void {
    clearTimeout(this.#retryTimer);
    this.#stopHeartbeat();
    const ws = this.#ws;
    this.#ws = null;
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
      try {
        ws.close();
      } catch {
        // already closed
      }
    }
  }

  #setState(s: ConnState): void {
    if (s === this.#state) return;
    this.#state = s;
    this.h.onState(s);
  }

  #onVisibility = () => {
    if (document.visibilityState === 'visible') this.#wake();
  };

  #onOffline = () => {
    this.#teardown();
    this.#setState('offline');
  };

  /** Foreground/focus/online: make sure the link is alive, fast. */
  #wake = () => {
    if (!this.#started || this.#state === 'unauthorized') return;
    const ws = this.#ws;
    if (!ws || ws.readyState !== WebSocket.OPEN || this.#state !== 'open') {
      this.#attempt = 0;
      this.#connect();
      return;
    }
    // Looks open; prove it.
    clearTimeout(this.#probeTimer);
    const sentAt = performance.now();
    ws.send(JSON.stringify({ type: 'PING', t: sentAt } satisfies ClientMessage));
    this.#probeTimer = window.setTimeout(() => {
      if (this.#lastRx < sentAt) {
        this.#attempt = 0;
        this.#connect();
      }
    }, HeartbeatMs.wakeProbe);
  };
}
