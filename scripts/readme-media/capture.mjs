// Captures the README media and the link-preview card from the dev server:
//   banner → .github/readme/banner-{light,dark}.webp  (2400×800, lossless)
//   tour   → .github/readme/tour.webp                 (1280×720, near-lossless, animated)
//   og     → assets/images/og-card.jpg                (1200×630, the og:image)
//
//   node scripts/readme-media/capture.mjs [banner|tour|og|all]
//
// Needs the dev server on :4000 (`docker compose up -d`; BASE overrides) and
// Chrome (CHROME overrides the path). The local Chrome is used because the
// plasma desktop needs a real GPU: a container's Chromium runs without one and
// the site falls back to the plain glass look. Frames go to tmp/readme-media/,
// whose Chrome profile keeps the GPU shader cache warm between runs; the WebP
// encoders run in a throwaway node:22-alpine container, so nothing is installed
// on the host.
// Neither WebP is lossy (VP8), so there are no compression blocks around text
// or in gradients. Near-lossless moves pixel values by at most ±2, which keeps
// the tour about a quarter smaller than lossless with no visible difference.
// Math.random is seeded, so re-running gives the same wallpaper and game
// layouts, and the images only change when the site does.
import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { connect, sleep } from './cdp.mjs';

const BASE = process.env.BASE || 'http://127.0.0.1:4000';
const ROOT = fileURLToPath(new URL('../../', import.meta.url)).replace(/\\/g, '/').replace(/\/$/, '');
const OUT = '.github/readme/';                 // paths relative to ROOT, the same in the container
const WORK = 'tmp/readme-media/';
const run = promisify(execFile);
const what = process.argv[2] || 'all';
if (!['banner', 'tour', 'og', 'all'].includes(what)) throw new Error(`unknown target: ${what}`);

const CHROME = process.env.CHROME || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
].find((p) => existsSync(p));
if (!CHROME) throw new Error('Chrome not found: set CHROME to its path');
await fetch(BASE).catch(() => { throw new Error(`no dev server at ${BASE}: docker compose up -d`); });
await mkdir(`${ROOT}/${WORK}`, { recursive: true });

const PORT = 9339;
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${ROOT}/${WORK}profile`,
  '--no-first-run', '--ignore-gpu-blocklist', '--hide-scrollbars', '--mute-audio',
  '--force-color-profile=srgb', 'about:blank',
], { stdio: 'ignore' });

// The WebP encoders (libwebp-tools), in a container with the repo at /w.
const encode = (script) => run('docker', [
  'run', '--rm', '-v', `${ROOT}:/w`, '-w', '/w', 'node:22-alpine',
  'sh', '-c', `apk add -q --no-cache libwebp-tools >/dev/null && ${script}`,
], { maxBuffer: 1 << 26 });

const cdp = await connect(PORT);
await cdp.send('Page.enable');
await cdp.send('Runtime.enable');
await cdp.send('Emulation.setEmulatedMedia', {
  features: [{ name: 'prefers-color-scheme', value: 'light' }, { name: 'prefers-reduced-motion', value: 'no-preference' }],
});

// mulberry32: a tiny seeded PRNG standing in for Math.random.
const seeded = (seed) => `(() => { let a = ${seed} >>> 0; Math.random = () => {
  a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();`;

// Holds the wallpaper canvas on its last frame, redrawing once per theme
// change. Behind open windows the real one only drifts a few pixels a second,
// but that drift changes every frame of the tour and multiplies its size.
const STILL_WALLPAPER = `(() => {
  const getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, opts) {
    const ctx = getContext.call(this, type, opts);
    if (type !== '2d' || !this.classList.contains('os-wallpaper')) return ctx;
    let frames = 0, theme = null, draw = true;
    const drawing = new Set(['clearRect', 'fillRect', 'fill', 'stroke', 'drawImage']);
    return new Proxy(ctx, {
      get(t, k) {
        if (k === 'clearRect') {   // the first call of every wallpaper frame
          const now = document.documentElement.dataset.echoTheme;
          draw = frames++ < 20 || now !== theme;
          theme = now;
        }
        const v = t[k];
        if (typeof v !== 'function') return v;
        return drawing.has(k) ? (...a) => { if (draw) v.apply(t, a); } : v.bind(t);
      },
      set(t, k, v) { t[k] = v; return true; },
    });
  };
})();`;

// The same for the plasma field: its clock stops and its pointer light stays
// put, so its colours hold still while the surfaces still follow the windows.
// (Both relight most of the screen a little on every frame otherwise.)
const STILL_PLASMA = `(() => {
  const gl = WebGL2RenderingContext.prototype;
  const clocks = new WeakSet(), pointers = new WeakSet();
  const locate = gl.getUniformLocation;
  gl.getUniformLocation = function (p, name) {
    const loc = locate.call(this, p, name);
    if (loc && name === 'uTime') clocks.add(loc);
    if (loc && name === 'uMouse') pointers.add(loc);
    return loc;
  };
  const set1 = gl.uniform1f, set2 = gl.uniform2f;
  gl.uniform1f = function (loc, v) { return set1.call(this, loc, clocks.has(loc) ? 40 : v); };
  let held = null;   // the first pointer position, kept
  gl.uniform2f = function (loc, x, y) {
    if (pointers.has(loc)) { held ??= [x, y]; [x, y] = held; }
    return set2.call(this, loc, x, y);
  };
})();`;

// And the telemetry panel's scrolling reel and pulsing dot: they repaint every
// frame, so left running they turn a still desktop into a stream of frames.
const STILL_TICKER = `addEventListener('DOMContentLoaded', () => {
  const s = document.createElement('style');
  s.textContent = '.os-ticker-reel,.os-ticker-dot{animation-play-state:paused!important}';
  document.head.appendChild(s);
});`;

let initScript = null;
// Fresh profile at the given viewport: empty storage plus `storage` presets,
// written before any page script runs, then loads the OS at `hash`.
async function scene({ width, height, scale = 1, storage = {}, seed = 11, hash = '', still = false }) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false });
  await cdp.send('Storage.clearDataForOrigin', { origin: BASE, storageTypes: 'all' });
  if (initScript) await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: initScript });
  const presets = Object.entries({ 'echoos-sound': 'off', ...storage })
    .map(([k, v]) => `localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('');
  ({ identifier: initScript } = await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `${seeded(seed)} ${still ? STILL_WALLPAPER + STILL_PLASMA + STILL_TICKER : ''} try { localStorage.clear(); ${presets} } catch {}`,
  }));
  await cdp.send('Page.navigate', { url: 'about:blank' });
  await cdp.send('Page.navigate', { url: `${BASE}/${hash}` });
}

