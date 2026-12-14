// wallpaper.js — canvas nebula (§6.8), faithful to the prototype render
// (EchoOS.dc.html lines 756-797): starfield dots (r .8–2.3, hue 246–294),
// connecting lines within 90px, 3 drifting radial-gradient blobs. The `calm`
// factor eases the whole scene to 0.22 whenever any window is open (0.22 slow
// drift behind the desktop) and back to 1 when the desktop is clear. Default
// particle count 110 (0–240), honours prefers-reduced-motion (single static
// frame), pauses the RAF loop when the tab is hidden.
// Colours are prebuilt: lines in LINE_STEPS alpha steps (hue 260, the middle
// of the band), dots in HUE_BANDS hues across 240–280. Each dot sits on a
// soft halo: a small prerendered radial-gradient sprite per theme and hue band,
// stamped with drawImage (no per-frame shadowBlur, which blurs the whole path).
const LINE_STEPS = 6;
const HUE_BANDS = 4;
const STYLES = Object.fromEntries(['light', 'dark'].map((theme) => {
  const dark = theme === 'dark';
  return [theme, {
    lines: Array.from({ length: LINE_STEPS }, (_, k) =>
      `hsla(260,42%,${dark ? 70 : 38}%,${(((k + 0.5) / LINE_STEPS) * (dark ? 0.12 : 0.09)).toFixed(4)})`),
    dots: Array.from({ length: HUE_BANDS }, (_, k) =>
      `hsla(${245 + k * 10},46%,${dark ? 76 : 36}%,${dark ? 0.55 : 0.4})`),
  }];
}));

const GLOW_PX = 32;   // sprite size; drawn at GLOW_SCALE × the dot radius
const GLOW_SCALE = 6;
let glowSprites = null;
const glows = (theme) => {
  if (!glowSprites) glowSprites = Object.fromEntries(['light', 'dark'].map((t) => {
    const dark = t === 'dark';
    return [t, Array.from({ length: HUE_BANDS }, (_, k) => {
      const c = document.createElement('canvas');
      c.width = c.height = GLOW_PX;
      const g = c.getContext('2d');
      const h = GLOW_PX / 2;
      const grad = g.createRadialGradient(h, h, 0, h, h, h);
      const hue = 245 + k * 10;
      grad.addColorStop(0, `hsla(${hue},70%,${dark ? 80 : 58}%,${dark ? 0.4 : 0.28})`);
      grad.addColorStop(0.35, `hsla(${hue},70%,${dark ? 74 : 58}%,${dark ? 0.14 : 0.1})`);
      grad.addColorStop(1, `hsla(${hue},70%,${dark ? 70 : 58}%,0)`);
      g.fillStyle = grad;
      g.fillRect(0, 0, GLOW_PX, GLOW_PX);
      return c;
    })];
  }));
  return glowSprites[theme];
};

