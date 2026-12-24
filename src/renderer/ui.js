/* Window chrome helpers: light/dark theme, draggable pane dividers, right-click menus. */
'use strict';

/* ---------------------------------------------------------------- theme */
const Theme = (() => {
  const mq = window.matchMedia('(prefers-color-scheme: light)');
  const effective = mode => (mode === 'system' ? (mq.matches ? 'light' : 'dark') : mode === 'light' ? 'light' : 'dark');
  function apply(mode) { document.documentElement.dataset.theme = effective(mode); }
  function current() { return document.documentElement.dataset.theme || 'dark'; }
  mq.addEventListener('change', () => { if (window.S && S.settings && S.settings.ui.theme === 'system') apply('system'); });
  return { apply, current, effective };
})();

/* ---------------------------------------------------------------- resizable panes */
const Panes = (() => {
  const DEF = { sched: 300, live: 440, res: 330, rsLeft: 560, rsVer: 150, liveTop: 400 };
  let layout = Object.assign({}, DEF);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function fix(l) {
    const W = window.innerWidth, H = window.innerHeight;
    l.sched = clamp(l.sched, 160, Math.max(160, W * 0.45)); l.live = clamp(l.live, 300, Math.max(300, W * 0.55));
    if (l.sched + l.live > W - 300) l.live = Math.max(300, W - 300 - l.sched);
    l.res = clamp(l.res, 120, Math.max(120, H - 40 - 26 - 6 - 170));
    l.rsLeft = clamp(l.rsLeft, 200, Math.max(200, W - 150 - 260));
    l.rsVer = clamp(l.rsVer, 90, Math.max(90, W * 0.3));
    l.liveTop = clamp(l.liveTop, 200, Math.max(200, H - 40 - 26 - 6 - l.res - 4 - 110));
    return l;
  }
  function paint() {
    const r = document.documentElement.style;
    r.setProperty('--w-sched', layout.sched + 'px'); r.setProperty('--w-live', layout.live + 'px');
    r.setProperty('--h-res', layout.res + 'px'); r.setProperty('--rs-left', layout.rsLeft + 'px');
    r.setProperty('--h-livetop', layout.liveTop + 'px'); r.setProperty('--rs-ver', layout.rsVer + 'px');
  }
  let saveTimer;
  const persist = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => saveSettings({ ui: { layout: Object.assign({}, layout) } }), 150); };

  /** make `el` a draggable divider that changes layout[key]. axis x/y; sign -1 when the panel sits on the far side of the divider. */
  function attach(el, axis, key, sign) {
    let start = null;
    const move = e => {
      if (!start) return;
      const d = (axis === 'x' ? e.clientX - start.p : e.clientY - start.p) * sign;
      layout[key] = start.v + d; fix(layout); paint();
    };
    const up = e => {
      if (!start) return; start = null; el.classList.remove('active'); document.body.classList.remove('dragging', 'h');
      try { el.releasePointerCapture(e.pointerId); } catch (x) { /* not captured */ }
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); persist();
    };
    el.addEventListener('pointerdown', e => {
      if (e.button !== 0) return; e.preventDefault();
      start = { p: axis === 'x' ? e.clientX : e.clientY, v: layout[key] };
      try { el.setPointerCapture(e.pointerId); } catch (x) { /* synthetic or already released pointer */ } el.classList.add('active'); document.body.classList.add('dragging'); if (axis === 'y') document.body.classList.add('h');
      el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
    });
    el.addEventListener('dblclick', () => { layout[key] = DEF[key]; fix(layout); paint(); persist(); });
    el.addEventListener('keydown', e => {
      const step = e.shiftKey ? 60 : 20; let d = 0;
      if (axis === 'x') d = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0; else d = e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0;
      if (e.key === 'Home') { layout[key] = DEF[key]; } else if (d) layout[key] += d * sign; else return;
      e.preventDefault(); fix(layout); paint(); persist();
    });
  }
  function init(saved) {
    layout = fix(Object.assign({}, DEF, saved || {})); paint();
    attach(document.getElementById('spl1'), 'x', 'sched', 1);
    attach(document.getElementById('spl2'), 'x', 'live', -1);
    attach(document.getElementById('spl3'), 'y', 'res', -1);
    attach(document.getElementById('spl4'), 'y', 'liveTop', 1);
    window.addEventListener('resize', () => { fix(layout); paint(); });
  }
  /** divider between the list and the side pane inside the resource panel */
  function inner(key = 'rsLeft') { const s = document.createElement('div'); s.className = 'splitter v'; s.setAttribute('role', 'separator'); s.setAttribute('aria-orientation', 'vertical'); s.tabIndex = 0; s.setAttribute('aria-label', 'Resize the list (drag, or use the arrow keys)'); attach(s, 'x', key, 1); return s; }
  return { init, inner };
})();