const desktopReady = () => cdp.until(`document.querySelector('.os-dock') && !document.querySelector('.os-boot')`, 20000);
// Plasma on (it is optional on the site, required in the media).
const PLASMA_ON = `document.documentElement.classList.contains('os-plasma')`;
const plasmaReady = () => cdp.until(PLASMA_ON, 30000).catch(() => {
  throw new Error('the plasma desktop did not start: is Chrome using the GPU?');
});

// One load before capturing, so the shaders compile into the profile's cache
// and every scene boots with the plasma already up.
async function warmUp() {
  await scene({ width: 1280, height: 720, storage: { 'echoos-visited': '1', 'echoos-guide-done': '1' } });
  await desktopReady();
  await plasmaReady();
}

// --- banner ----------------------------------------------------------------

// The banner is the live OS: real windows over the real wallpaper, with the
// menu bar, dock, icons and toasts hidden and a title block laid over the left.
// The viewport is larger than the banner so windows can run off its edges.
const B = { w: 1200, h: 400, top: 200, scale: 2 };
const POST = 'guardrails-that-tell-you-the-truth';
const PROJECT_PAGE = 'songforge';
const at = (x, y, w, h) => ({ x, y: y + B.top, w, h });
const WINS = { blog: at(560, 30, 600, 460), proj: at(884, 132, 420, 330), term: at(488, 212, 410, 280) };

const BANNER_CSS = `
  .os-menubar,.os-dock,.os-desktop,.os-ticker,.os-toasts,.os-notif,.os-welcome,.os-tabbar,
  .os-win[data-app="about"],.os-win-resize{display:none!important}
  .rb{position:absolute;left:68px;top:${B.top}px;height:${B.h}px;width:410px;z-index:1;display:flex;
    flex-direction:column;justify-content:center;font-family:var(--font-sans);color:var(--ink)}
  .rb-mark{display:flex;align-items:center;gap:14px}
  .rb-square{width:40px;height:40px;border-radius:11px;background:var(--accent);flex:none}
  .rb-word{font:800 66px/1 var(--font-sans);letter-spacing:-.035em}
  .rb-caret{width:14px;height:50px;background:var(--accent);opacity:.8;margin-left:-8px;align-self:flex-end;margin-bottom:3px}
  .rb-bar{width:60px;height:4px;border-radius:2px;background:var(--accent);margin:22px 0 16px}
  .rb-tag{font:500 18px/1.45 var(--font-sans);color:var(--ink-soft);max-width:380px;margin:0}
  .rb-apps{display:flex;gap:6px;margin-top:20px}
  .rb-app{font:500 11.5px/1 var(--font-mono);padding:6px 8px;white-space:nowrap;border-radius:var(--r-ctl);color:var(--ink-soft);
    background:var(--glass);border:1px solid var(--line);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px)}
  .rb-app b{color:var(--accent);font-weight:600;margin-right:5px}`;

