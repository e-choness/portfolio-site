// plasma.js — the desktop layer drawn by plasma-ui's engine
// (assets/vendor/plasma-ui: PlasmaRenderer only, no React). One WebGL2 canvas
// at the wallpaper's place paints the field and, as liquid surfaces, the
// chrome that sits on it: menubar, dock (tab bar on mobile), desktop icons
// (home grid on mobile), ticker, overlay cards and the open windows.
//
// Why only these: plasma surfaces have no z-order (overlaps fuse) and the
// canvas sits under all DOM. Each window is a solo surface (fuse:false) on
// a proxy box over it (.os-win-halo), which follows the window's open/close
// motion (trackWindow). The window itself is clear apart from a frosted
// layer inset from its edge (os/plasma): the plasma rim and edge line are
// its edge, and the frost hides the windows beneath, since overlapping
// surfaces have no z-order. Windows can slide under the dock, so the dock gets
// its CSS glass back while one overlaps it. The cards above the windows
// (welcome, notifications, toasts) are plasma too, with their glass inset to
// leave a rim, and the same fallback; the welcome card and the panel grow out
// of the menubar's ▤ and shrink back into it, so they stand on halos too.
//
// Both layouts, and a switch between them at any time: hidden chrome has no
// box and the engine skips it. Mobile windows are full-screen sheets with no
// plasma; while one is open the canvas can't be seen, so its loop pauses.
//
// Cost: reduced motion, reduced transparency, Save-Data, <4 GB (Chromium's
// deviceMemory) and no-WebGL2 never download the engine and keep the nebula
// wallpaper and CSS glass. Core count is not a test: WebKit clamps
// hardwareConcurrency on iOS to look like a low-end device, which would turn
// the plasma off on every iPhone and iPad. The nebula's starfield stays, as a
// layer over the field (its blobs go: the field drifts on its own). Renders at
// DPR 1 (1.5 on phones, whose screens are small and dense), stops in a hidden
// tab (engine), and falls back for a week if the first seconds run under
// ~28 fps (a 30 fps battery-saver cap passes).

// Pinned copy, re-vendored by scripts/vendor-plasma.mjs (which updates this).
const PLASMA_VERSION = '0.8.0';
const ENGINE = new URL(`../../vendor/plasma-ui/${PLASMA_VERSION}/plasma.esm.min.mjs`, import.meta.url).href;
const PERF_KEY = 'echoos-plasma';
const PERF_RETRY_MS = 7 * 24 * 3600e3;

const ls = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};

// The frame guard's verdict: `off:<time>`, honoured for PERF_RETRY_MS so a
// slow first visit (or a device that has since got faster) gets another try.
// A bare `off` came from the old guard, which also failed iPhones in Low Power
// Mode; it is dropped.
function perfOff() {
  const v = ls.get(PERF_KEY);
  if (!v) return false;
  const at = /^off:(\d+)$/.exec(v);
  if (at && Date.now() - Number(at[1]) < PERF_RETRY_MS) return true;
  ls.del(PERF_KEY);
  return false;
}

// The mobile layout (wm.js and shell.js use the same query).
const MOBILE = '(max-width: 760px)';

function capable() {
  const mq = (q) => window.matchMedia(q).matches;
  if (mq('(prefers-reduced-motion: reduce)') || mq('(prefers-reduced-transparency: reduce)')) return false;
  if (navigator.connection && navigator.connection.saveData) return false;
  if ((navigator.deviceMemory || 8) < 4) return false;
  if (perfOff()) return false;
  return typeof WebGL2RenderingContext !== 'undefined';
}

// Any CSS colour → #rrggbb (the engine's colours are hex).
let probe;
function toHex(css, fallback) {
  probe = probe || document.createElement('canvas').getContext('2d');
  probe.fillStyle = fallback;
  probe.fillStyle = (css || '').trim() || fallback;
  const v = probe.fillStyle;
  return /^#[0-9a-f]{6}$/i.test(v) ? v : fallback;
}

