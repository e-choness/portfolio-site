// wm.js — window manager: open/close/focus/drag/resize/z-order/clamp (§6.4).
import { sfx } from './sound.js';
import { winGeom } from './store.js';
import { esc } from './util.js';

export function clamp(v, lo, hi) {
  return Math.min(Math.max(v, lo), hi);
}

export function createWM(root, opts = {}) {
  // opts: { apps, renderers, getSpotlight, onFocus }
  const apps = opts.apps || [];
  const MOBILE = window.matchMedia('(max-width: 760px)');
  const byId = (id) => apps.find((a) => a.id === id);
  const savedGeom = winGeom.load();
  const winEls = new Map();  // id -> DOM element
  const wins = new Map();    // id -> {id, open, x, y, w, h, z, minimized}
  const vw = () => window.innerWidth;
  const vh = () => window.innerHeight;
  let ztop = 2; // `about` opens on boot with z = 2
  let focused = null;

  // --- geometry -----------------------------------------------------------

  // Usable rectangle between the menubar and the dock. Measured, not assumed:
  // the dock's height changes with the tooltip patch and the mobile sheet has
  // its own geometry (see .os-sheet), so hardcoded 84/140 offsets drift.
  function workArea() {
    const top = 46;                                   // menubar (--bar-h) + 6
    const dock = root.querySelector('.os-dock');
    const r = dock && dock.offsetParent ? dock.getBoundingClientRect() : null;
    const bottom = r ? r.top - 10 : vh() - 16;
    return { x: 6, y: top, w: vw() - 12, h: Math.max(240, bottom - top) };
  }

  // Initial sizes are work-area-derived, NOT the raw apps.yml numbers (§6.4).
  function initialSize(app) {
    const a = workArea();
    return { w: Math.min(app.w, a.w - 108), h: Math.min(app.h, a.h) };
  }

  function clampWin(win) {
    const a = workArea();
    win.w = Math.min(win.w, a.w);
    win.h = Math.min(win.h, a.h);
    win.x = clamp(win.x, a.x, a.x + a.w - win.w);
    win.y = clamp(win.y, a.y, a.y + a.h - win.h);
    return win;
  }

  function anchorApp(win, app) {
    if (app.anchor === 'bottom-right') {
      const a = workArea();
      win.x = vw() - win.w - 24;
      win.y = a.y + a.h - win.h - 8;
    }
    return win;
  }

  // First open of a non-boot, non-anchored app: step +28/+28 off the focused
  // window instead of the fixed apps.yml x/y, which piles windows up.
  function cascadeFrom(win, f = focused && wins.get(focused)) {
    const a = workArea();
    const STEP = 28;
    let x = f && f.open ? f.x + STEP : a.x + 104;
    let y = f && f.open ? f.y + STEP : a.y + 16;
    const fitsY = (yy) => yy + win.h <= a.y + a.h;
    // Wrap to the start when the step runs off the work area — unless the
    // window is too tall to fit even there (short screens), in which case
    // wrapping would stack every window on one rect; keep the x step instead
    // and let clampWin pin y.
    if (x + win.w > a.x + a.w || (!fitsY(y) && fitsY(a.y + 16))) { x = a.x + 104; y = a.y + 16; }
    win.x = x; win.y = y;
  }

  function apply(win) {
    const el = winEls.get(win.id);
    if (!el) return;
    if (MOBILE.matches) {
      el.classList.add('os-sheet');
    } else {
      el.classList.remove('os-sheet');
      el.style.left = `${win.x}px`;
      el.style.top = `${win.y}px`;
      el.style.width = `${win.w}px`;
      el.style.height = `${win.h}px`;
    }
    el.style.zIndex = String(win.z + 100);
    if (opts.onLayout) opts.onLayout(win.id);
  }

  // --- building windows ---------------------------------------------------

  function buildWin(app) {
    const el = document.createElement('section');
    // Guide gets a modifier so its window body can zero its padding and pin the
    // action footer flush to the window bottom (audit patch 18, bug 3).
    el.className = `os-win${app.id === 'guide' ? ' os-win-guide' : ''}`;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'false');
    el.setAttribute('aria-label', app.title || app.label);
    el.dataset.app = app.id;
    el.tabIndex = -1;
    el.innerHTML = `
      <header class="os-win-bar">
        <span class="os-win-dot" aria-hidden="true"></span>
        <span class="os-win-title"></span>
        <div class="os-win-actions"></div>
        <button type="button" class="os-win-max" aria-label="Maximize ${esc(app.label)}"></button>
        <button type="button" class="os-win-close" aria-label="Close ${esc(app.label)}"></button>
      </header>
      <div class="os-win-body"></div>
      <div class="os-win-resize" aria-hidden="true"></div>`;
    el.querySelector('.os-win-title').textContent = app.title || app.label;

    const win = {
      id: app.id,
      open: false,
      x: app.x,
      y: app.y,
      w: 0,
      h: 0,
      z: 0,
      minimized: false,
      rendered: false,
      placed: false, // sized/placed against the live work area on first open
      saved: false,  // geometry restored from a previous visit (Patch 82)
      max: null,     // pre-maximize rect {x,y,w,h} while maximized
      teardown: null,
      anim: null,     // the open/close motion playing (Web Animations)
      launcher: null, // the control that opened it: where it closes back to
    };
    const s = initialSize(app);
    win.w = s.w;
    win.h = s.h;
    const g = savedGeom[app.id];
    if (g && [g.x, g.y, g.w, g.h].every(Number.isFinite)) {
      Object.assign(win, { x: g.x, y: g.y, w: Math.max(320, g.w), h: Math.max(240, g.h) });
      win.saved = true;
    }
    clampWin(win);

    // Clicking anywhere in a window focuses it.
    el.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.os-win-close') || e.target.closest('.os-win-resize')) return;
      focus(win.id);
    });

    el.querySelector('.os-win-close').addEventListener('click', (e) => {
      e.stopPropagation();
      closeApp(win.id);
    });
    el.querySelector('.os-win-max').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleMax(win);
    });
    el.querySelector('.os-win-bar').addEventListener('pointerdown', (e) => startDrag(e, win));
    el.querySelector('.os-win-resize').addEventListener('pointerdown', (e) => startResize(e, win));

    el.style.display = 'none';
    root.appendChild(el);
    winEls.set(win.id, el);
    wins.set(win.id, win);
    return win;
  }

  // --- maximize -----------------------------------------------------------

  function setMaxState(win) {
    const el = winEls.get(win.id);
    el.classList.toggle('is-max', !!win.max);
    el.querySelector('.os-win-max').setAttribute('aria-label', `${win.max ? 'Restore' : 'Maximize'} ${byId(win.id).label}`);
  }

  function toggleMax(win) {
    const a = workArea();
    if (win.max) { Object.assign(win, win.max); win.max = null; saveGeom(win); }
    else { win.max = { x: win.x, y: win.y, w: win.w, h: win.h }; Object.assign(win, a); }
    apply(win);
    setMaxState(win);
  }

  // Persist the normal (never the maximized) rect.
  function saveGeom(win) {
    if (MOBILE.matches) return;
    winGeom.save(win.id, win.max || win);
  }

  // --- drag ---------------------------------------------------------------

  // Title-bar double-click is detected here, not with a `dblclick` listener:
  // startDrag captures the pointer on the window, which retargets the click
  // events to the window element so they never reach the bar.
  let lastBarDown = { t: 0, x: 0, y: 0, id: null };

  function startDrag(e, win) {
    if (MOBILE.matches) return;
    if (e.target.closest('button, a, input, select')) return;
    if (resizeActive) return;
    if (e.button !== 0) return;
    focus(win.id);
    const prev = lastBarDown;
    if (prev.id === win.id && e.timeStamp - prev.t < 400 &&
        Math.abs(e.clientX - prev.x) < 6 && Math.abs(e.clientY - prev.y) < 6) {
      lastBarDown = { t: 0, x: 0, y: 0, id: null };
      toggleMax(win);
      return;
    }
    lastBarDown = { t: e.timeStamp, x: e.clientX, y: e.clientY, id: win.id };
    let dx = e.clientX - win.x;
    const dy = e.clientY - win.y;
    const sx = e.clientX;
    const sy = e.clientY;
    const el = winEls.get(win.id);
    el.setPointerCapture(e.pointerId);
    el.classList.add('os-dragging');
    document.body.classList.add('os-dragging-cursor');

    let moved = false;
    const move = (ev) => {
      moved = true;
      // Dragging a maximized window restores it under the cursor, keeping the
      // cursor at the same relative x on the title bar. Wait for real movement
      // so the two pointerdowns of a title-bar double-click don't restore it.
      if (win.max) {
        if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) < 4) return;
        const rel = dx / win.w;
        win.w = win.max.w;
        win.h = win.max.h;
        win.max = null;
        setMaxState(win);
        dx = Math.round(rel * win.w);
      }
      // Loose bounds: partly under the dock is fine, the title bar is not.
      const a = workArea();
      win.x = clamp(ev.clientX - dx, -win.w + 80, vw() - 60);
      win.y = clamp(ev.clientY - dy, 42, a.y + a.h - 40);
      apply(win);
    };
    const up = (ev) => {
      el.classList.remove('os-dragging');
      document.body.classList.remove('os-dragging-cursor');
      if (moved) saveGeom(win);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      try { el.releasePointerCapture(ev.pointerId); } catch {}
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }

  // --- resize -------------------------------------------------------------

  let resizeActive = false;

  function startResize(e, win) {
    if (MOBILE.matches) return;
    e.preventDefault();
    e.stopPropagation();
    resizeActive = true;
    focus(win.id);
    // Resizing a maximized window keeps its current rect as the new normal.
    if (win.max) { win.max = null; setMaxState(win); }
    const sx = e.clientX;
    const sy = e.clientY;
    const sw = win.w;
    const sh = win.h;
    const el = winEls.get(win.id);
    el.setPointerCapture(e.pointerId);
    el.classList.add('os-resizing');

    const move = (ev) => {
      const a = workArea();
      win.w = clamp(sw + ev.clientX - sx, 320, vw() - win.x - 8);
      win.h = clamp(sh + ev.clientY - sy, 240, a.y + a.h - win.y);
      apply(win);
    };
    const up = (ev) => {
      resizeActive = false;
      el.classList.remove('os-resizing');
      saveGeom(win);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      try { el.releasePointerCapture(ev.pointerId); } catch {}
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }

  // --- open / close / focus ----------------------------------------------

  function renderBody(win, app) {
    // Call previous teardown if registered
    if (win.teardown) {
      win.teardown();
      win.teardown = null;
    }

    const body = winEls.get(win.id).querySelector('.os-win-body');
    const titlebar = winEls.get(win.id).querySelector('.os-win-actions');
    body.innerHTML = '';
    if (titlebar) titlebar.innerHTML = '';
    const renderer = opts.renderers && opts.renderers[app.id];
    if (renderer) {
      const result = renderer(body, {
        app,
        content: opts.content || null,
        wm: api,
        store: opts.store,
        toast: opts.toast,
        sfx,
        titlebar,
      });
      // Store teardown function if renderer returned one
      if (typeof result === 'function') {
        win.teardown = result;
      }
    }
    win.rendered = true;
  }

  // --- open/close motion ---------------------------------------------------
  // A window grows out of the control that opened it (dock or tab bar item,
  // desktop or home icon, spotlight row, link) and shrinks back into it on
  // close, or into its dock item on minimize; with no launcher on screen it
  // falls back to the dock item, then to a short fade. Transform and opacity
  // only (Web Animations, so a reopen mid-close just cancels). Mobile sheets
  // keep their CSS slide (os/motion); reduced motion gets none.
  // opts.onAnimate(id, ms) lets the plasma halo follow (plasma.js).
  const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)');
  const WIN_IN = 'cubic-bezier(0.2, 0.9, 0.25, 1)';
  const WIN_OUT = 'cubic-bezier(0.45, 0, 0.75, 0.35)';
  let lastPress = null;
  const press = (e) => { lastPress = { el: e.target, t: performance.now() }; };
  root.addEventListener('pointerdown', press, true);
  root.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') press(e); }, true);
  const LAUNCHER = '.os-dock-item, .os-desk-icon, .os-tabbar-item, .os-home-item, button, a, [role="button"], [role="option"], li';
  const dockItem = (id) => root.querySelector(`.os-dock-item[data-app="${id}"]`);
  function launcherFor(id) {
    if (lastPress && performance.now() - lastPress.t < 1500 && lastPress.el.isConnected) {
      const l = lastPress.el.closest(LAUNCHER);
      const own = winEls.get(id);
      if (l && !(own && own.contains(l))) return l;
    }
    return dockItem(id);
  }
  // A launcher's visible rect (its tile when it has one), or null.
  function rectOf(l) {
    if (!l || !l.isConnected) return null;
    const t = l.querySelector('.os-dock-tile, .os-desk-icon-tile, .os-tabbar-tile, .os-home-tile') || l;
    const r = t.getBoundingClientRect();
    return r.width && r.height && r.bottom > 0 && r.top < innerHeight ? r : null;
  }
  const animates = () => !REDUCED.matches && !MOBILE.matches && typeof Element.prototype.animate === 'function';
  // The transform taking the window (at its layout rect) onto rect r.
  function onto(win, r) {
    const s = Math.max(0.04, Math.min(0.5, r.width / win.w));
    const dx = r.left + r.width / 2 - (win.x + win.w / 2);
    const dy = r.top + r.height / 2 - (win.y + win.h / 2);
    return `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${s.toFixed(3)})`;
  }
  function stopMotion(win) {
    if (!win.anim) return;
    const a = win.anim;
    win.anim = null;
    a.cancel();
    winEls.get(win.id).classList.remove('is-closing');
  }
  function playOpen(win) {
    stopMotion(win);
    win.launcher = launcherFor(win.id);
    if (!animates()) return;
    const el = winEls.get(win.id);
    const from = rectOf(win.launcher);
    const kf = from
      ? [{ transform: onto(win, from), opacity: 0 }, { opacity: 1, offset: 0.3 }, { transform: 'none', opacity: 1 }]
      : [{ transform: 'translateY(8px) scale(0.985)', opacity: 0 }, { transform: 'none', opacity: 1 }];
    const ms = from ? 340 : 220;
    const a = el.animate(kf, { duration: ms, easing: WIN_IN });
    win.anim = a;
    a.onfinish = () => { if (win.anim === a) win.anim = null; };
    if (opts.onAnimate) opts.onAnimate(win.id, ms);
  }
  // Plays the window into `target` (or a fade), then calls hide().
  function playClose(win, target, hide) {
    stopMotion(win);
    if (!animates()) { hide(); return; }
    const el = winEls.get(win.id);
    const to = rectOf(target);
    const kf = to
      ? [{ transform: 'none', opacity: 1 }, { opacity: 1, offset: 0.55 }, { transform: onto(win, to), opacity: 0 }]
      : [{ transform: 'none', opacity: 1 }, { transform: 'scale(0.96)', opacity: 0 }];
    const ms = to ? 260 : 160;
    el.classList.add('is-closing');
    // fill: held at the end until hidden, so no frame shows it back in place
    const a = el.animate(kf, { duration: ms, easing: WIN_OUT, fill: 'forwards' });
    win.anim = a;
    a.onfinish = () => {
      if (win.anim !== a) return;
      win.anim = null;
      hide();
      el.classList.remove('is-closing');
      a.cancel();
      if (opts.onHidden) opts.onHidden(win.id);
    };
    if (opts.onAnimate) opts.onAnimate(win.id, ms);
  }

  function openApp(id, { silent = false } = {}) {
    const app = byId(id);
    if (!app) return;
    if (opts.notifications) {
      opts.notifications.closePanel();
      opts.notifications.dismissWelcome();
    }
    let win = wins.get(id);
    if (!win) win = buildWin(app);
    // Windows are pre-built before the dock exists, so the build-time size
    // can't see it: size and clamp against the real work area on first open.
    if (!win.placed) {
      // A saved layout skips sizing + cascade; clampWin pulls a rect saved on
      // a larger monitor into the current work area.
      if (!win.saved) {
        Object.assign(win, initialSize(app));
        if (!app.open_on_boot && !app.anchor) cascadeFrom(win);
      }
      clampWin(win);
      win.placed = true;
    }
    if (win.max) {
      Object.assign(win, workArea()); // the viewport may have changed while closed
    } else if (app.anchor === 'bottom-right') {
      anchorApp(win, app);
      clampWin(win);
    }
    win.open = true;
    win.minimized = false;
    win.z = ++ztop;
    const el = winEls.get(id);
    el.style.display = 'flex';
    el.hidden = false;
    apply(win);
    if (!win.rendered) {
      renderBody(win, app);
    }
    focus(id);
    playOpen(win);
    if (!silent) sfx.open();
    notifyWindowsChanged();
  }

  function closeApp(id) {
    const win = wins.get(id);
    if (!win || !win.open) return;
    win.open = false;
    win.minimized = false;
    const el = winEls.get(id);
    // The body is torn down once the window has shrunk away, so it doesn't
    // empty mid-motion; a reopen before then cancels both.
    playClose(win, rectOf(win.launcher) ? win.launcher : dockItem(id), () => {
      if (win.open) return;
      if (win.teardown) {
        win.teardown();
        win.teardown = null;
        win.rendered = false;
      }
      el.style.display = 'none';
      el.hidden = true;
    });
    if (focused === id) {
      focused = null;
      if (opts.onFocus) opts.onFocus(focused);
    }
    sfx.close();
    notifyWindowsChanged();
  }

  function minimizeApp(id) {
    const win = wins.get(id);
    if (!win) return;
    win.minimized = true;
    win.open = false;
    const el = winEls.get(id);
    playClose(win, dockItem(id), () => {
      if (!win.open) el.style.display = 'none';
    });
    if (focused === id) {
      focused = null;
      if (opts.onFocus) opts.onFocus(focused);
    }
    notifyWindowsChanged();
  }

  function toggleApp(id) {
    const win = wins.get(id);
    if (win && win.open && !win.minimized) {
      minimizeApp(id);
    } else {
      openApp(id);
    }
  }

  function focus(id) {
    const win = wins.get(id);
    if (!win) return;
    if (focused !== id) {
      focused = id;
      win.z = ++ztop;
      apply(win);
      // `is-focused` styles the active window (os/finish): its rim and title.
      for (const [wid, wel] of winEls) wel.classList.toggle('is-focused', wid === id);
    }
    const el = winEls.get(id);
    el.hidden = false;
    // No re-insert here: remove+reinsert restarts the `winin` CSS animation on
    // every pointerdown (blink + swallowed clicks). Stacking is handled by the
    // z-index set in apply().
    if (document.activeElement !== el) el.focus({ preventScroll: true });
    if (opts.onFocus) opts.onFocus(id);
  }

  function getFocused() {
    if (!focused) return null;
    const win = wins.get(focused);
    return win && win.open ? win : null;
  }

  // --- reset-windows: forget saved geometry, back to defaults -------------

  function resetWindows() {
    winGeom.clear();
    let prev = null;
    const open = [...wins.values()].filter((w) => w.open).sort((p, q) => p.z - q.z);
    for (const win of wins.values()) {
      const app = byId(win.id);
      win.saved = false;
      win.max = null;
      setMaxState(win);
      Object.assign(win, { x: app.x, y: app.y }, initialSize(app));
      // Closed windows get first-open placement (cascade) next time.
      win.placed = win.open;
    }
    for (const win of open) {
      const app = byId(win.id);
      if (app.anchor) anchorApp(win, app);
      else if (!app.open_on_boot) cascadeFrom(win, prev);
      clampWin(win);
      apply(win);
      prev = win;
    }
  }

  // --- viewport resize: re-clamp every open window ------------------------

  function reclampAll() {
    for (const win of wins.values()) {
      if (!win.open) continue;
      if (win.max) {
        Object.assign(win, workArea());
      } else {
        if (byId(win.id) && byId(win.id).anchor === 'bottom-right') anchorApp(win, byId(win.id));
        clampWin(win);
      }
      apply(win);
    }
  }
  let resizeTimer = 0;
  function onResize() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(reclampAll, 100);
  }
  window.addEventListener('resize', onResize);

  // --- keyboard -----------------------------------------------------------

  // Alt+` / Alt+Shift+` cycle focus through open, non-minimized windows. The
  // ring is snapshotted in z-order when a cycle starts — focusing raises z, so
  // re-sorting on every press would just bounce between the top two.
  let cycle = null; // { ids, idx, last }
  let kbTimer = 0;
  function cycleWindows(dir) {
    const f = getFocused();
    if (!cycle || !f || f.id !== cycle.last) {
      const ids = [...wins.values()].filter((w) => w.open && !w.minimized).sort((p, q) => p.z - q.z).map((w) => w.id);
      cycle = { ids, idx: f ? ids.indexOf(f.id) : ids.length - 1, last: null };
    }
    const n = cycle.ids.length;
    cycle.idx = (cycle.idx + dir + n) % n;
    const id = cycle.ids[cycle.idx];
    cycle.last = id;
    focus(id);
    const el = winEls.get(id);
    for (const w of winEls.values()) w.classList.remove('is-kbfocus');
    el.classList.add('is-kbfocus');
    clearTimeout(kbTimer);
    kbTimer = setTimeout(() => el.classList.remove('is-kbfocus'), 600);
  }

  function onKey(e) {
    const spot = opts.getSpotlight ? opts.getSpotlight() : null;

    if (e.altKey && e.code === 'Backquote' && !MOBILE.matches) {
      const t = e.target;
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') && !t.classList.contains('os-term-input');
      if (typing || !api.isAnyOpen()) return;
      e.preventDefault();
      cycleWindows(e.shiftKey ? -1 : 1);
      return;
    }

    if (e.key === 'Escape') {
      if (opts.notifications && opts.notifications.isOpen()) {
        opts.notifications.closePanel();
        e.preventDefault();
        return;
      }
      if (spot && spot.isOpen()) {
        spot.close();
        e.preventDefault();
        return;
      }
      const f = getFocused();
      if (f) closeApp(f.id);
      return;
    }

    if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      if (spot) spot.toggle();
      return;
    }

    if (e.key === 'Tab') {
      const f = getFocused();
      if (!f) return;
      const el = winEls.get(f.id);
      if (!el.contains(document.activeElement)) return;
      const focusables = Array.from(
        el.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')
      ).filter((n) => !n.disabled && n.offsetParent !== null);
      if (!focusables.length) {
        e.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        last.focus();
        e.preventDefault();
      } else if (!e.shiftKey && document.activeElement === last) {
        first.focus();
        e.preventDefault();
      }
    }
  }
  window.addEventListener('keydown', onKey);

  // --- notify dock of window changes ------

  function notifyWindowsChanged() {
    const openIds = new Set();
    const minIds = new Set();
    for (const win of wins.values()) {
      if (win.open && !win.minimized) openIds.add(win.id);
      else if (win.minimized) minIds.add(win.id);
    }
    if (opts.onWindowsChanged) {
      opts.onWindowsChanged(openIds, minIds);
    }
  }

  // --- api ----------------------------------------------------------------

  const api = {
    openApp,
    closeApp,
    minimizeApp,
    toggleApp,
    focusApp: focus,
    isOpen: (id) => {
      const win = wins.get(id);
      return !!(win && win.open && !win.minimized);
    },
    isAnyOpen: () => {
      for (const win of wins.values()) {
        if (win.open && !win.minimized) return true;
      }
      return false;
    },
    getFocused,
    resetWindows,
    getTitlebar(id) {
      const el = winEls.get(id);
      return el ? el.querySelector('.os-win-actions') : null;
    },
    setContent(content) {
      opts.content = content;
      // Force re-render on all windows
      for (const win of wins.values()) {
        win.rendered = false;
        if (win.open) renderBody(win, byId(win.id));
      }
    },
    destroy() {
      clearTimeout(resizeTimer);
      clearTimeout(kbTimer);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKey);
      for (const el of winEls.values()) el.remove();
      winEls.clear();
      wins.clear();
    },
  };

  // Pre-build every window so the map exists up front (sizes clamped at build).
  for (const app of apps) buildWin(app);

  return api;
}