async function banner(theme) {
  await scene({
    width: 1400, height: 800, scale: B.scale, seed: 23, hash: `#/blog/${POST}`,
    storage: { 'echoos-theme': theme, 'echoos-visited': '1', 'echoos-guide-done': '1', 'echoos-wins': JSON.stringify(WINS) },
  });
  await desktopReady();
  await plasmaReady();
  // Reader scrolled to the post title under the foot of its banner, project
  // page with its vector banner.
  await cdp.until(`document.querySelector('.os-win[data-app="blog"] h1')`);
  await cdp.js(`(() => {
    const h1 = document.querySelector('.os-win[data-app="blog"] h1');
    let s = h1.parentElement;
    while (s && !(s.scrollHeight > s.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(s).overflowY))) s = s.parentElement;
    if (s) s.scrollTop += h1.getBoundingClientRect().top - s.getBoundingClientRect().top - 84;
  })()`);
  await cdp.js(`location.hash = '#/proj/${PROJECT_PAGE}'`);
  await cdp.until(`document.querySelector('.os-win[data-app="proj"] img[src$=".svg"]')?.complete`);
  await cdp.js(`location.hash = '#/term'`);
  const input = '.os-win[data-app="term"] .os-term-input';
  await cdp.until(`document.querySelector('${input}')`);
  await cdp.js(`document.querySelector('${input}').focus()`);
  await cdp.type('neofetch', 10);
  await cdp.key('Enter', { code: 'Enter', keyCode: 13, text: '\r' });

  // Title block: brand mark as on the boot screen, apps as listed in apps.yml.
  await cdp.js(`(async () => {
    const style = document.createElement('style');
    style.textContent = ${JSON.stringify(BANNER_CSS)};
    document.head.appendChild(style);
    const { apps } = await (await fetch('/assets/data/content.json')).json();
    const pick = ['blog', 'proj', 'arcade', 'term', 'stats'];
    const chips = pick.map((id) => apps.find((a) => a.id === id)).filter(Boolean)
      .map((a) => '<span class="rb-app"><b>' + a.glyph + '</b>' + a.label + '</span>').join('');
    const el = document.createElement('div');
    el.className = 'rb';
    el.innerHTML = '<div class="rb-mark"><span class="rb-square"></span><span class="rb-word">EchoOS</span><span class="rb-caret"></span></div>'
      + '<div class="rb-bar"></div><p class="rb-tag">Beili Yin’s portfolio, built as a desktop operating system that runs in your browser.</p>'
      + '<div class="rb-apps">' + chips + '</div>';
    document.getElementById('echoos-root').appendChild(el);
    await document.fonts.ready;
  })()`);
  await sleep(1500); // window open animations and their plasma halos finish

  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png', clip: { x: 0, y: B.top, width: B.w, height: B.h, scale: 1 }, captureBeyondViewport: false,
  });
  const png = `${WORK}banner-${theme}.png`;
  await writeFile(`${ROOT}/${png}`, data, 'base64');
  await encode(`cwebp -quiet -lossless -z 9 -metadata none ${png} -o ${OUT}banner-${theme}.webp`);
  console.log(`banner-${theme}.webp`);
}

// --- link preview -------------------------------------------------------------

// og:image for shared links: the desktop as a first visit sees it (About open,
// menu bar, icons, telemetry, dock), in the light theme, laid out at 1440×756
// and scaled to 1200×630 so the window clears the menu bar and dock. JPEG, the format
// every preview crawler takes; quality 92 keeps text edges clean.
async function og() {
  await scene({
    width: 1440, height: 756, scale: 1200 / 1440, seed: 7,
    storage: { 'echoos-theme': 'light', 'echoos-visited': '1', 'echoos-guide-done': '1' },
  });
  await desktopReady();
  await plasmaReady();
  await cdp.js(`(() => {
    const style = document.createElement('style');
    style.textContent = '.os-toasts,.os-welcome,.os-notif{display:none!important}';
    document.head.appendChild(style);
  })()`);
  await sleep(2000);
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 92 });
  await writeFile(`${ROOT}/assets/images/og-card.jpg`, data, 'base64');
  console.log('og-card.jpg');
}

