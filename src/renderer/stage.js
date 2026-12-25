/*
 * Rendering engine shared by the preview thumbnails, the live monitor, the projector window and the OBS overlay.
 * Everything is drawn on a fixed 1920x1080 stage that is scaled to fit, so every view looks identical.
 */
(function (root) {
  const W = 1920, H = 1080;

  function fileUrl(p) {
    if (!p) return '';
    if (/^(data:|https?:|blob:|file:)/.test(p)) return p;
    let s = String(p).replace(/\\/g, '/'); if (s[0] !== '/') s = '/' + s;
    return 'file://' + encodeURI(s).replace(/#/g, '%23').replace(/\?/g, '%3F');
  }

  function applyFont(el, f, size) {
    const s = el.style;
    s.fontFamily = f.family; s.fontWeight = f.weight; s.fontSize = size + 'px'; s.lineHeight = f.lineHeight;
    s.fontStyle = f.italic ? 'italic' : 'normal'; s.textDecoration = f.underline ? 'underline' : 'none';
    s.textAlign = f.align; s.textTransform = f.caps ? 'uppercase' : 'none'; s.color = f.color;
    s.textShadow = f.shadow ? '0 3px 10px rgba(0,0,0,.75), 0 1px 2px rgba(0,0,0,.9)' : 'none';
    s.webkitTextStroke = f.outline ? Math.max(2, size / 28) + 'px rgba(0,0,0,.85)' : '0';
    s.paintOrder = 'stroke fill';
  }

  /* ---------------------------------------------------------------- text fitting */
  class TextMeter {
    constructor() { this.el = document.createElement('div'); this.el.className = 'vf-meter'; document.body.appendChild(this.el); }
    height(text, f, width, size) { applyFont(this.el, f, size); this.el.style.width = width + 'px'; this.el.textContent = text; return this.el.offsetHeight; }
    lines(text, f, width, size) { return Math.round(this.height(text, f, width, size) / (size * f.lineHeight)); }
  }
  let sharedMeter = null;
  const meter = () => sharedMeter || (sharedMeter = new TextMeter());

  function boxFor(slide) {
    const m = slide.margins, refH = slide.ref ? Math.round(slide.refStyle.size * 1.3 + 34) : 0;
    return { w: W - m.l - m.r, h: H - m.t - m.b - refH };
  }
  /** largest font size (<= f.size) at which text fits, or {fits:false} at the minimum size */
  function fitSize(text, f, box, maxSize, minSize) {
    const mt = meter(), h = s => mt.height(text, f, box.w, s);
    if (h(maxSize) <= box.h) return { size: maxSize, fits: true };
    if (h(minSize) > box.h) return { size: minSize, fits: false };
    let lo = minSize, hi = maxSize;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (h(mid) <= box.h) lo = mid; else hi = mid; }
    return { size: lo, fits: true };
  }
  /** does `text` fit on one slide at the minimum font size? (used by the grammar-aware splitter) */
  const withNum = (text, slide) => (slide.verseNum ? slide.verseNum + ' ' : '') + text;
  function fitsAtMin(text, slide) { return meter().height(withNum(text, slide), slide.font, boxFor(slide).w, slide.font.minSize) <= boxFor(slide).h; }
  function layoutSlide(slide) {
    if (slide.kind !== 'text') return slide;
    const k = slide.font.scale || 1;
    const r = fitSize(withNum(slide.text, slide), slide.font, boxFor(slide), slide.font.size * k, slide.font.minSize * k);
    slide.fontSize = r.size; slide.overflow = !r.fits;
    return slide;
  }
  const countLines = (text, f, widthPx, size) => meter().lines(text, f, widthPx, size);

  /* ---------------------------------------------------------------- transitions */
  const slideFx = (from, to) => ({ out: [{ transform: 'translate(0,0)' }, { transform: `translate(${from[0]}%,${from[1]}%)` }], in: [{ transform: `translate(${to[0]}%,${to[1]}%)` }, { transform: 'translate(0,0)' }] });
  const FX = {
    fade: () => ({ out: [{ opacity: 1 }, { opacity: 0 }], in: [{ opacity: 0 }, { opacity: 1 }] }),
    'push-left': () => slideFx([-100, 0], [100, 0]), 'push-right': () => slideFx([100, 0], [-100, 0]),
    'push-up': () => slideFx([0, -100], [0, 100]), 'push-down': () => slideFx([0, 100], [0, -100]),
    'zoom-in': () => ({ out: [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.3)' }], in: [{ opacity: 0, transform: 'scale(.75)' }, { opacity: 1, transform: 'scale(1)' }] }),
    'zoom-out': () => ({ out: [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(.7)' }], in: [{ opacity: 0, transform: 'scale(1.3)' }, { opacity: 1, transform: 'scale(1)' }] }),
    blur: () => ({ out: [{ opacity: 1, filter: 'blur(0px)' }, { opacity: 0, filter: 'blur(36px)' }], in: [{ opacity: 0, filter: 'blur(36px)' }, { opacity: 1, filter: 'blur(0px)' }] }),
    wipe: () => ({ out: null, in: [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }] }),
    iris: () => ({ out: null, in: [{ clipPath: 'circle(0% at 50% 50%)' }, { clipPath: 'circle(78% at 50% 50%)' }] }),
    split: () => ({ out: null, in: [{ clipPath: 'inset(50% 0 50% 0)' }, { clipPath: 'inset(0 0 0 0)' }] }),
    flip: () => ({ out: [{ transform: 'rotateY(0deg)', opacity: 1, offset: 0 }, { transform: 'rotateY(-90deg)', opacity: 0, offset: .5 }, { transform: 'rotateY(-90deg)', opacity: 0, offset: 1 }], in: [{ transform: 'rotateY(90deg)', opacity: 0, offset: 0 }, { transform: 'rotateY(90deg)', opacity: 0, offset: .5 }, { transform: 'rotateY(0deg)', opacity: 1, offset: 1 }] }),
    cube: () => ({ out: [{ transformOrigin: '100% 50%', transform: 'translateX(0) rotateY(0deg)' }, { transformOrigin: '100% 50%', transform: 'translateX(-100%) rotateY(-90deg)' }], in: [{ transformOrigin: '0% 50%', transform: 'translateX(100%) rotateY(90deg)' }, { transformOrigin: '0% 50%', transform: 'translateX(0) rotateY(0deg)' }] }),
    rise: () => ({ out: [{ opacity: 1, transform: 'translateY(0)' }, { opacity: 0, transform: 'translateY(-70px)' }], in: [{ opacity: 0, transform: 'translateY(90px)' }, { opacity: 1, transform: 'translateY(0)' }] }),
    swirl: () => ({ out: [{ opacity: 1, transform: 'rotate(0) scale(1)' }, { opacity: 0, transform: 'rotate(14deg) scale(1.45)' }], in: [{ opacity: 0, transform: 'rotate(-14deg) scale(.55)' }, { opacity: 1, transform: 'rotate(0) scale(1)' }] }),
    cascade: () => FX.fade()
  };
  const EFFECT_LABELS = { cut: 'Cut', fade: 'Fade', 'push-left': 'Push \u2190', 'push-right': 'Push \u2192', 'push-up': 'Push \u2191', 'push-down': 'Push \u2193', 'zoom-in': 'Zoom in', 'zoom-out': 'Zoom out', blur: 'Blur dissolve', wipe: 'Wipe', iris: 'Iris', split: 'Split open', flip: 'Flip', cube: 'Cube', rise: 'Rise', swirl: 'Swirl', cascade: 'Word cascade (text)', random: 'Random' };
  const RANDOM_POOL = Object.keys(FX).filter(k => k !== 'cascade');

  function animate(el, keyframes, duration, delay, easing) {
    if (!el || !keyframes) return null;
    return el.animate(keyframes, { duration, delay: delay || 0, easing: easing || 'cubic-bezier(.4,0,.2,1)', fill: 'both' });
  }
  const done = a => (a ? a.finished.catch(() => {}) : Promise.resolve());

  /* ---------------------------------------------------------------- stage */
  class Stage {
    /** opts: {resolveUrl, muted, still (thumbnail: no video playback/animation), transparent, lower, onError} */
    constructor(container, opts = {}) {
      this.opts = Object.assign({ resolveUrl: fileUrl, muted: false, still: false }, opts);
      this.viewport = document.createElement('div'); this.viewport.className = 'vf-viewport' + (opts.transparent ? ' transparent' : '');
      this.stage = document.createElement('div'); this.stage.className = 'vf-stage';
      this.viewport.appendChild(this.stage); container.appendChild(this.viewport);
      this.cur = null; this.token = 0;
      const fit = () => { const r = container.getBoundingClientRect(), s = Math.min(r.width / W, r.height / H) || 1; this.stage.style.transform = `translate(${(r.width - W * s) / 2}px,${(r.height - H * s) / 2}px) scale(${s})`; };
      this.ro = new ResizeObserver(fit); this.ro.observe(container); fit();
    }
    destroy() { this.ro.disconnect(); this._dispose(this.cur); this.viewport.remove(); }
    _dispose(f) { if (f) { (f.timers || []).forEach(clearInterval); f.el && f.el.remove(); } }

    _bgKey(state) {
      if (state.black) return 'black';
      if (state.logo) return 'logo' + (state.logoMedia ? '|' + state.logoMedia.value : '');
      const b = state.slide && state.slide.bg; return b ? [b.kind, b.value, b.fit, b.motion].join('|') : 'none';
    }
    /** how a picture or video fills the screen: b.view = {mode: fill|fit|stretch|zoom, zoom, fx, fy} (fx, fy = focus point, %) */
    _applyView(node, b) {
      const v = b.view || {}, mode = v.mode || (b.fit === 'contain' ? 'fit' : 'fill');
      const fx = v.fx == null ? 50 : v.fx, fy = v.fy == null ? 50 : v.fy, at = fx + '% ' + fy + '%';
      node.style.objectFit = mode === 'fit' ? 'contain' : mode === 'stretch' ? 'fill' : 'cover';
      node.style.objectPosition = at; node.style.transformOrigin = at;
      node.style.transform = mode === 'zoom' ? 'scale(' + (v.zoom || 1.3) + ')' : '';
    }
    _bg(state) {
      const el = document.createElement('div'); el.className = 'vf-bg';
      const o = this.opts, b = state.black ? { kind: 'color', value: '#000' } : state.logo ? { kind: 'color', value: state.logoBg || '#000' } : (state.slide && state.slide.bg) || { kind: 'color', value: '#000' };
      if (o.transparent) return el;
      if (b.kind === 'color' || b.kind === 'gradient') el.style.background = b.value;
      else if (b.kind === 'image') {
        el.classList.add(b.fit === 'contain' ? 'contain' : 'cover'); el.style.background = '#000';
        const img = document.createElement('img'); img.src = o.resolveUrl(b.value); img.alt = ''; this._applyView(img, b); if (b.motion === 'kenburns' && !o.still && !(b.view && b.view.mode === 'zoom')) img.className = 'vf-kb';
        img.onerror = () => o.onError && o.onError('Image not found: ' + b.value); el.appendChild(img);
      } else if (b.kind === 'video') {
        el.classList.add(b.fit === 'cover' ? 'cover' : 'contain'); el.style.background = '#000';
        const v = document.createElement('video'); v.src = o.resolveUrl(b.value) + (o.still ? '#t=0.6' : ''); this._applyView(v, b);
        v.muted = o.muted || !!b.muted; v.loop = !!b.loop; v.playsInline = true; v.preload = o.still ? 'metadata' : 'auto';
        if (!o.still) v.autoplay = true;
        v.onerror = () => o.onError && o.onError('Video could not be played: ' + b.value); el.appendChild(v);
      }
      return el;
    }
    _fg(state) {
      const fg = document.createElement('div'); fg.className = 'vf-fg';
      const s = state.slide, o = this.opts;
      if (state.black || state.clear || !s) return fg;
      if (state.logo) {
        if (state.logoPath) { const img = document.createElement('img'); img.src = o.resolveUrl(state.logoPath); img.style.cssText = 'position:absolute;left:20%;top:20%;width:60%;height:60%;object-fit:contain'; fg.appendChild(img); }
        return fg;
      }
      if (s.kind === 'media') return fg;
      const f = s.font, lower = o.lower;
      const m = lower ? { l: 140, r: 140, t: 720, b: 80 } : s.margins;
      const box = document.createElement('div'); box.className = 'vf-box';
      box.style.cssText = `left:${m.l}px;top:${m.t}px;width:${W - m.l - m.r}px;height:${H - m.t - m.b}px`;
      if (lower) { const p = document.createElement('div'); p.className = 'vf-lower'; fg.appendChild(p); }
      const wrap = document.createElement('div'); wrap.className = 'vf-bodywrap';
      wrap.style.justifyContent = { top: 'flex-start', middle: 'center', bottom: 'flex-end' }[f.valign] || 'center';
      const body = document.createElement('div');
      let size = s.fontSize || f.size;
      if (s.kind === 'countdown') {
        body.className = 'vf-count'; size = s.fontSize || 260;
        const wrapTop = document.createElement('div'); wrapTop.style.cssText = 'text-align:center';
        // the title (the caption) stays as it is; a message sent during the count appears under it
        if (s.text) { const cap = document.createElement('div'); cap.textContent = s.text; applyFont(cap, f, 84); cap.style.fontWeight = '700'; cap.style.textAlign = 'center'; cap.style.whiteSpace = 'pre-line'; wrapTop.appendChild(cap); }
        if (s.message) { const msg = document.createElement('div'); msg.textContent = s.message; applyFont(msg, f, 56); msg.style.textAlign = 'center'; msg.style.whiteSpace = 'pre-line'; msg.style.color = '#f2d98b'; msg.style.marginTop = '0.2em'; wrapTop.appendChild(msg); }
        const t = document.createElement('div'); t.style.cssText = 'text-align:center';
        wrap.appendChild(wrapTop); wrap.appendChild(t);
        const tick = () => {
          const left = s.dir === 'up' ? Math.max(0, Math.floor((Date.now() - (s.start || Date.now())) / 1000)) : Math.max(0, Math.round((s.end - Date.now()) / 1000));
          t.textContent = String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(left % 60).padStart(2, '0');
        };
        tick(); applyFont(t, f, size); t.className = 'vf-count'; state._timer = setInterval(tick, 250);
      } else {
        body.className = 'vf-body';
        if (s.verseNum) { const sup = document.createElement('sup'); sup.className = 'vn'; sup.textContent = s.verseNum; body.append(sup); }
        body.append(document.createTextNode(s.text));
        if (lower) { const refit = fitSize(withNum(s.text, s), f, { w: W - m.l - m.r, h: H - m.t - m.b - (s.ref ? 70 : 0) }, 64, 34); size = refit.size; }
        applyFont(body, f, size); wrap.appendChild(body);
      }
      let refEl = null;
      if (s.ref) {
        refEl = document.createElement('div'); refEl.className = 'vf-ref'; refEl.textContent = s.ref;
        applyFont(refEl, f, lower ? 36 : s.refStyle.size); refEl.style.color = s.refStyle.color; refEl.style.fontWeight = 600;
        refEl.style[s.refStyle.position === 'top' ? 'marginBottom' : 'marginTop'] = '26px';
      }
      if (refEl && s.refStyle.position === 'top') box.appendChild(refEl);
      box.appendChild(wrap);
      if (refEl && s.refStyle.position !== 'top') box.appendChild(refEl);
      fg.appendChild(box);
      return fg;
    }
    _wordSpans(fg) {
      const body = fg.querySelector('.vf-body'); if (!body) return [];
      const tn = Array.from(body.childNodes).filter(n => n.nodeType === 3).pop(); if (!tn) return [];
      const words = tn.textContent.split(/(\s+)/); tn.remove();
      const spans = [];
      for (const w of words) { if (/^\s+$/.test(w)) { body.appendChild(document.createTextNode(w)); continue; } const sp = document.createElement('span'); sp.className = 'w'; sp.textContent = w; body.appendChild(sp); spans.push(sp); }
      return spans;
    }

    /** Show a state. state: {black, logo, clear, slide, logoPath, transition:{effect,duration}} */
    render(state, animateIt = true) {
      const o = this.opts, fx = state.transition || { effect: 'fade', duration: 600 };
      let effect = fx.effect === 'random' ? RANDOM_POOL[Math.floor(Math.random() * RANDOM_POOL.length)] : fx.effect;
      const dur = Math.max(0, fx.duration | 0), prev = this.cur;
      const key = this._bgKey(state);
      const my = ++this.token;
      state._timer = null;
      const instant = !animateIt || !prev || o.still || effect === 'cut' || dur === 0 || !FX[effect];

      if (prev && !instant && prev.bgKey === key && prev.bgEl) {                    // same background: only the text transitions
        const fg = this._fg(state), spans = effect === 'cascade' ? this._wordSpans(fg) : null;
        const old = prev.fgEl; prev.el.appendChild(fg);
        const timers = prev.timers.slice(); if (state._timer) timers.push(state._timer);
        const k = FX[effect]();
        if (spans) { spans.forEach((sp, i) => animate(sp, [{ opacity: 0, transform: 'translateY(34px)' }, { opacity: 1, transform: 'translateY(0)' }], Math.max(260, dur * .6), i * Math.min(70, dur / (spans.length + 1)))); animate(old, FX.fade().out, dur * .6); }
        else { animate(old, k.out, dur); animate(fg, k.in, dur); }
        const frame = Object.assign({}, prev, { fgEl: fg, timers: state._timer ? [state._timer] : [] });
        (prev.timers || []).forEach(clearInterval);
        this.cur = frame;
        setTimeout(() => { if (this.token === my) old.remove(); else old.remove(); }, dur + 120);
        return;
      }
      const el = document.createElement('div'); el.className = 'vf-frame';
      const bgEl = this._bg(state), fgEl = this._fg(state);
      el.appendChild(bgEl); el.appendChild(fgEl);
      const frame = { el, bgEl, fgEl, bgKey: key, timers: state._timer ? [state._timer] : [] };
      this.stage.appendChild(el);
      this.cur = frame;
      if (instant) { if (prev) this._dispose(prev); return; }
      if (effect === 'cascade') effect = 'fade';
      const k = FX[effect]();
      animate(el, k.in, dur);
      if (k.out) animate(prev.el, k.out, dur); else prev.el.style.zIndex = 0;
      el.style.zIndex = 1;
      setTimeout(() => this._dispose(prev), dur + 120);
    }
  }
  root.VFStage = { Stage, fileUrl, layoutSlide, fitSize, fitsAtMin, boxFor, countLines, meter, EFFECT_LABELS, W, H };
})(typeof self !== 'undefined' ? self : this);