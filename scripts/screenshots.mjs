// Captures README screenshots of a running Snapdeck (demo data) with headless
// Chrome over the DevTools protocol, waiting until the deck is live.
//
//   node scripts/screenshots.mjs <base-url> <pairing-code>
//   e.g. node scripts/screenshots.mjs http://localhost:7421 123456
//
// Run it against a server started with OBS_ENABLED=false and OS_ADAPTER=mock,
// so only demo content ends up in the images. Uses a throwaway Chrome profile.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [base = 'http://localhost:7421', code] = process.argv.slice(2);
if (!code) throw new Error('usage: node scripts/screenshots.mjs <base-url> <pairing-code>');
const out = join(import.meta.dirname, '..', 'docs', 'assets');
const chrome = process.env.CHROME ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const IPAD = 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

const shots = [
  { file: 'tablet-console.png', w: 1194, h: 834, ua: IPAD, query: 'demo', profile: { role: 'tablet', view: 'broadcast' } },
  { file: 'phone-deck.png', w: 390, h: 844, ua: IPHONE, query: '', profile: { role: 'phone', view: 'system' } },
  { file: 'phone-broadcast.png', w: 390, h: 844, ua: IPHONE, query: 'demo', profile: { role: 'phone', view: 'broadcast' } },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => ((ws.onopen = res), (ws.onerror = rej)));
  let id = 0;
  const waiting = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) {
      waiting.get(m.id)(m);
      waiting.delete(m.id);
    }
  };
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const i = ++id;
      waiting.set(i, (m) => (m.error ? rej(new Error(`${method}: ${m.error.message}`)) : res(m.result)));
      ws.send(JSON.stringify({ id: i, method, params }));
    });
  return { send, close: () => ws.close() };
}

for (const s of shots) {
  const profileDir = mkdtempSync(join(tmpdir(), 'snapdeck-shot-'));
  const port = 9300 + Math.floor(Math.random() * 500);
  const proc = spawn(chrome, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profileDir}`, '--no-first-run', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
  try {
    let target;
    for (let i = 0; i < 50 && !target; i++) {
      await sleep(200);
      target = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((l) => l.find((t) => t.type === 'page')).catch(() => null);
    }
    const page = await cdp(target.webSocketDebuggerUrl);
    await page.send('Emulation.setDeviceMetricsOverride', { width: s.w, height: s.h, deviceScaleFactor: 2, mobile: true });
    await page.send('Emulation.setUserAgentOverride', { userAgent: s.ua });
    await page.send('Page.enable');
    await page.send('Runtime.enable');
    // Pair, then set the device profile, then load the view for the picture.
    await page.send('Page.navigate', { url: `${base}/?pair=${code}` });
    await sleep(2500);
    await page.send('Runtime.evaluate', {
      expression: `(() => { const p = JSON.parse(localStorage.getItem('snapdeck.profile')); Object.assign(p, ${JSON.stringify(s.profile)}); localStorage.setItem('snapdeck.profile', JSON.stringify(p)); localStorage.setItem('snapdeck.previewTier', 'snap'); return !!localStorage.getItem('snapdeck.auth'); })()`,
    });
    await page.send('Page.navigate', { url: `${base}/${s.query ? `?${s.query}` : ''}` });
    // Wait until the connection pill reports live (or give up after 8 s).
    for (let i = 0; i < 40; i++) {
      await sleep(200);
      const r = await page.send('Runtime.evaluate', { expression: `!!document.querySelector('[aria-label="Connection: live"]')`, returnByValue: true });
      if (r.result.value) break;
    }
    await sleep(800);
    const shot = await page.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(out, s.file), Buffer.from(shot.data, 'base64'));
    console.log(`wrote docs/assets/${s.file}`);
    page.close();
  } finally {
    proc.kill();
    await sleep(500);
    rmSync(profileDir, { recursive: true, force: true });
  }
}