// --- tour ------------------------------------------------------------------

// A visible pointer (headless screenshots have none) that glides between
// targets, with a ring on each click.
const POINTER = `(() => {
  const c = document.createElement('div');
  c.innerHTML = '<svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true"><path d="M5 3l15 9-6.6 1.6-3.7 6.4z" fill="#17142b" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  Object.assign(c.style, { position: 'fixed', left: 0, top: 0, zIndex: 2147483647, pointerEvents: 'none',
    filter: 'drop-shadow(0 2px 3px rgba(0,0,0,.35))', transform: 'translate(900px,560px)' });
  document.documentElement.appendChild(c);
  let x = 905, y = 563;
  window.__pointer = (nx, ny, ms) => {
    c.style.transition = 'transform ' + ms + 'ms cubic-bezier(.45,.05,.25,1)';
    c.style.transform = 'translate(' + (nx - 5) + 'px,' + (ny - 3) + 'px)';
    x = nx; y = ny;
  };
  window.__ring = () => {
    const r = document.createElement('div');
    Object.assign(r.style, { position: 'fixed', left: (x - 15) + 'px', top: (y - 15) + 'px', width: '30px', height: '30px',
      borderRadius: '50%', border: '2px solid var(--accent)', zIndex: 2147483646, pointerEvents: 'none',
      transition: 'transform .45s ease-out, opacity .45s ease-out' });
    document.documentElement.appendChild(r);
    requestAnimationFrame(() => requestAnimationFrame(() => { r.style.transform = 'scale(1.9)'; r.style.opacity = '0'; }));
    setTimeout(() => r.remove(), 520);
  };
})()`;

async function pointTo(selector, ms = 650) {
  const p = await cdp.center(selector);
  await cdp.js(`window.__pointer(${p.x}, ${p.y}, ${ms})`);
  await sleep(ms + 50);
  await cdp.mouse(p.x, p.y);
  return p;
}

async function click(selector) {
  const p = await pointTo(selector);
  await cdp.js('window.__ring()');
  await cdp.mouse(p.x, p.y, 'mousePressed');
  await sleep(70);
  await cdp.mouse(p.x, p.y, 'mouseReleased');
}

async function smoothScroll(windowSel, targetSel, offset = 60) {
  await cdp.js(`(() => {
    const t = document.querySelector(${JSON.stringify(`${windowSel} ${targetSel}`)});
    let s = t && t.parentElement;
    while (s && !(s.scrollHeight > s.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(s).overflowY))) s = s.parentElement;
    if (s) s.scrollTo({ top: s.scrollTop + t.getBoundingClientRect().top - s.getBoundingClientRect().top - ${offset}, behavior: 'smooth' });
  })()`);
}

// Records the page with a screencast until `script` finishes: Chrome sends a
// frame whenever the page repaints (~40 fps on a GPU; one screenshot per call
// manages ~4). Each frame lasts until the next one, so playback runs at real
// speed and a still page costs nothing. A repaint that changed no pixels is
// dropped; frames under FRAME_MS apart replace the previous one, which caps the
// rate at 20 fps and keeps the latest state. `slow(ms)` lowers the cap to
// SLOW_MS for a while: a full-screen fade at 20 fps costs megabytes and looks
// the same at a few frames a second.
const FRAME_MS = 50;
const SLOW_MS = 250;
async function record(dir, script) {
  await rm(`${ROOT}/${dir}`, { recursive: true, force: true });
  await mkdir(`${ROOT}/${dir}`, { recursive: true });
  const frames = [];
  let writes = Promise.resolve();   // in order: a replaced frame must land last
  let prev = '';
  let slowUntil = 0;
  const t0 = Date.now();
  const slow = (ms) => { slowUntil = Date.now() - t0 + ms; };
  const onFrame = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.method !== 'Page.screencastFrame') return;
    cdp.send('Page.screencastFrameAck', { sessionId: m.params.sessionId }).catch(() => {});
    if (m.params.data === prev) return;
    prev = m.params.data;
    const t = Date.now() - t0;
    const last = frames.at(-1);
    let frame = last;
    if (!last || t - last.t >= (t < slowUntil ? SLOW_MS : FRAME_MS)) {
      frame = { t, file: `${dir}/${String(frames.length).padStart(4, '0')}.png` };
      frames.push(frame);
    }
    const { file } = frame, { data } = m.params;
    writes = writes.then(() => writeFile(`${ROOT}/${file}`, data, 'base64'));
  };
  cdp.ws.addEventListener('message', onFrame);
  // Right after a navigation Chrome may still be swapping the page in.
  for (let tries = 0; ; tries++) {
    try { await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 }); break; }
    catch (e) { if (tries >= 100 || !/Not attached/.test(e.message)) throw e; await sleep(20); }
  }
  try {
    await script(slow);
  } finally {
    await cdp.send('Page.stopScreencast');
    cdp.ws.removeEventListener('message', onFrame);
    await writes;
  }
  return frames;
}

