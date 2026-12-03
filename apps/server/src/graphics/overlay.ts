import Fastify, { LogController, type FastifyInstance } from 'fastify';
import type { GraphicsState } from '@snapdeck/shared';
import type { Store } from '../state/store';
import type { Graphics } from './graphics';

/** What the overlay page needs: the strap on air and how it looks. */
export interface OverlayFeed {
  live: { id: string; name: string; title: string } | null;
  style: GraphicsState['style'];
  accent: string;
  logo: string | null;
}

export function overlayFeed(g: GraphicsState): OverlayFeed {
  const item = g.live ? g.lowerThirds.find((l) => l.id === g.live) : undefined;
  return {
    live: item ? { id: item.id, name: item.name, title: item.title } : null,
    style: g.style,
    accent: g.accent,
    logo: g.logo,
  };
}

/**
 * The page OBS loads as a browser source. It runs on its own plain-HTTP
 * listener bound to 127.0.0.1: OBS sits on the same PC, and plain HTTP on
 * loopback avoids certificate trouble in OBS's embedded browser. Nothing here
 * accepts input; it only streams what is on air (Server-Sent Events).
 */
export async function createOverlayServer(store: Store, graphics?: Graphics): Promise<FastifyInstance> {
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

  app.get('/overlay/logo', async (_req, reply) => {
    const logo = graphics?.logo();
    if (!logo) return reply.code(404).send();
    // The page asks with ?v=<version>, so a new upload is a new URL.
    return reply.type(logo.type).header('cache-control', 'public, max-age=31536000, immutable').send(logo.data);
  });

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

/*
 * Sized in vw so it scales with the OBS canvas (designed at 1920x1080).
 * Three looks share one DOM: [logo] [rule] [name / title].
 *  line   no background; the accent rule grows, then the text slides out from behind it
 *  strap  solid blocks: dark name block with an accent underline, accent title block
 *  card   a white card that unrolls from the left
 */
const OVERLAY_HTML = `<!doctype html>
<html><head><meta charset="utf-8"><title>Snapdeck Overlay</title>
<style>
:root{--accent:#e11d48;--font:"Segoe UI Variable Display","Segoe UI",Inter,system-ui,sans-serif;--ease:cubic-bezier(.16,.84,.24,1)}
html,body{margin:0;width:100vw;height:100vh;overflow:hidden;background:transparent;font-family:var(--font)}
body.checker{background:#1b1b1f repeating-conic-gradient(#26262c 0 25%,#1b1b1f 0 50%) 0 0/40px 40px}
body.photo{background:linear-gradient(160deg,#6b7c93,#2d3748 60%,#1a202c)}
.lt{position:absolute;left:5.5vw;bottom:8.5vh;display:flex;align-items:center;max-width:70vw}
.logo{flex:0 0 auto;display:flex;align-items:center;justify-content:center}
.logo img{display:block;height:100%;width:auto;max-width:14vw;object-fit:contain}
.nologo .logo{display:none}
.text{display:flex;flex-direction:column;align-items:flex-start;min-width:0}
.name,.title{max-width:100%;overflow:hidden;white-space:nowrap}
.name span,.title span{display:inline-block;max-width:100%;overflow:hidden;text-overflow:ellipsis;vertical-align:top}
.title.empty{display:none}
.name{font-weight:700;font-size:2.45vw;line-height:1.18;letter-spacing:-.012em}
.title{font-weight:600;font-size:1.05vw;line-height:1.4;letter-spacing:.16em;text-transform:uppercase}

/* ---------- line ---------- */
.s-line .logo{height:5.2vw;margin-right:1.15vw;opacity:0;transform:translateX(-.6vw);transition:opacity .25s ease-in .2s,transform .25s ease-in .2s}
.s-line .rule{flex:0 0 auto;width:.24vw;height:5.2vw;background:var(--accent);border-radius:.12vw;transform:scaleY(0);transition:transform .25s ease-in .12s}
.s-line .text{padding-left:1.1vw}
.s-line .name{color:#fff;text-shadow:0 .1vw .5vw rgba(0,0,0,.55)}
.s-line .title{color:rgba(255,255,255,.88);margin-top:.15vw;text-shadow:0 .1vw .4vw rgba(0,0,0,.6)}
.s-line .name span,.s-line .title span{transform:translateX(-105%);transition:transform .22s ease-in}
.s-line.in .logo{opacity:1;transform:none;transition:opacity .35s ease-out,transform .5s var(--ease)}
.s-line.in .rule{transform:scaleY(1);transition:transform .35s var(--ease) .1s}
.s-line.in .name span{transform:none;transition:transform .6s var(--ease) .3s}
.s-line.in .title span{transform:none;transition:transform .6s var(--ease) .42s}

/* ---------- strap ---------- */
.s-strap{align-items:stretch}
.s-strap .rule{display:none}
.s-strap .logo{background:#fff;padding:0 1vw;margin-right:.3vw}
.s-strap .logo img{height:3.9vw}
.s-strap .name{position:relative;background:rgba(12,12,16,.94);color:#fff;padding:.5vw 1.5vw .62vw}
.s-strap .name::after{content:"";position:absolute;left:0;right:0;bottom:0;height:.24vw;background:var(--accent);transform:scaleX(0);transform-origin:left;transition:transform .2s ease-in}
.s-strap .title{background:var(--accent);color:#fff;padding:.32vw 1.5vw .36vw;margin-top:.3vw}
.s-strap .logo,.s-strap .name,.s-strap .title{clip-path:inset(0 100% 0 0);transition:clip-path .26s ease-in}
.s-strap .name span,.s-strap .title span{opacity:0;transform:translateY(35%);transition:opacity .15s ease-in,transform .15s ease-in}
.s-strap.in .logo{clip-path:inset(0);transition:clip-path .45s var(--ease)}
.s-strap.in .name{clip-path:inset(0);transition:clip-path .5s var(--ease) .1s}
.s-strap.in .name::after{transform:scaleX(1);transition:transform .5s var(--ease) .4s}
.s-strap.in .title{clip-path:inset(0);transition:clip-path .5s var(--ease) .22s}
.s-strap.in .name span{opacity:1;transform:none;transition:opacity .35s ease-out .3s,transform .5s var(--ease) .3s}
.s-strap.in .title span{opacity:1;transform:none;transition:opacity .35s ease-out .42s,transform .5s var(--ease) .42s}

/* ---------- card ---------- */
.s-card{padding:1vw 2vw 1.05vw 1.1vw}
.s-card::before{content:"";position:absolute;inset:0;background:#fff;border-radius:.7vw;box-shadow:0 .5vw 1.8vw rgba(0,0,0,.28);transform:scaleX(0);transform-origin:left;transition:transform .28s ease-in .12s}
.s-card>*{position:relative}
.s-card .logo{height:4.2vw;margin-right:1.1vw}
.s-card .rule{flex:0 0 auto;width:.22vw;height:3.8vw;border-radius:.11vw;background:var(--accent);margin-right:1.1vw}
.nologo.s-card .rule{margin-left:.3vw}
.s-card .name{color:#111114}
.s-card .title{color:var(--accent);margin-top:.12vw}
.s-card .logo,.s-card .rule,.s-card .name span,.s-card .title span{opacity:0;transform:translateY(30%);transition:opacity .15s ease-in,transform .15s ease-in}
.s-card.in::before{transform:scaleX(1);transition:transform .5s var(--ease)}
.s-card.in .logo{opacity:1;transform:none;transition:opacity .35s ease-out .25s,transform .5s var(--ease) .25s}
.s-card.in .rule{opacity:1;transform:none;transition:opacity .35s ease-out .3s,transform .5s var(--ease) .3s}
.s-card.in .name span{opacity:1;transform:none;transition:opacity .35s ease-out .35s,transform .5s var(--ease) .35s}
.s-card.in .title span{opacity:1;transform:none;transition:opacity .35s ease-out .45s,transform .5s var(--ease) .45s}
</style></head>
<body>
<div id="lt" class="lt s-line nologo">
  <div class="logo"><img id="logo" alt=""></div>
  <div class="rule"></div>
  <div class="text"><div class="name"><span id="name"></span></div><div class="title" id="titleRow"><span id="title"></span></div></div>
</div>
<script>
// Renders the lower third Snapdeck says is on air.
// In a normal browser add ?checker (or ?photo) for a background, and ?demo&style=line|strap|card for sample text.
const q = new URLSearchParams(location.search);
if (q.has('checker')) document.body.classList.add('checker');
if (q.has('photo')) document.body.classList.add('photo');
const $ = (id) => document.getElementById(id);
const el = $('lt'), logoImg = $('logo');
const OUT_MS = 480;
let shown = null, look = '', busy = Promise.resolve();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function fill(item) {
  $('name').textContent = item.name;
  $('title').textContent = item.title || '';
  $('titleRow').classList.toggle('empty', !item.title);
}
function setLogo(v) {
  if (!v) return Promise.resolve();
  const src = '/overlay/logo?v=' + v;
  if (logoImg.getAttribute('src') === src) return Promise.resolve();
  logoImg.src = src;
  return logoImg.decode().catch(() => {});
}
async function apply(f) {
  const next = f.live;
  const newLook = f.style + '|' + f.logo + '|' + f.accent;
  // Same strap, same look: just update the text in place.
  if (shown && next && shown.id === next.id && newLook === look) { fill(next); shown = next; return; }
  if (shown) { el.classList.remove('in'); shown = null; await wait(OUT_MS); }
  document.documentElement.style.setProperty('--accent', f.accent);
  await setLogo(f.logo);
  look = newLook;
  el.className = 'lt s-' + f.style + (f.logo ? '' : ' nologo');
  if (next) {
    fill(next);
    void el.offsetWidth; // start the entrance from the hidden state
    el.classList.add('in');
    shown = next;
  }
}
if (q.has('demo')) {
  busy = apply({ live: { id: 'demo', name: 'Alesha Fadhana', title: 'Host · FTMM Unair' }, style: q.get('style') || 'line', accent: q.get('accent') || '#e11d48', logo: null });
} else {
  const es = new EventSource('/overlay/events');
  es.onmessage = (e) => { const f = JSON.parse(e.data); busy = busy.then(() => apply(f)); };
}
</script>
</body></html>`;
