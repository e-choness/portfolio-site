// notifications.js — toast + notification panel (§6.1).
export function initNotifications(root, { copy = {}, portrait = '', stats = [], onTour } = {}) {
  // Panel and welcome-card text: _data/notifications.yml, via content.json.
  const NOTIF = { panel: {}, welcome_card: {}, ...copy };
  const toasts = document.createElement('div');
  toasts.className = 'os-toasts';
  toasts.setAttribute('aria-live', 'polite');
  root.appendChild(toasts);

  // Notification center — date header, stats grid, welcome card, tour button
  // (EchoOS.dc.html lines 527-551). No message list in the prototype.
  const panel = document.createElement('aside');
  panel.className = 'os-notif';
  panel.hidden = true;
  panel.innerHTML = `
    <button type="button" class="os-notif-close" aria-label="Close notifications">×</button>
    <div class="os-notif-day"></div>
    <div class="os-notif-date"></div>
    <div class="os-notif-stats"></div>
    <div class="os-notif-welcome">
      <img class="os-notif-welcome-img" src="${portrait}" alt="">
      <div>
        <div class="os-notif-welcome-title">${NOTIF.panel.welcome_title}</div>
        <div class="os-notif-welcome-text">${NOTIF.panel.welcome_text}</div>
      </div>
    </div>
    <button type="button" class="os-notif-tour">${NOTIF.panel.tour_btn}</button>`;
  root.appendChild(panel);

  // Motion, as a window's from its launcher (wm.js): the panel and the
  // welcome card grow out of the menubar's ▤ button, the notification centre
  // they belong to, and shrink back into it. Same curves and lengths as a
  // window; transform and opacity only, so a reopen mid-close just cancels.
  // With no ▤ on screen, a short fade; reduced motion, none. Each motion is
  // announced (echoos:motion) so the plasma under the card follows it.
  const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)');
  const EASE_IN = 'cubic-bezier(0.2, 0.9, 0.25, 1)';
  const EASE_OUT = 'cubic-bezier(0.45, 0, 0.75, 0.35)';
  const motions = new WeakMap(); // card -> its running motion
  function bell() {
    for (const b of root.querySelectorAll('.os-mb-notif')) {
      const r = b.getBoundingClientRect();
      if (r.width && r.height && r.bottom > 0 && r.top < innerHeight) return r;
    }
    return null;
  }
  // Plays el in (open) or out, then calls done.
  function play(el, open, done) {
    const prev = motions.get(el);
    if (prev) { motions.delete(el); prev.cancel(); }
    el.style.pointerEvents = '';
    if (REDUCED.matches || typeof el.animate !== 'function') { if (done) done(); return; }
    const box = el.getBoundingClientRect();
    const to = box.width && box.height ? bell() : null;
    let kf, ms;
    if (to) {
      const s = Math.max(0.04, Math.min(0.5, to.width / box.width));
      const dx = to.left + to.width / 2 - (box.left + box.width / 2);
      const dy = to.top + to.height / 2 - (box.top + box.height / 2);
      const t = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${s.toFixed(3)})`;
      kf = open
        ? [{ transform: t, opacity: 0 }, { opacity: 1, offset: 0.3 }, { transform: 'none', opacity: 1 }]
        : [{ transform: 'none', opacity: 1 }, { opacity: 1, offset: 0.55 }, { transform: t, opacity: 0 }];
      ms = open ? 340 : 260;
    } else {
      kf = open
        ? [{ transform: 'translateY(-8px) scale(0.985)', opacity: 0 }, { transform: 'none', opacity: 1 }]
        : [{ transform: 'none', opacity: 1 }, { transform: 'scale(0.96)', opacity: 0 }];
      ms = open ? 220 : 160;
    }
    if (!open) el.style.pointerEvents = 'none';
    // fill: a closing card is held at its end until it is hidden or removed
    const a = el.animate(kf, { duration: ms, easing: open ? EASE_IN : EASE_OUT, fill: open ? 'none' : 'forwards' });
    motions.set(el, a);
    a.onfinish = () => {
      if (motions.get(el) !== a) return;
      motions.delete(el);
      if (done) done();
      if (!open) { el.style.pointerEvents = ''; a.cancel(); }
    };
    el.dispatchEvent(new CustomEvent('echoos:motion', { bubbles: true, detail: { ms } }));
  }

  // Panel open/closed listeners (the menubar ▤ button mirrors it as aria-pressed).
  // `open` leads `hidden`: a closing panel is already closed.
  const listeners = new Set();
  let open = false;
  function setOpen(v) {
    if (v === open) return;
    open = v;
    for (const fn of listeners) fn(v);
    if (v) {
      panel.hidden = false;
      renderPanel();
      play(panel, true);
    } else {
      play(panel, false, () => { panel.hidden = true; });
    }
  }
  function onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function renderPanel() {
    const d = new Date();
    panel.querySelector('.os-notif-day').textContent = d.toLocaleDateString('en-US', { weekday: 'long' });
    panel.querySelector('.os-notif-date').textContent = d.toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
    const statsEl = panel.querySelector('.os-notif-stats');
    statsEl.innerHTML = '';
    for (const st of stats) {
      const cell = document.createElement('div');
      cell.className = 'os-notif-stat';
      cell.innerHTML = `
        <div class="os-notif-stat-val">${st.display ?? st.value}</div>
        <div class="os-notif-stat-label">${st.label}</div>`;
      statsEl.appendChild(cell);
    }
  }
  panel.querySelector('.os-notif-close').addEventListener('click', closePanel);
  panel.querySelector('.os-notif-tour').addEventListener('click', () => {
    setOpen(false);
    if (onTour) onTour();
  });

  function toast(msg, { kind = 'out' } = {}) {
    const el = document.createElement('div');
    el.className = 'os-toast os-toast-' + kind;
    el.textContent = msg;
    toasts.appendChild(el);
    setTimeout(() => {
      el.classList.add('os-toast-out');
      setTimeout(() => el.remove(), 300);
    }, 2600);
  }

  let welcomeEl = null;

  // Post-boot welcome card (EchoOS.dc.html lines 553-567): portrait, blurb,
  // "Take the tour" opens the guide, auto-hides after 9s. Shown on every load.
  function welcome() {
    if (welcomeEl) return;
    const el = document.createElement('div');
    el.className = 'os-welcome';
    const portraitImg = portrait
      ? `<img class="os-welcome-portrait" src="${portrait}" alt="">`
      : '';
    el.innerHTML = `
      ${portraitImg}
      <div class="os-welcome-body">
        <div class="os-welcome-title">${NOTIF.welcome_card.title}</div>
        <div class="os-welcome-text">${NOTIF.welcome_card.text}</div>
        <div class="os-welcome-actions">
          <button type="button" class="os-welcome-tour">${NOTIF.welcome_card.tour_btn}</button>
          <button type="button" class="os-welcome-dismiss">${NOTIF.welcome_card.dismiss_btn}</button>
        </div>
      </div>`;
    el.querySelector('.os-welcome-tour').addEventListener('click', () => {
      dismissWelcome();
      if (onTour) onTour();
    });
    el.querySelector('.os-welcome-dismiss').addEventListener('click', dismissWelcome);
    root.appendChild(el);
    welcomeEl = el;
    play(el, true);
    setTimeout(() => { if (welcomeEl === el) dismissWelcome(); }, 9000);
  }

  function togglePanel() {
    setOpen(!open);
    // Prototype: opening the notification center dismisses the welcome toast.
    dismissWelcome();
  }

  function closePanel() {
    setOpen(false);
  }

  function isOpen() {
    return open;
  }

  // Shrinks the welcome card into ▤, then removes it.
  function dismissWelcome() {
    const el = welcomeEl;
    if (!el) return;
    welcomeEl = null;
    play(el, false, () => el.remove());
  }

  // Clicking outside the panel closes it.
  document.addEventListener('pointerdown', (e) => {
    if (open && !panel.contains(e.target) && !e.target.closest('.os-mb-notif')) {
      closePanel();
    }
  });

  return { toast, welcome, togglePanel, closePanel, isOpen, dismissWelcome, onChange };
}