/* ---------------------------------------------------------------- right-click menus */
const ContextMenu = (() => {
  let root = null, cleanups = [];
  function close() { if (root) { root.remove(); root = null; } cleanups.forEach(f => f()); cleanups = []; }

  function build(items) {
    const m = document.createElement('div'); m.className = 'ctx'; m.setAttribute('role', 'menu');
    items.filter(Boolean).forEach(it => {
      if (it === 'sep') { m.append(document.createElement('hr')); return; }
      const mi = document.createElement('div');
      mi.className = 'mi' + (it.disabled ? ' disabled' : ''); mi.setAttribute('role', it.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'); mi.tabIndex = -1;
      if (it.disabled) mi.setAttribute('aria-disabled', 'true');
      if (it.checked !== undefined) mi.setAttribute('aria-checked', String(!!it.checked));
      const ck = document.createElement('span'); ck.className = 'ck'; ck.textContent = it.checked ? '\u2713' : ''; mi.append(ck);
      const lab = document.createElement('span'); lab.textContent = it.label; mi.append(lab);
      if (it.shortcut) { const sc = document.createElement('span'); sc.className = 'sc'; sc.textContent = it.shortcut; mi.append(sc); }
      if (it.items) {
        const ar = document.createElement('span'); ar.className = 'arrow'; ar.textContent = '\u25b8'; mi.append(ar);
        const sub = build(it.items); sub.classList.add('sub'); mi.append(sub);
        mi.addEventListener('mouseenter', () => openSub(mi));
        mi.addEventListener('mouseleave', () => mi.classList.remove('open'));
      } else {
        mi.addEventListener('click', e => { e.stopPropagation(); close(); if (it.action) setTimeout(it.action, 0); });
      }
      mi.addEventListener('mousemove', () => focusItem(mi));
      m.append(mi);
    });
    return m;
  }
  function openSub(mi) {
    mi.classList.add('open'); const sub = mi.querySelector(':scope > .sub'); if (!sub) return;
    sub.style.left = '100%'; sub.style.right = 'auto';
    const r = sub.getBoundingClientRect();
    if (r.right > window.innerWidth - 4) { sub.style.left = 'auto'; sub.style.right = '100%'; }
    const r2 = sub.getBoundingClientRect(); if (r2.bottom > window.innerHeight - 4) sub.style.top = -(r2.bottom - window.innerHeight + 8) + 'px';
  }
  function focusItem(mi) { if (!root) return; root.querySelectorAll('.mi.focus').forEach(e => e.classList.remove('focus')); mi.classList.add('focus'); mi.focus({ preventScroll: true }); }
  const itemsOf = menu => Array.from(menu.children).filter(c => c.classList.contains('mi') && !c.classList.contains('disabled'));
  const activeMenu = () => { const f = root && root.querySelector('.mi.focus'); return f ? f.parentElement : root; };

  function onKey(e) {
    if (!root) return;
    const menu = activeMenu(), list = itemsOf(menu), cur = root.querySelector('.mi.focus'), i = list.indexOf(cur);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (menu !== root) { const parent = menu.parentElement; parent.classList.remove('open'); focusItem(parent); } else close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); focusItem(list[(i + 1) % list.length]); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); focusItem(list[(i - 1 + list.length) % list.length]); }
    else if (e.key === 'ArrowRight' && cur && cur.querySelector(':scope > .sub')) { e.preventDefault(); openSub(cur); const f = itemsOf(cur.querySelector(':scope > .sub'))[0]; if (f) focusItem(f); }
    else if (e.key === 'ArrowLeft' && menu !== root) { e.preventDefault(); const parent = menu.parentElement; parent.classList.remove('open'); focusItem(parent); }
    else if ((e.key === 'Enter' || e.key === ' ') && cur) { e.preventDefault(); if (cur.querySelector(':scope > .sub')) { openSub(cur); const f = itemsOf(cur.querySelector(':scope > .sub'))[0]; if (f) focusItem(f); } else cur.click(); }
    else if (e.key === 'Tab') { e.preventDefault(); close(); }
    e.stopPropagation();
  }
  /** items: [{label, action, shortcut, checked, disabled, items:[...]}, 'sep'] */
  function show(x, y, items) {
    close();
    root = build(items); root.style.left = '0px'; root.style.top = '0px'; document.body.append(root);
    const r = root.getBoundingClientRect();
    root.style.left = Math.max(4, Math.min(x, window.innerWidth - r.width - 4)) + 'px';
    root.style.top = Math.max(4, Math.min(y, window.innerHeight - r.height - 4)) + 'px';
    const first = itemsOf(root)[0]; if (first) focusItem(first);
    const down = e => { if (root && !root.contains(e.target)) close(); };
    const blur = () => close();
    document.addEventListener('mousedown', down, true); document.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', blur); window.addEventListener('resize', blur); document.addEventListener('wheel', blur, { passive: true });
    cleanups.push(() => { document.removeEventListener('mousedown', down, true); document.removeEventListener('keydown', onKey, true); window.removeEventListener('blur', blur); window.removeEventListener('resize', blur); document.removeEventListener('wheel', blur); });
  }
  /** attach to an element: menuFn(event) returns the item list (or null to fall through) */
  function on(el, menuFn) {
    el.addEventListener('contextmenu', e => {
      if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;               // text boxes keep the normal Cut / Copy / Paste menu
      const items = menuFn(e); if (!items) return;
      e.preventDefault(); e.stopPropagation();
      let x = e.clientX, y = e.clientY;
      if (!x && !y) { const r = e.target.getBoundingClientRect(); x = r.left + 20; y = r.bottom - 6; }   // opened with the keyboard menu key
      show(x, y, items);
    });
  }
  return { show, on, close };
})();
