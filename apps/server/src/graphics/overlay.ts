import Fastify, { LogController, type FastifyInstance } from 'fastify';
import type { GraphicsState } from '@snapdeck/shared';
import type { Store } from '../state/store';

/** What the overlay page needs: just the strap on air and how it looks. */
export interface OverlayFeed {
  live: { id: string; name: string; title: string } | null;
  style: GraphicsState['style'];
  accent: string;
}

export function overlayFeed(g: GraphicsState): OverlayFeed {
  const item = g.live ? g.lowerThirds.find((l) => l.id === g.live) : undefined;
  return { live: item ? { id: item.id, name: item.name, title: item.title } : null, style: g.style, accent: g.accent };
}

/**
 * The page OBS loads as a browser source. It runs on its own plain-HTTP
 * listener bound to 127.0.0.1: OBS sits on the same PC, and plain HTTP on
 * loopback avoids certificate trouble in OBS's embedded browser. Nothing here
 * accepts input; it only streams what is on air (Server-Sent Events).
 */
export async function createOverlayServer(store: Store): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, forceCloseConnections: true, logController: new LogController({ disableRequestLogging: true }) });
  const clients = new Set<(data: string) => void>();
  let last = JSON.stringify(overlayFeed(store.state.graphics));

  const onPatch = ({ patch }: { patch: { graphics?: GraphicsState } }) => {
    if (!patch.graphics) return;
    const next = JSON.stringify(overlayFeed(patch.graphics));
    if (next === last) return;
    last = next;
    for (const send of clients) send(next);
  };
  store.on('patch', onPatch);
  app.addHook('onClose', async () => {
    store.off('patch', onPatch);
  });

  app.get('/overlay', async (_req, reply) => reply.type('text/html').header('cache-control', 'no-store').send(OVERLAY_HTML));

  app.get('/overlay/events', (req, reply) => {
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-store',
      connection: 'keep-alive',
    });
    const send = (data: string) => res.write(`data: ${data}\n\n`);
    res.write('retry: 1000\n\n');
    send(last);
    clients.add(send);
    // Comments keep idle connections from being dropped.
    const ping = setInterval(() => res.write(': ping\n\n'), 15_000);
    req.raw.on('close', () => {
      clearInterval(ping);
      clients.delete(send);
    });
  });

  return app;
}

const OVERLAY_HTML = `<!doctype html>
<html><head><meta charset="utf-8"><title>Snapdeck Overlay</title>
<style>
:root{--accent:#e11d48;--font:"Segoe UI Variable Display","Segoe UI",Inter,system-ui,sans-serif}
html,body{margin:0;width:100vw;height:100vh;overflow:hidden;background:transparent;font-family:var(--font)}
body.checker{background:#1b1b1f repeating-conic-gradient(#232328 0 25%,#1b1b1f 0 50%) 0 0/40px 40px}
.lt{position:absolute;left:6vw;bottom:9vh;display:flex;align-items:stretch;max-width:62vw;
  clip-path:inset(0 100% 0 0);transition:clip-path .32s cubic-bezier(.6,0,.8,.3)}
.lt.in{clip-path:inset(-2vw -2vw -2vw 0);transition:clip-path .55s cubic-bezier(.16,.84,.24,1)}
.bar{flex:0 0 auto;width:.42vw;background:var(--accent);transform:scaleY(0);transform-origin:bottom;transition:transform .25s ease-in}
.lt.in .bar{transform:scaleY(1);transition:transform .3s cubic-bezier(.2,.8,.2,1)}
.plate{display:flex;flex-direction:column;justify-content:center;min-width:0;padding:1.05vw 2.1vw 1.15vw 1.5vw}
.name,.title{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transform:translateY(40%);opacity:0;
  transition:transform .2s ease-in,opacity .2s ease-in}
.lt.in .name,.lt.in .title{transform:none;opacity:1;transition:transform .5s cubic-bezier(.16,.84,.24,1),opacity .4s ease-out}
.lt.in .name{transition-delay:.12s}
.lt.in .title{transition-delay:.2s}
.name{font-weight:700;font-size:2.55vw;line-height:1.15;letter-spacing:-.01em;color:#fff}
.title{font-weight:500;font-size:1.3vw;line-height:1.3;margin-top:.25vw;color:rgba(255,255,255,.8)}
.title:empty{display:none}

/* clean: dark plate, accent edge */
.clean .plate{background:linear-gradient(90deg,rgba(9,9,11,.94),rgba(9,9,11,.86))}

/* bar: name on an accent block, title on white beneath */
.bar-style{flex-direction:column;align-items:flex-start}
.bar-style .bar{display:none}
.bar-style .plate{padding:0;background:none}
.bar-style .name{background:var(--accent);padding:.6vw 1.6vw .7vw;max-width:100%;box-sizing:border-box}
.bar-style .title{background:#fff;color:#111;margin:0;padding:.45vw 1.6vw .5vw;font-weight:600;max-width:100%;box-sizing:border-box}

/* glass: translucent plate, accent line on top */
.glass{border-radius:.6vw;overflow:hidden;box-shadow:0 .6vw 2vw rgba(0,0,0,.35)}
.glass .bar{display:none}
.glass .plate{background:linear-gradient(180deg,rgba(28,28,34,.72),rgba(14,14,18,.62));border:1px solid rgba(255,255,255,.14);
  border-top:.22vw solid var(--accent);border-radius:.6vw;padding:1vw 2vw 1.1vw}
.glass .name,.glass .title{text-shadow:0 1px 2px rgba(0,0,0,.4)}
</style></head>
<body>
<div id="lt" class="lt clean"><div class="bar"></div><div class="plate"><div class="name" id="name"></div><div class="title" id="title"></div></div></div>
<script>
// Renders the lower third Snapdeck says is on air. Add ?checker to see it in a normal browser.
if (location.search.includes('checker')) document.body.classList.add('checker');
const el = document.getElementById('lt'), nameEl = document.getElementById('name'), titleEl = document.getElementById('title');
const OUT_MS = 340;
let shown = null, busy = Promise.resolve();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function look(f) {
  document.documentElement.style.setProperty('--accent', f.accent);
  el.className = 'lt ' + (f.style === 'bar' ? 'bar-style' : f.style) + (shown ? ' in' : '');
}
function fill(item) { nameEl.textContent = item.name; titleEl.textContent = item.title || ''; }
async function apply(f) {
  look(f);
  const next = f.live;
  if (shown && next && shown.id === next.id) { fill(next); shown = next; return; }
  if (shown) { el.classList.remove('in'); shown = null; await wait(OUT_MS); }
  if (next) {
    fill(next);
    void el.offsetWidth; // restart the transition from the hidden state
    el.classList.add('in');
    shown = next;
  }
}
const es = new EventSource('/overlay/events');
es.onmessage = (e) => { const f = JSON.parse(e.data); busy = busy.then(() => apply(f)); };
</script>
</body></html>`;
