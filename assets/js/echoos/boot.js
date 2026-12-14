// boot.js — entry point for the OS route (§6.1).
// Loaded as <script type="module"> after games.js. Reads #echoos-root, shows
// the boot screen with a progress bar that follows the real loading (see
// "boot progress"), loads content.json, wires wallpaper, window manager,
// shell, spotlight and the app renderers under the boot screen, then lifts it.
import { store } from './store.js';
import { beep } from './sound.js';
import { initWallpaper } from './wallpaper.js';
import { initPlasma, preloadPlasma } from './plasma.js';
import { initNotifications } from './notifications.js';
import { initSpotlight } from './spotlight.js';
import { createWM } from './wm.js';
import { initShell } from './shell.js';
import { createTerminal } from './terminal.js';
import { renderGuide } from './guide.js';
import { renderAbout } from './apps/about.js';
import { renderExperience } from './apps/experience.js';
import { renderProjects } from './apps/projects.js';
import { renderSkills } from './apps/skills.js';
import { renderStats } from './apps/stats.js';
import { initTicker } from './ticker.js';
import { renderBlog } from './apps/blog.js';
import { renderArcade } from './apps/arcade.js';
import { renderNotFound } from './apps/notfound.js';
import { readRoute, writeRoute, onItemChange } from './router.js';
import { trackView, trackEvent } from './analytics.js';

const root = document.getElementById('echoos-root');
if (!root) throw new Error('EchoOS: #echoos-root not found');

// The saved theme and accent are already applied: _layouts/os.html does it in
// <head>, before first paint.
const firstVisit = !store.get().visited;
store.set({ visited: true });

const boot = document.createElement('div');
boot.className = 'os-boot';
boot.innerHTML = `
  <div class="os-boot-mark">
    <span class="os-boot-square"></span>
    <span class="os-boot-word">EchoOS</span>
    <span class="os-boot-caret"></span>
  </div>
  <div class="os-boot-track"><div class="os-boot-fill"></div></div>
  <div class="os-boot-text">booting portfolio environment — click to skip</div>`;
root.appendChild(boot);

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
// One painted frame; a hidden tab (no rAF) moves on after 100ms.
const frame = () => new Promise((r) => {
  requestAnimationFrame(() => r());
  setTimeout(r, 100);
});
let bootResolved = false;

// ── boot progress ─────────────────────────────────────────────────────────
// The bar shows real work: content.json by the byte, then the desktop being
// built, fonts and images decoded, and the plasma shaders compiled, all while
// the boot screen still covers the page, so nothing is left to stall the
// first seconds after it lifts. A first visit keeps its 1.15s boot as a
// minimum: the bar shows min(work done, time elapsed), never more than done.
const bootFill = boot.querySelector('.os-boot-fill');
const bootText = boot.querySelector('.os-boot-text');
const bootStart = performance.now();
const hashRoute = location.hash.replace(/^#\/?/, '');
const MIN_BOOT = firstVisit && !hashRoute && !root.dataset.notfound ? 1150 : 0;
const PLASMA_WAIT = 2000; // ms from boot start the reveal may wait for plasma
let bootDone = 0; // 0..1, work done
const stages = []; // [progress, label]: a label shows once the bar reaches it
let barRaf = 0;
let label = '';
function paintBar() {
  barRaf = 0;
  const t = MIN_BOOT ? Math.min(1, (performance.now() - bootStart) / MIN_BOOT) : 1;
  const shown = Math.min(bootDone, t);
  bootFill.style.transform = `scaleX(${shown.toFixed(3)})`;
  const now = stages.filter(([at]) => at <= shown + 1e-6).pop();
  if (now && now[1] !== label) { label = now[1]; bootText.textContent = `${label} — click to skip`; }
  if (shown < bootDone && !bootResolved) barRaf = requestAnimationFrame(paintBar);
}
function progress(p, stage) {
  bootDone = Math.max(bootDone, Math.min(1, p));
  if (stage) stages.push([bootDone, stage]);
  if (!barRaf) paintBar();
}

// content.json, reporting bytes as they arrive. Content-Length is the
// transferred size, so a compressed response reaches it early: clamped.
async function fetchContent(url, onBytes) {
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    const total = Number(r.headers.get('content-length')) || 0;
    if (!r.body || !total) return await r.json();
    const reader = r.body.getReader();
    const chunks = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      onBytes(Math.min(1, got / total));
    }
    const all = new Uint8Array(got);
    let at = 0;
    for (const c of chunks) { all.set(c, at); at += c.length; }
    return JSON.parse(new TextDecoder().decode(all));
  } catch {
    return null;
  }
}