// Tags the first element under `selector` whose text includes `text`, so it
// can be clicked by name rather than by position.
const byText = async (selector, text) => {
  await cdp.until(`(() => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.textContent.includes(${JSON.stringify(text)}));
    if (el) el.dataset.tour = 'pick';
    return !!el;
  })()`);
  return '[data-tour="pick"]';
};

const PROJECT = 'SongForge'; // its banner is an SVG, so the detail view stays sharp

async function tour() {
  await scene({ width: 1280, height: 720, scale: 1, seed: 5, still: true, storage: { 'echoos-theme': 'light' } });
  const frames = await record(`${WORK}tour`, async (slow) => {
    await desktopReady();
    await plasmaReady();
    await sleep(1600);                                    // boot → About window, welcome toast
    await cdp.js(POINTER);
    await cdp.key('k', { code: 'KeyK', keyCode: 75, modifiers: 2 });   // Ctrl+K: Spotlight
    await cdp.until(`document.querySelector('.os-spotlight-input')`);
    await sleep(450);
    await cdp.type('guardrails', 90);
    await sleep(700);
    await cdp.key('Enter', { code: 'Enter', keyCode: 13, text: '\r' });
    await cdp.until(`document.querySelector('.os-win[data-app="blog"] svg[aria-roledescription]')`);
    await sleep(1300);
    await smoothScroll('.os-win[data-app="blog"]', 'svg[aria-roledescription]', 70);
    await sleep(1500);
    await click('.os-mb-theme');                          // dark mode; the diagram re-renders
    slow(4000);                                           // while the colours ease over
    await sleep(1700);
    await click('.os-win[data-app="blog"] .os-win-close');
    await sleep(500);
    await click('.os-dock-item[data-app="proj"]');
    await sleep(1200);
    await click(await byText('.os-win[data-app="proj"] .os-proj-title', PROJECT));
    await sleep(1500);
    await click('.os-win[data-app="proj"] .os-win-close');
    await sleep(400);
    await click('.os-dock-item[data-app="arcade"]');
    await cdp.until(`document.querySelector('.os-arcade-card[data-game="orrery"]')`);
    await sleep(800);
    await click('.os-arcade-card[data-game="orrery"]');
    await sleep(3400);
    await click('.os-dock-item[data-app="term"]');
    await cdp.until(`document.activeElement && document.activeElement.matches('.os-term-input')`);
    await sleep(400);
    await cdp.type('neofetch', 90);
    await cdp.key('Enter', { code: 'Enter', keyCode: 13, text: '\r' });
    await sleep(2400);
  });
  // The frame-rate guard turns the plasma off on a slow run; don't ship that.
  if (!(await cdp.js(PLASMA_ON))) throw new Error('the plasma desktop switched off during the tour (too slow?)');

  // img2webp: per-frame -d applies to the frame after it. The argument list is
  // long, so it goes to the container as a script.
  const args = ['-loop', '0', '-near_lossless', '60', '-lossless', '-q', '100', '-m', '6'];
  frames.forEach((f, i) => {
    const next = frames[i + 1];
    args.push('-d', String(next ? Math.max(20, next.t - f.t) : 2500), f.file);
  });
  await writeFile(`${ROOT}/${WORK}tour.sh`, `img2webp ${args.join(' ')} -o ${OUT}tour.webp\n`);
  await encode(`sh ${WORK}tour.sh`);
  console.log(`tour.webp: ${frames.length} frames, ${(frames.at(-1).t / 1000).toFixed(1)} s`);
}

try {
  await warmUp();
  if (what === 'banner' || what === 'all') { await banner('light'); await banner('dark'); }
  if (what === 'og' || what === 'all') await og();
  if (what === 'tour' || what === 'all') await tour();
  if (cdp.errors.length) console.log('page exceptions:\n  ' + cdp.errors.join('\n  '));
} finally {
  cdp.close();
  chrome.kill();
}