// Look: plasma-ui's "Neon" preset (dark tinted panels, coloured rims, fast
// and springy, from the library's docs site) recoloured with the EchoOS
// palette, so the site keeps the colours it had before the plasma desktop.
//   field   mood colours (deep base, mid tone, accent): the 17e wallpaper's
//           ink-indigo and violet petals in dark; in light the engine lifts the
//           field toward pale (mix .42), so the stops sit higher
//   panels  Neon tints them #160b1e; here the theme's own surface, so
//           menubar, dock and ticker text keeps its contrast in both themes
//   rim     Neon's solid rim colour (#ff2d95) becomes the accent
// The accent follows the user's --accent.
function look(theme) {
  const accent = toHex(getComputedStyle(document.documentElement).getPropertyValue('--accent'), '#6a5ad6');
  return theme === 'dark'
    ? { colors: ['#0b0a16', '#2a2450', accent], tint: '#17142b', rimColor: accent }
    : { colors: ['#efd9f5', '#a08fd8', accent], tint: '#f6f3fb', rimColor: accent };
}

// Neon's values, except: no pointer drop (the OS has its own cursor), DPR 1,
// a softer grain, and a blurred field: backgroundBlur melts the field's
// contour lines into haze, a night sky behind the stars (wallpaper.js)
// rather than a sea. It is a few half-resolution GPU passes, no main thread.
const SETTINGS = {
  blend: 40, refraction: 1, dispersion: 2, rim: 1.6, smoothness: 1,
  pointerDrop: false, pointerPull: true, ambientDrops: false,
  quality: 1, reducedMotion: false, freezeOnScroll: false,
  rimWidth: 1.3, highlight: 0.6, edgeLine: 1.4,
  shimmer: 1.4, shimmerSpeed: 1, glow: 1.4, wash: 1, grain: 0.6, backgroundBlur: 24,
  ground: 'field', preserveDrawingBuffer: false,
  formIn: true, formSpeed: 1.4, formOut: true,
  material: 'plasma', lightDir: [-0.42, -0.62, 0.66], roughness: 0.28, anisotropy: 0,
  edge: 0, edgeScale: 0.01, edgeSharpness: 0, thickness: 18, tension: 0,
  viscosity: 0.15, stretch: 1.2, flow: 0, opacity: 0.75, frost: 0.2, elevation: 0.55,
  maxSurfaces: 18, background: null,
};

// Overlay cards above the windows: the welcome card, the notification panel
// and toasts. [selector, corner radius, halo] — radii match their CSS. The
// welcome card and the panel grow out of the ▤ button and shrink back into
// it (notifications.js), a scale the engine can't see, so like windows they
// stand on a halo that follows the motion.
const OVERLAYS = [['.os-welcome', 14, true], ['.os-notif', 16, true], ['.os-toast', 8, false]];
const OVERLAY_SEL = OVERLAYS.map(([sel]) => sel).join(', ');

// The engine's context attributes (PlasmaRenderer.create), so the warm-up's
// programs match its own and plasma.js can take the engine's context first.
const CTX = { antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: SETTINGS.preserveDrawingBuffer };

// Shader specialisation. The engine's composite shader holds every material
// it offers (plasma, plus ray-marched crystal and mercury, metal, wood, …),
// picked each frame by a `uMat` uniform, so the GPU compiler has to build
// them all. Pinned as a constant, the compiler drops the unused branches: on
// ANGLE/D3D11 (Windows) that cut the composite's cold compile from 6–10 s to
// ~0.35 s. The engine still sets uMat; a uniform that no longer exists has a
// null location, which WebGL ignores. Applied to the warm-up and, through a
// wrapped shaderSource on its context, to the engine's own compile, so both
// build the same source. If a re-vendored engine renames the declaration,
// this does nothing and the shaders are just slower to compile.
function specializer(mod) {
  const i = Math.max(0, (mod.MATERIALS || []).indexOf(SETTINGS.material));
  return (src) => src.replace('uniform float uMat;', `const float uMat = ${i}.;`);
}