export function initWallpaper(root, { count = 110, isAnyOpen } = {}) {
  const canvas = document.createElement('canvas');
  canvas.className = 'os-wallpaper';
  canvas.setAttribute('aria-hidden', 'true');
  root.insertBefore(canvas, root.firstChild);

  const ctx = canvas.getContext('2d');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const n = Math.max(0, Math.min(240, count | 0));
  let running = false;
  let raf = 0;
  let w = 0;
  let h = 0;
  let calm = 1;
  let last = 0;

  const isDark = () => document.documentElement.dataset.echoTheme === 'dark';

  // Declare arrays before resize() so the clamp guard inside resize() works.
  let particles = [];
  let blobs = [];
  // Set while the stars sit over the plasma desktop (plasma.js): returns the
  // viewport rects of the plasma surfaces to leave clear.
  let holes = null;

  function resize() {
    w = root.clientWidth || window.innerWidth;
    h = root.clientHeight || window.innerHeight;
    canvas.width = Math.max(1, w);
    canvas.height = Math.max(1, h);
    // Clamp out-of-bounds particles after the first real sizing.
    for (const p of particles) { p.x = Math.min(p.x, w); p.y = Math.min(p.y, h); }
    for (const b of blobs) { b.x = Math.min(b.x, w); b.y = Math.min(b.y, h); }
  }

  // Size the canvas first so particles are seeded with real w/h values.
  resize();

  // Prototype particle: slow drift (vx/vy * dt * calm), dot r .8–2.3, hue 240–280.
  particles = Array.from({ length: n }, () => ({
    x: Math.random() * Math.max(w, 1),
    y: Math.random() * Math.max(h, 1),
    vx: (Math.random() - 0.5) * 14,
    vy: (Math.random() - 0.5) * 14,
    r: 0.8 + Math.random() * 1.5,
    band: (Math.random() * HUE_BANDS) | 0, // hue 240–280: blue-violet band of the 17e wallpaper
  }));
  // 3 drifting blobs, radius 180/270/360, each with its own orbit phase/speed.
  blobs = Array.from({ length: 3 }, (_, i) => ({
    x: Math.random() * Math.max(w, 1),
    y: Math.random() * Math.max(h, 1),
    r: 180 + i * 90,
    a: Math.random() * 6.28,
    sp: 0.02 + Math.random() * 0.02,
  }));

  function render(t) {
    const dt = Math.min(0.05, (t - last) / 1000 || 0.016);
    last = t;
    const dark = isDark();
    const target = isAnyOpen && isAnyOpen() ? 0.22 : 1;
    calm += (target - calm) * dt * 2;

    ctx.clearRect(0, 0, w, h);

    // Blobs: orbit slightly while expanding a radial gradient, scaled by calm.
    // Not over the plasma field, which has its own colour drift.
    if (!holes) for (const b of blobs) {
      b.a += b.sp * dt * calm * 8;
      const bx = b.x + Math.cos(b.a) * 40;
      const by = b.y + Math.sin(b.a * 0.7) * 30;
      const g = ctx.createRadialGradient(bx, by, 0, bx, by, b.r);
      g.addColorStop(0, dark ? 'rgba(150,130,240,.11)' : 'rgba(106,90,214,.08)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(bx - b.r, by - b.r, b.r * 2, b.r * 2);
    }

    // Drift + wrap around the edges (prototype wraps at 0/W rather than by r).
    for (const p of particles) {
      p.x += p.vx * dt * calm;
      p.y += p.vy * dt * calm;
      if (p.x < 0) p.x = w;
      if (p.x > w) p.x = 0;
      if (p.y < 0) p.y = h;
      if (p.y > h) p.y = 0;
    }

    // Connecting lines within 90px (d² < 8100), alpha fades with distance.
    // Batched: each line joins one of LINE_STEPS paths by its alpha, so a
    // frame strokes a handful of paths with prebuilt colours instead of
    // building a colour string and stroking once per line.
    const lineStyle = STYLES[dark ? 'dark' : 'light'].lines;
    const paths = lineStyle.map(() => new Path2D());
    ctx.lineWidth = 1;
    for (let i = 0; i < particles.length; i++) {
      const a = particles[i];
      for (let j = i + 1; j < particles.length; j++) {
        const b = particles[j];
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < 8100) {
          const path = paths[Math.min(LINE_STEPS - 1, ((1 - d2 / 8100) * LINE_STEPS) | 0)];
          path.moveTo(a.x, a.y);
          path.lineTo(b.x, b.y);
        }
      }
    }
    for (let k = 0; k < LINE_STEPS; k++) {
      ctx.strokeStyle = lineStyle[k];
      ctx.stroke(paths[k]);
    }

    // Glow halos under the dots, then the dots, one fill per hue band.
    const glow = glows(dark ? 'dark' : 'light');
    for (const p of particles) {
      const s = p.r * GLOW_SCALE * 2;
      ctx.drawImage(glow[p.band], p.x - s / 2, p.y - s / 2, s, s);
    }
    const dotStyle = STYLES[dark ? 'dark' : 'light'].dots;
    const dots = dotStyle.map(() => new Path2D());
    for (const p of particles) {
      const path = dots[p.band];
      path.moveTo(p.x + p.r, p.y);
      path.arc(p.x, p.y, p.r, 0, 7);
    }
    for (let k = 0; k < HUE_BANDS; k++) {
      ctx.fillStyle = dotStyle[k];
      ctx.fill(dots[k]);
    }

    // Over the plasma field: keep the stars out of the plasma surfaces
    // (menubar, dock, icons, ticker), which read as glass in front of them.
    if (holes) for (const r of holes()) ctx.clearRect(r.left - 2, r.top - 2, r.width + 4, r.height + 4);
  }

  function loop(t) {
    if (!running) return;
    render(t);
    raf = requestAnimationFrame(loop);
  }

  function start() {
    if (running) return;
    running = true;
    if (reduced) { render(0); return; } // static frame only
    raf = requestAnimationFrame(loop);
  }

  function stop() {
    running = false;
    cancelAnimationFrame(raf);
  }

  // Under reduced motion nothing redraws on its own: repaint the static frame
  // after a resize (setting the canvas size clears it) and in the new colours
  // after a theme switch.
  function redrawStill() {
    if (reduced && running) render(0);
  }
  const onResize = () => { resize(); redrawStill(); };

  const onVisibility = () => (document.hidden ? stop() : start());
  document.addEventListener('visibilitychange', onVisibility);
  document.addEventListener('echoos:theme', redrawStill);
  window.addEventListener('resize', onResize);

  start();

  return {
    // Stars only, layered over the plasma canvas (os/plasma), clear of the
    // rects getHoles() returns; null restores the full nebula.
    setOverlay(getHoles) {
      holes = getHoles || null;
      canvas.classList.toggle('os-wallpaper-over', !!holes);
      redrawStill();
    },
    setEnabled(on) {
      canvas.style.display = on ? '' : 'none';
      if (on) start();
      else stop();
    },
    destroy() {
      stop();
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('echoos:theme', redrawStill);
      canvas.remove();
    },
  };
}