// Images the first view shows (open windows, the welcome card's portrait),
// decoded before the reveal. Lazy images are skipped: they load on scroll.
function decodeImages(extra = []) {
  const imgs = [...root.querySelectorAll('.os-win:not([hidden]) img')].filter((i) => i.loading !== 'lazy');
  const jobs = [...imgs, ...extra].map((i) => (i.decode ? i.decode().catch(() => {}) : null));
  return Promise.race([Promise.all(jobs), delay(1500)]);
}

function finishBoot() {
  if (bootResolved) return;
  bootResolved = true;
  boot.classList.add('os-boot-done');
  setTimeout(() => boot.remove(), 300);
}

boot.addEventListener('click', finishBoot);

async function main() {
  // The plasma engine (capable desktops only) downloads alongside content.json,
  // then starts compiling its shaders.
  const plasma = preloadPlasma();
  progress(0.04, 'fetching content');
  const content = await fetchContent(root.dataset.content, (f) => progress(0.04 + f * 0.44));

  // 404.html is this same layout with data-notfound: remember the path that
  // didn't resolve, then show the desktop's real address so deep links and
  // reloads from here work.
  let missing = null;
  if (root.dataset.notfound) {
    const base = root.dataset.base || '';
    missing = location.pathname.slice(base.length) + location.search;
    history.replaceState(null, '', `${base}/`);
  }

  const route = missing ? null : resolveRoute(readRoute(true), content);

  // Build the whole desktop under the boot screen (one long task), after a
  // frame so the bar shows where it is.
  progress(0.5, 'building desktop');
  await frame();
  const os = initOS(content || {}, route, missing);

  // The windows' text asks for its font weights on first layout; wait for
  // those and for the images in view.
  progress(0.66, 'loading fonts and images');
  await frame();
  const portrait = content && content.profile && content.profile.portrait;
  const extra = [];
  if (portrait && missing === null) { const img = new Image(); img.src = portrait; extra.push(img); }
  await Promise.all([document.fonts ? document.fonts.ready : null, decodeImages(extra)]);

  // Plasma: shaders compiled and first frame drawn before the reveal, when
  // that fits in the budget. A cold GPU cache needs seconds (the bar follows
  // the programs as they finish); past PLASMA_WAIT the desktop shows with the
  // nebula, still compiling off the main thread, and the plasma fades in
  // when done.
  progress(0.82, 'compiling shaders');
  let settled = false;
  os.plasmaReady.then(() => { settled = true; });
  while (!settled && performance.now() - bootStart < PLASMA_WAIT) {
    progress(0.82 + 0.16 * plasma.progress());
    await delay(50);
  }
  if (settled) await frame();

  progress(1, 'ready');
  const left = MIN_BOOT - (performance.now() - bootStart);
  if (left > 0) await delay(left);
  finishBoot();
  os.afterBoot();
}

// A route counts only if it names a known app — and, for blog/proj, a known
// item. Anything else is ignored silently (normal boot). An unknown Arcade id
// still opens the Arcade, which shows its grid.
function resolveRoute(r, content) {
  if (!r || !content) return null;
  // Old one-page anchors (#about, #experience, …) from links shared before EchoOS.
  const legacy = { home: null, experience: 'exp', projects: 'proj', education: 'about' };
  if (r.app in legacy) {
    if (!legacy[r.app]) return null;
    r = { app: legacy[r.app], item: r.app === 'education' ? 'education' : r.item };
  }
  // The Resume app became a tab of Experience; keep old #/resume links working.
  if (r.app === 'resume') r = { app: 'exp', item: 'resume' };
  // Contact became a section of About → Profile.
  if (r.app === 'contact') r = { app: 'about', item: 'contact' };
  if (!(content.apps || []).some((a) => a.id === r.app && !a.system)) return null;
  if (r.item) {
    if (r.app === 'blog' && !(content.posts || []).some((p) => p.slug === r.item)) return null;
    if (r.app === 'proj' && !(content.projects || []).some((p) => p.slug === r.item)) return null;
    if (r.app === 'exp' && r.item !== 'resume') return null;
    if (r.app === 'about' && r.item !== 'contact' && r.item !== 'education') return null;
  }
  return r;
}