// Shader warm-up. The engine compiles its five programs synchronously when
// it is created; on a cold GPU cache that blocks the page (see specializer).
// Compiled first in a scratch context with KHR_parallel_shader_compile, they
// build off the main thread, report how many are done, and land in the
// browser's program cache, so the engine's own compile takes milliseconds.
// The next visit finds them in the disk cache.
function warmShaders(mod, state) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const gl = mod.makeShaders && canvas.getContext('webgl2', CTX);
  const ext = gl && gl.getExtension('KHR_parallel_shader_compile');
  if (!ext) return Promise.resolve(false); // the engine compiles them itself
  const sh = mod.makeShaders(SETTINGS.maxSurfaces);
  const spec = specializer(mod);
  const shaders = [];
  const shader = (type, src) => {
    const o = gl.createShader(type);
    gl.shaderSource(o, spec(src));
    gl.compileShader(o);
    shaders.push(o);
    return o;
  };
  const progs = [sh.bgFrag, sh.maskFrag, sh.tintFrag, sh.blurFrag, sh.compFrag].map((frag) => {
    const pr = gl.createProgram();
    gl.attachShader(pr, shader(gl.VERTEX_SHADER, mod.vert));
    gl.attachShader(pr, shader(gl.FRAGMENT_SHADER, frag));
    gl.bindAttribLocation(pr, 0, 'p');
    gl.linkProgram(pr);
    return pr;
  });
  state.total = progs.length;
  return new Promise((resolve) => {
    // setTimeout, not rAF: a background tab keeps warming (throttled).
    const poll = () => {
      state.done = progs.filter((pr) => gl.getProgramParameter(pr, ext.COMPLETION_STATUS_KHR)).length;
      if (state.done < progs.length) { setTimeout(poll, 50); return; }
      const ok = progs.every((pr) => gl.getProgramParameter(pr, gl.LINK_STATUS));
      for (const pr of progs) gl.deleteProgram(pr);
      for (const o of shaders) gl.deleteShader(o);
      const lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
      resolve(ok);
    };
    poll();
  });
}

let pre = null;
/**
 * Starts the engine download and then the shader warm-up, when the device can
 * take them. boot.js calls it first thing, so both run while content.json
 * loads. Returns { engine: module or null, ready: settles when the warm-up
 * is over, progress(): 0..1 }.
 */
export function preloadPlasma() {
  if (pre) return pre;
  if (!capable()) {
    pre = { engine: Promise.resolve(null), ready: Promise.resolve(), progress: () => 1 };
    return pre;
  }
  const state = { done: 0, total: 0 };
  const engine = import(ENGINE).catch(() => null);
  pre = {
    engine,
    ready: engine.then((m) => (m ? warmShaders(m, state) : false)).catch(() => false),
    progress: () => (state.total ? state.done / state.total : 0),
  };
  return pre;
}

/**
 * Starts the plasma desktop when the device can take it. Resolves to a
 * controller, or null when the nebula wallpaper stays. Waits for the shader
 * warm-up, then creates the engine and draws its first frame before
 * resolving. boot.js keeps the boot screen up for that while it is quick,
 * and otherwise lifts it; the plasma then fades in over the nebula desktop.
 * `wallpaper` is initWallpaper()'s handle; `store` the OS store.
 */