const ITEM_EVENTS = {
  blog: (item) => ['echoos:open-post', { slug: item }],
  proj: (item) => ['echoos:open-project', { slug: item }],
  arcade: (item) => ['echoos:open-game', { id: item }],
  exp: (item) => ['echoos:set-exp-tab', { tab: item }],
  about: (item) => ['echoos:set-about-tab', item === 'education' ? { tab: 'education' } : { tab: 'profile', section: 'contact' }],
};

function initOS(content, route = null, missing = null) {
  const apps = content.apps || [];
  // System apps (the 404 window) never appear in Spotlight or the terminal.
  const launchable = apps.filter((a) => !a.system);

  // Visit counting (analytics.js): one view per load, then one per post or
  // project opened, one event per game started or resume shown.
  const openedApps = new Set();
  trackView(missing !== null ? '/404' : '/', missing !== null ? missing : 'Desktop');
  const titleOf = (list, slug) => ((list || []).find((x) => x.slug === slug) || {}).title;
  onItemChange((app, item) => {
    if (app === 'blog') trackView(`/blog/${item}`, titleOf(content.posts, item));
    else if (app === 'proj') trackView(`/projects/${item}`, titleOf(content.projects, item));
    else if (app === 'arcade') trackEvent(`game:${item}`);
    else if (app === 'exp' && item === 'resume') trackEvent('resume:view');
  });

  const notifications = initNotifications(root, {
    copy: content.notifications,
    portrait: content.profile && content.profile.portrait,
    stats: (content.profile && content.profile.stats) || [],
    onTour: () => wm.openApp('guide'),
  });
  const shellRef = { current: null };
  const plasmaRef = { current: null };
  let term = null;
  let spotlight = null;

  const wm = createWM(root, {
    apps,
    content,
    store,
    notifications,
    toast: (msg, opts) => notifications.toast(msg, opts),
    getSpotlight: () => spotlight,
    onFocus: (id) => {
      // System apps (the 404 window) get no address; the URL stays at the desktop.
      writeRoute(launchable.some((a) => a.id === id) ? id : null);
      if (shellRef.current) shellRef.current.setFocusedApp(id);
      if (id === 'term' && term) term.focusInput();
    },
    // Plasma halos follow window geometry and the open/close motion.
    onLayout: (id) => { if (plasmaRef.current) plasmaRef.current.layoutChanged(id); },
    onAnimate: (id, ms) => { if (plasmaRef.current) plasmaRef.current.trackWindow(id, ms); },
    onHidden: () => { if (plasmaRef.current) plasmaRef.current.syncWindows(); },
    onWindowsChanged: (openIds, minIds) => {
      if (shellRef.current) shellRef.current.setOpenApps(openIds, minIds);
      if (plasmaRef.current) plasmaRef.current.syncWindows(openIds);
      // Count each window as it opens (not on focus changes or re-renders).
      for (const id of openIds) {
        if (!openedApps.has(id) && launchable.some((a) => a.id === id)) trackEvent(`app:${id}`);
      }
      openedApps.clear();
      for (const id of openIds) openedApps.add(id);
    },
    renderers: {
      about: renderAbout,
      exp: renderExperience,
      proj: renderProjects,
      skills: renderSkills,
      stats: renderStats,
      blog: renderBlog,
      arcade: renderArcade,
      guide: (bodyEl, ctx) => renderGuide(bodyEl, { wm, openSpotlight: () => spotlight.toggle(), content: ctx.content }),
      notfound: (bodyEl) => renderNotFound(bodyEl, { path: missing, wm, openSpotlight: () => spotlight.toggle() }),
      term: (bodyEl, ctx) => {
        if (!term) term = createTerminal(content, wm, { apps: launchable });
        term.mount(bodyEl);
      },
    },
  });

  // Wallpaper after wm: the reduced-motion static frame renders synchronously
  // and queries wm.isAnyOpen() for the calm factor — wm must exist first.
  const wallpaper = initWallpaper(root, { isAnyOpen: () => wm.isAnyOpen() });

  spotlight = initSpotlight(root, {
    apps: launchable,
    content,
    wm,
    store,
    onOpenResult: (it) => {
      if (it.kind === 'project') wm.openApp('proj');
      else if (it.kind === 'post') {
        wm.openApp('blog');
        // The blog window renders synchronously on openApp; tell it which
        // post to open via a document-level event (a CustomEvent fired on
        // `root` never reaches the window's body, which is a descendant).
        document.dispatchEvent(new CustomEvent('echoos:open-post', { detail: { slug: it.id } }));
      }
    },
  });

  const shell = initShell(root, {
    apps,
    wm,
    notifications,
    onSpotlight: () => spotlight.toggle(),
  });
  shellRef.current = shell;

  // Desktop telemetry panel under the desktop icons; opens the Stats app.
  initTicker(root, { content, onOpen: () => wm.openApp('stats') });

  // Plasma desktop (plasma.js): on capable desktops the plasma-ui engine takes
  // over from the nebula once its shaders are compiled (see preloadPlasma);
  // elsewhere this resolves null and nothing changes. Windows already open by
  // then are picked up here. A failure leaves the nebula desktop.
  const plasmaReady = initPlasma(root, { wallpaper, store }).then((p) => {
    if (!p) return;
    plasmaRef.current = p;
    p.syncWindows(new Set(apps.filter((a) => wm.isOpen(a.id)).map((a) => a.id)));
  }).catch((e) => console.warn('EchoOS: plasma desktop unavailable', e));

  function openRoute(r) {
    wm.openApp(r.app);
    const ev = r.item && ITEM_EVENTS[r.app] && ITEM_EVENTS[r.app](r.item);
    if (ev) document.dispatchEvent(new CustomEvent(ev[0], { detail: ev[1] }));
  }

  // Posts and projects still have their own URLs (/blog/…/slug/, /projects/slug/),
  // but those are only redirect stubs now. Links to them inside the OS (chapter
  // links in posts, project write-ups, the resume) open the item in its window
  // instead of loading the stub. Modified clicks (new tab etc.) are left alone.
  // The resume download counts however it's clicked (including new-tab clicks).
  const onResumeDownload = (e) => {
    if (e.target.closest('.os-resume-dl')) trackEvent('resume:download');
  };
  root.addEventListener('click', onResumeDownload);
  root.addEventListener('auxclick', onResumeDownload);

  const inApp = new Map();
  for (const p of content.posts || []) if (p.url) inApp.set(p.url, { app: 'blog', item: p.slug });
  for (const p of content.projects || []) if (p.url) inApp.set(p.url, { app: 'proj', item: p.slug });
  root.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest('a[href]');
    if (!a) return;
    let u;
    try { u = new URL(a.href, location.href); } catch { return; }
    if (u.origin !== location.origin) return;
    const path = u.pathname.endsWith('/') ? u.pathname : `${u.pathname}/`;
    const r = inApp.get(path);
    if (!r) return;
    e.preventDefault();
    openRoute(r);
  });

  // about opens on boot (§6.4) — unless a deep link names another window, or
  // this is the 404 page.
  if (missing !== null) wm.openApp('notfound');
  else if (route) openRoute(route);
  else wm.openApp('about');

  // Pasted links in an already-open tab.
  window.addEventListener('hashchange', () => {
    const r = resolveRoute(readRoute(), content);
    if (r) openRoute(r);
  });

  return {
    // boot.js reveals once this settles (shaders compiled, first frame drawn).
    plasmaReady,
    // Post-boot welcome toast (prototype finishBoot): two-tone chirp + 9s
    // auto-hide, once the boot screen lifts. Not on the 404 page, where it
    // would cover the error window.
    afterBoot() {
      if (missing !== null) return;
      beep(660, 0.08);
      setTimeout(() => beep(880, 0.1), 110);
      notifications.welcome();
    },
  };
}

main();