export async function initPlasma(root, { wallpaper, store } = {}) {
  const { engine, ready } = preloadPlasma();
  const mod = await engine;
  if (!mod) return null;
  await ready;
  // Motion or transparency may have been reduced while warming.
  if (!capable()) return null;

  const html = document.documentElement;
  const theme = () => (html.dataset.echoTheme === 'light' ? 'light' : 'dark');
  const canvas = document.createElement('canvas');
  canvas.className = 'os-plasma-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  root.insertBefore(canvas, root.firstChild);

  const mobileMq = window.matchMedia(MOBILE);
  const quality = () => (mobileMq.matches ? 1.5 : 1);
  const settings = { ...SETTINGS, quality: quality(), theme: theme(), ...look(theme()) };
  // Take the context before the engine does: its getContext then returns
  // this one, whose shaderSource specialises (specializer). An instance
  // property, so the engine's recompile after a context loss gets it too.
  const gl = canvas.getContext('webgl2', CTX);
  if (gl) {
    const spec = specializer(mod);
    const source = gl.shaderSource;
    gl.shaderSource = (sh, src) => source.call(gl, sh, spec(src));
  }
  const ren = mod.PlasmaRenderer.create(canvas, settings);
  if (!ren) { canvas.remove(); return null; }

  html.classList.add('os-plasma');
  const shapes = new Map(); // element -> handle

  // Stars over the field, kept out of the chrome surfaces (windows cover
  // theirs anyway). Those don't move, apart from the icons' few px of lean,
  // so their rects are re-read twice a second rather than every frame.
  let readAt = -1e9; // reset to re-read at once (an overlay came or went)
  if (wallpaper) {
    let rects = [];
    wallpaper.setOverlay(() => {
      const now = performance.now();
      if (now - readAt > 500) {
        readAt = now;
        rects = [];
        for (const el of shapes.keys()) {
          if (el.classList.contains('os-win-halo') && !el.classList.contains('os-card-halo')) continue;
          const r = el.getBoundingClientRect();
          rects.push({ left: r.left - 4, top: r.top - 4, width: r.width + 8, height: r.height + 8 });
        }
      }
      return rects;
    });
  }
  const add = (el, o) => {
    if (!el || shapes.has(el)) return;
    shapes.set(el, ren.register(el, { lean: 0, fuse: true, group: null, ...o }));
  };
  const drop = (el) => {
    const h = shapes.get(el);
    if (h) { h.remove(); shapes.delete(el); }
  };

  // Chrome: the bars never fuse. Desktop icons and the ticker may: they sit
  // just outside the blend distance, separate drops that lean to the pointer.
  // Desktop and mobile chrome are both registered; the hidden set has no box.
  add(root.querySelector('.os-menubar'), { radius: 0, fuse: false, formIn: false, elevation: 0 });
  add(root.querySelector('.os-dock'), { radius: 19, fuse: false, elevation: 0.3 });
  add(root.querySelector('.os-tabbar'), { radius: 0, fuse: false, formIn: false, elevation: 0 });
  for (const t of root.querySelectorAll('.os-desk-icon-tile, .os-home-tile')) add(t, { radius: 14, lean: 4 });
  // The ticker mounts after shell; pick it up when it appears.
  const pickTicker = () => add(root.querySelector('.os-ticker'), { radius: 10 });
  pickTicker();
  const mo = new MutationObserver(pickTicker);
  mo.observe(root.querySelector('.os-desktop') || root, { childList: true });

  // Overlay cards: plasma while shown, so they form in and melt away. Their
  // CSS glass moves in from the edge (os/plasma), leaving a ring where the
  // rim shows; the glass still hides what lies under them (desktop icons).
  function syncOverlays() {
    for (const [sel, radius, proxy] of OVERLAYS) {
      for (const el of root.querySelectorAll(sel)) {
        const gone = el.hidden || el.classList.contains('os-toast-out');
        if (proxy) {
          if (gone) unhaloCard(el);
          else haloCard(el, radius);
        } else if (gone) drop(el);
        else add(el, { radius, fuse: false, elevation: 0 });
      }
    }
    for (const el of [...shapes.keys()]) if (!el.isConnected && el.matches(OVERLAY_SEL)) drop(el);
    for (const el of [...cardHalos.keys()]) if (!el.isConnected) unhaloCard(el);
    readAt = -1e9;
    scheduleCover();
  }
  // Watched where they change: the welcome card comes and goes as a child of
  // root, the panel toggles `hidden`, toasts live in .os-toasts and fade out
  // by class.
  const moOverlay = new MutationObserver(syncOverlays);
  moOverlay.observe(root, { childList: true });
  const notifPanel = root.querySelector('.os-notif');
  if (notifPanel) moOverlay.observe(notifPanel, { attributes: true, attributeFilter: ['hidden'] });
  const toastBox = root.querySelector('.os-toasts');
  if (toastBox) moOverlay.observe(toastBox, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  // A card's motion (notifications.js): its halo follows for that long.
  const onMotion = (e) => { if (e.target.matches && e.target.matches(OVERLAY_SEL)) track(e.target, (e.detail && e.detail.ms) || 0); };
  root.addEventListener('echoos:motion', onMotion);

  // Windows: each shown window has a halo, a hidden box over it (WIN_GAP px
  // larger on every side; 0: the plasma is the window), registered in its
  // place. The engine sizes a surface from
  // offsetWidth/Height, which ignore transforms, so while wm.js plays a
  // window's open/close motion (a transform) the halo's real box is set from
  // the window's visual rect every frame (trackWindow); otherwise from the
  // geometry wm.js writes (layoutChanged). A closing window keeps its halo
  // until it is hidden. No engine shadow: on a window-sized shape it is a
  // grey slab; the window's CSS shadow stays.
  const WIN_GAP = 0;
  const WIN_RADIUS = 14; // --r-win
  const halos = new Map(); // window element -> halo
  const cardHalos = new Map(); // welcome card / panel -> halo
  const cardSize = typeof ResizeObserver === 'function' ? new ResizeObserver(() => placeCards()) : null;
  const newHalo = () => {
    const halo = document.createElement('div');
    halo.className = 'os-win-halo';
    halo.setAttribute('aria-hidden', 'true');
    canvas.after(halo);
    return halo;
  };
  // formIn off, as for a window: the card's motion grows it from ▤.
  function haloCard(el, radius) {
    if (cardHalos.has(el)) return;
    const halo = newHalo();
    halo.classList.add('os-card-halo');
    cardHalos.set(el, halo);
    haloFromRect(el, halo);
    if (cardSize) cardSize.observe(el);
    if (moving(el)) track(el, 0);
    add(halo, { radius, fuse: false, elevation: 0, formIn: false });
  }
  function unhaloCard(el) {
    const halo = cardHalos.get(el);
    if (!halo) return;
    if (cardSize) cardSize.unobserve(el);
    drop(halo);
    halo.remove();
    cardHalos.delete(el);
  }
  // The cards are placed by CSS from the right edge, their halos by left/top:
  // re-place them when the browser window (onResize) or a card's content
  // changes size.
  function placeCards() {
    for (const [el, halo] of cardHalos) haloFromRect(el, halo);
    readAt = -1e9;
    scheduleCover();
  }
  let lastOpen = new Set();
  const winOf = (id) => [...root.querySelectorAll('.os-win')].find((el) => el.dataset.app === id);
  function placeHalo(halo, l, t, w, h, gap) {
    halo.style.left = `${l - gap}px`;
    halo.style.top = `${t - gap}px`;
    halo.style.width = `${w + 2 * gap}px`;
    halo.style.height = `${h + 2 * gap}px`;
  }
  // From the visual rect (transforms included); the gap scales with it.
  function haloFromRect(el, halo) {
    const r = el.getBoundingClientRect();
    const k = el.offsetWidth ? r.width / el.offsetWidth : 1;
    placeHalo(halo, r.left, r.top, r.width, r.height, WIN_GAP * k);
  }
  // From wm.js's inline geometry: no layout read while dragging.
  function haloFromStyle(el, halo) {
    const n = (v) => parseFloat(v) || 0;
    placeHalo(halo, n(el.style.left), n(el.style.top), n(el.style.width), n(el.style.height), WIN_GAP);
  }
  function syncWindows(openIds) {
    if (openIds) lastOpen = openIds;
    for (const el of root.querySelectorAll('.os-win')) {
      const shown = (lastOpen.has(el.dataset.app) || el.classList.contains('is-closing'))
        && !el.classList.contains('os-sheet') && el.style.display !== 'none';
      let halo = halos.get(el);
      if (shown) {
        if (!halo) {
          halo = newHalo();
          halos.set(el, halo);
        }
        haloFromRect(el, halo);
        // Mid-motion (a window opened before the engine was up): follow it.
        if (moving(el)) track(el, 0);
        // formIn off: the open motion grows it from the launcher instead.
        add(halo, { radius: WIN_RADIUS + WIN_GAP, fuse: false, elevation: 0, formIn: false });
      } else if (halo) {
        drop(halo);
        halo.remove();
        halos.delete(el);
      }
    }
    syncPause();
    scheduleCover();
  }

  // The engine draws each surface as the union of its box and a spring
  // chasing it (the viscous trail when a window is dragged). An open/close
  // motion outruns that spring, so the plasma would stay near the window's
  // old size and place: while any motion plays the trail is off (stretch 0,
  // the box is drawn as it is), and back once the last one settles.
  const tracking = new Map(); // window element -> end time
  let trackRaf = 0;
  let resizeEnd = 0; // the trail stays off until then (onResize)
  function setTrail(on) {
    const stretch = on ? SETTINGS.stretch : 0;
    if (settings.stretch === stretch) return;
    settings.stretch = stretch;
    ren.configure(settings);
  }
  // Follows for the motion's length, and on while it is still playing (a
  // late start, a paused animation); then settles on the layout geometry.
  const moving = (el) => el.getAnimations().some((x) => x.playState === 'running' || x.playState === 'paused');
  function stepTrack(now) {
    trackRaf = 0;
    for (const [el, end] of tracking) {
      const card = cardHalos.get(el);
      const halo = halos.get(el) || card;
      if (now <= end || moving(el)) {
        if (halo) haloFromRect(el, halo);
        continue;
      }
      tracking.delete(el);
      if (card) haloFromRect(el, card);
      else if (halo && !el.classList.contains('is-closing')) haloFromStyle(el, halo);
    }
    if (tracking.size || now < resizeEnd) trackRaf = requestAnimationFrame(stepTrack);
    else { setTrail(true); scheduleCover(); }
  }
  function track(el, ms) {
    setTrail(false);
    tracking.set(el, performance.now() + ms + 32);
    if (!trackRaf) trackRaf = requestAnimationFrame(stepTrack);
  }
  // Browser window resized: everything anchored to an edge moves at once, so
  // the plasma moves with it. No trail until wm.js has re-clamped the windows
  // (100 ms after the last event). The engine waits for the resize to end
  // before it re-sizes its canvas, which CSS stretches meanwhile, pulling
  // every surface off its element: have it done now (`applyResize` in the
  // pinned 0.8.0). The event comes before the frame's draw, so no blank frame.
  function onResize() {
    setTrail(false);
    resizeEnd = performance.now() + 200;
    if (!trackRaf) trackRaf = requestAnimationFrame(stepTrack);
    if (typeof ren.applyResize === 'function') ren.applyResize();
    placeCards();
    repaintPaused();
  }
  window.addEventListener('resize', onResize);
  function trackWindow(id, ms) {
    const el = winOf(id);
    if (el) track(el, ms);
  }
  function layoutChanged(id) {
    const el = id && winOf(id);
    const halo = el && halos.get(el);
    // A layout switch turns windows into sheets or back (wm.js apply).
    if (el && el.classList.contains('os-sheet') === !!halo) { syncWindows(); return; }
    if (halo && !tracking.has(el)) haloFromStyle(el, halo);
    scheduleCover();
  }

  // A mobile sheet covers everything between the bars: nothing of the field
  // shows, so the loop stops until the last sheet closes. The engine has no
  // pause of its own, only its hidden-tab stop; this is the same stop (its
  // frame request and clock, `raf`/`last`/`frame` in the pinned 0.8.0).
  const canPause = 'raf' in ren && typeof ren.frame === 'function';
  let paused = false;
  function setPaused(on) {
    if (!canPause || on === paused) return;
    paused = on;
    if (on) { cancelAnimationFrame(ren.raf); ren.raf = 0; }
    else if (!document.hidden && !ren.raf) { ren.last = 0; ren.raf = requestAnimationFrame(ren.frame); }
  }
  // Re-sizing the canvas clears it. Paused, nothing would draw the bars' plasma
  // again until the sheet closes: draw one frame.
  function repaintPaused() {
    if (!paused || document.hidden) return;
    ren.frame(performance.now());
    cancelAnimationFrame(ren.raf);
    ren.raf = 0;
  }
  function syncPause() {
    setPaused([...root.querySelectorAll('.os-win.os-sheet')].some((el) => el.style.display !== 'none'));
  }
  // The engine restarts its loop when the tab shows again; keep a pause.
  const onVisible = () => {
    if (paused && !document.hidden) { cancelAnimationFrame(ren.raf); ren.raf = 0; }
  };
  document.addEventListener('visibilitychange', onVisible);

  // Dock and overlay cards over a window: their material is under that
  // window, so they get their CSS glass back while any open window reaches
  // under them.
  const dock = root.querySelector('.os-dock');
  let coverRaf = 0;
  function scheduleCover() {
    if (coverRaf) return;
    coverRaf = requestAnimationFrame(() => {
      coverRaf = 0;
      const wins = [];
      for (const el of halos.keys()) {
        const r = el.getBoundingClientRect();
        if (r.width) wins.push(r);
      }
      const above = [dock, ...cardHalos.keys(), ...[...shapes.keys()].filter((el) => el.matches(OVERLAY_SEL))];
      for (const el of above) {
        if (!el) continue;
        const d = el.getBoundingClientRect();
        const covered = wins.some((r) => r.right > d.left && r.left < d.right && r.bottom > d.top && r.top < d.bottom);
        el.classList.toggle('is-covered', covered);
      }
    });
  }

  const reconfigure = () => {
    Object.assign(settings, { quality: quality(), theme: theme(), ...look(theme()) });
    ren.configure(settings);
  };
  document.addEventListener('echoos:theme', reconfigure);
  const offStore = store ? store.subscribe(reconfigure) : null;

  // Layout switch (mobile <-> desktop): wm.js turns windows into sheets or
  // back on the same media change; re-sync once it has.
  const onLayoutMq = () => requestAnimationFrame(() => {
    if (stopped) return;
    reconfigure();
    syncWindows();
    repaintPaused();
    readAt = -1e9;
  });
  mobileMq.addEventListener('change', onLayoutMq);
  // Motion or transparency reduced later: hand back to the CSS desktop.
  const prefMqs = ['(prefers-reduced-motion: reduce)', '(prefers-reduced-transparency: reduce)'].map((q) => window.matchMedia(q));
  const onPref = (e) => { if (e.matches) stop(); };
  for (const m of prefMqs) m.addEventListener('change', onPref);

  let stopped = false;
  function stop() {
    if (stopped) return;
    stopped = true;
    mobileMq.removeEventListener('change', onLayoutMq);
    window.removeEventListener('resize', onResize);
    if (cardSize) cardSize.disconnect();
    for (const m of prefMqs) m.removeEventListener('change', onPref);
    document.removeEventListener('visibilitychange', onVisible);
    document.removeEventListener('echoos:theme', reconfigure);
    if (offStore) offStore();
    mo.disconnect();
    moOverlay.disconnect();
    root.removeEventListener('echoos:motion', onMotion);
    cancelAnimationFrame(coverRaf);
    cancelAnimationFrame(trackRaf);
    ren.destroy();
    canvas.remove();
    shapes.clear();
    for (const h of [...halos.values(), ...cardHalos.values()]) h.remove();
    halos.clear();
    cardHalos.clear();
    html.classList.remove('os-plasma');
    for (const el of root.querySelectorAll('.is-covered')) el.classList.remove('is-covered');
    if (wallpaper) wallpaper.setOverlay(null);
  }

  // Frame-rate guard: sample ~3 s of visible frames once things settle; under
  // ~28 fps median (a 30 fps battery-saver cap passes), fall back and remember it
  // for a week so later visits skip the download. A hidden tab pauses the
  // sample rather than failing it.
  setTimeout(() => {
    const gaps = [];
    let last = 0;
    const tick = (t) => {
      if (stopped) return;
      if (document.hidden) { last = 0; requestAnimationFrame(tick); return; }
      if (last) gaps.push(t - last);
      last = t;
      if (gaps.length < 180) { requestAnimationFrame(tick); return; }
      gaps.sort((a, b) => a - b);
      if (gaps[gaps.length >> 1] > 36) { ls.set(PERF_KEY, `off:${Date.now()}`); stop(); }
    };
    requestAnimationFrame(tick);
  }, 1500);

  syncOverlays();
  // First frame drawn (render targets allocated) before the caller reveals.
  // A hidden tab runs no frames: don't hold the boot for it.
  await new Promise((r) => {
    requestAnimationFrame(() => requestAnimationFrame(r));
    setTimeout(r, 300);
  });

  return {
    syncWindows,   // (openIds?) after windows open/close; no arg: re-check
    layoutChanged, // (id) wm.js moved/resized/restacked a window
    trackWindow,   // (id, ms) a window's open/close motion is playing
    stop,
  };
}
