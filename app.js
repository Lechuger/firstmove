/* Firstmove: the interface. Board, tutorial, coach game, import / share, sounds. */
{
'use strict';
const FM = window.FM;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const wait = ms => new Promise(r => setTimeout(r, ms));
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const code = p => FM.col(p) + FM.typ(p);
const LEVELS = ['Beginner', 'Casual', 'Club', 'Strong'];
const BOARDS = { cobalt: ['#e8ecf8', '#7f95e0'], clay: ['#f6ebe2', '#d88765'], lagoon: ['#e3f3f2', '#3fa3a8'], graphite: ['#eceef1', '#8d94a1'] };

/* ---------- Saved state ---------- */
const KEY = 'firstmove.v1';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
const saved = load();
const S = {
  settings: Object.assign({ level: 2, color: 'w', board: 'cobalt', dots: true, notes: true, grade: true, coords: true, sound: true }, saved.settings || {}),
  done: Array.isArray(saved.done) ? saved.done : [],
  lesson: saved.lesson | 0,
  game: saved.game || null
};
let saveTimer = 0;
const flush = () => { clearTimeout(saveTimer); saveTimer = 0; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} };
const persist = now => { clearTimeout(saveTimer); if (now === true) flush(); else saveTimer = setTimeout(flush, 120); };
addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

/* ---------- Sound (synthesised, no files) ---------- */
const Snd = {
  ctx: null, master: null, buf: null,
  wake() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.9;
        this.master.connect(this.ctx.destination);
        const n = this.ctx.sampleRate;
        this.buf = this.ctx.createBuffer(1, n, n);
        const d = this.buf.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      } catch (e) { this.ctx = null; return; }
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  },
  osc(freq, dur, o = {}) {
    const c = this.ctx, t0 = c.currentTime + (o.delay || 0);
    const os = c.createOscillator(), g = c.createGain();
    os.type = o.type || 'sine';
    os.frequency.setValueAtTime(freq, t0);
    if (o.to) os.frequency.exponentialRampToValueAtTime(o.to, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(o.gain || 0.15, t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    os.connect(g).connect(this.master);
    os.start(t0); os.stop(t0 + dur + 0.03);
  },
  noise(dur, o = {}) {
    const c = this.ctx, t0 = c.currentTime + (o.delay || 0);
    const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = this.buf;
    f.type = 'bandpass'; f.frequency.value = o.freq || 1800; f.Q.value = o.q || 1.4;
    g.gain.setValueAtTime(o.gain || 0.15, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t0, Math.random() * 0.5); src.stop(t0 + dur + 0.02);
  },
  play(name) {
    if (!S.settings.sound) return;
    this.wake();
    if (!this.ctx) return;
    const tock = (d = 0, g = 1) => { this.osc(200, 0.09, { to: 110, gain: 0.24 * g, delay: d }); this.noise(0.035, { freq: 2300, gain: 0.14 * g, delay: d }); };
    const notes = (list, gap, o = {}) => list.forEach((f, i) => this.osc(f, o.dur || 0.3, { type: 'triangle', gain: o.gain || 0.09, delay: i * gap }));
    ({
      move: () => tock(),
      capture: () => { this.osc(250, 0.13, { to: 90, gain: 0.3, type: 'triangle' }); this.noise(0.07, { freq: 3200, gain: 0.24 }); tock(0.035, 0.7); },
      castle: () => { tock(); tock(0.11, 0.85); },
      check: () => { this.osc(880, 0.16, { type: 'triangle', gain: 0.11 }); this.osc(1320, 0.24, { type: 'triangle', gain: 0.08, delay: 0.07 }); },
      promote: () => notes([660, 880, 1320], 0.06, { dur: 0.22 }),
      win: () => notes([523, 659, 784, 1047], 0.09, { dur: 0.55, gain: 0.1 }),
      lose: () => notes([392, 330, 262], 0.13, { dur: 0.5, gain: 0.1 }),
      draw: () => notes([440, 554], 0.12, { dur: 0.45 }),
      star: () => { this.osc(1568, 0.18, { gain: 0.08 }); this.osc(2093, 0.3, { gain: 0.07, delay: 0.05 }); },
      ok: () => notes([523, 784, 1047], 0.07, { dur: 0.35, gain: 0.09 }),
      err: () => this.osc(160, 0.16, { type: 'square', gain: 0.035, to: 110 }),
      tap: () => this.noise(0.02, { freq: 4200, gain: 0.07 }),
      hint: () => notes([1175, 1568], 0.06, { dur: 0.25, gain: 0.06 }),
      intro: () => { notes([392, 523, 784], 0.11, { dur: 0.5, gain: 0.06 }); },
      whoosh: () => this.noise(0.25, { freq: 900, q: 0.7, gain: 0.07 })
    }[name] || (() => {}))();
  }
};
document.addEventListener('pointerdown', () => Snd.wake(), { capture: true });

/* ---------- Pieces (original drawings, one light direction from top left) ---------- */
const ACC = { w: '#2b59ff', b: '#ff4630' };
function pieceMarkup(c, t) {
  const w = c === 'w';
  const K = w ? '#14161b' : '#060709', A = ACC[c], H = w ? 'rgba(255,255,255,.95)' : 'rgba(255,255,255,.3)';
  const st = `fill="url(#g${c})" stroke="${K}" stroke-width="3" stroke-linejoin="round"`;
  const ac = `fill="${A}" stroke="${K}" stroke-width="3" stroke-linejoin="round"`;
  const hl = d => `<path d="${d}" fill="none" stroke="${H}" stroke-width="3" stroke-linecap="round"/>`;
  const eye = w ? K : '#e9ecf2';
  const body = {
    p: `<path d="M38 74C40 62 43 54 45 47H55C57 54 60 62 62 74Z" ${st}/><rect x="39" y="43" width="22" height="6" rx="3" ${st}/><circle cx="50" cy="33" r="12" ${st}/>${hl('M43 30A8 8 0 0 1 49 24.5')}`,
    r: `<path d="M35 73L37 40H63L65 73Z" ${st}/><path d="M29 18H38V25H45V18H55V25H62V18H71V34L65 40H35L29 34Z" ${st}/>${hl('M42 46L41 66')}`,
    n: `<path d="M34 73C35 66 39 61 45 57C40 55 33 56 28 56C22 56 19 50 22 46L38 30C40 25 44 21 50 19L53 10L59 18C71 23 78 38 75 56C74 64 70 69 68 73Z" ${st}/><path d="M60 21C69 27 73 39 71 55" fill="none" stroke="${A}" stroke-width="4.5" stroke-linecap="round"/><circle cx="43" cy="31" r="3.2" fill="${eye}"/><circle cx="26.5" cy="50" r="1.9" fill="${eye}"/>${hl('M28 48L39 37')}`,
    b: `<path d="M38 73C41 66 44 61 45 56H55C56 61 59 66 62 73Z" ${st}/><path d="M50 16C63 27 67 41 60 52C57 56 43 56 40 52C33 41 37 27 50 16Z" ${st}/><rect x="39" y="51" width="22" height="6" rx="3" ${ac}/><path d="M54 29L46 40" stroke="${K}" stroke-width="3" stroke-linecap="round"/><circle cx="50" cy="12" r="5" ${st}/>${hl('M42 33C41 39 41 43 43 47')}`,
    q: `<path d="M32 73L23 34L37 50L39 26L47 48L50 21L53 48L61 26L63 50L77 34L68 73Z" ${st}/>${[[23, 31, 4], [39, 23, 4], [50, 17, 4.5], [61, 23, 4], [77, 31, 4]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" ${ac}/>`).join('')}<path d="M34 63Q50 58 66 63" fill="none" stroke="${K}" stroke-width="3"/>${hl('M31 45L35 64')}`,
    k: `<path d="M32 73C23 60 24 42 37 39C43 38 48 40 50 34C52 40 57 38 63 39C76 42 77 60 68 73Z" ${st}/><rect x="45" y="27" width="10" height="9" rx="2" ${st}/><path d="M46 5H54V12H61V20H54V29H46V20H39V12H46Z" ${ac}/><path d="M36 60Q50 54 64 60" fill="none" stroke="${A}" stroke-width="3.5" stroke-linecap="round"/>${hl('M31 51C31 46 33 43 36 42')}`
  }[t];
  return `<ellipse cx="50" cy="91" rx="28" ry="4.5" fill="rgba(0,0,0,.22)"/>${body}<rect x="31" y="71" width="38" height="8" rx="2" ${ac}/><rect x="23" y="78" width="54" height="10" rx="3" ${st}/>`;
}
const GRADS = '<linearGradient id="gw" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#d3d9e5"/></linearGradient>' +
  '<linearGradient id="gb" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4d5466"/><stop offset="1" stop-color="#111317"/></linearGradient>';
const STAR = '<path d="M50 8L62 37L93 39L69 59L77 90L50 73L23 90L31 59L7 39L38 37Z" fill="#ffc21a" stroke="#8a5800" stroke-width="3.5" stroke-linejoin="round"/><path d="M50 22L57 40" stroke="#fff3c2" stroke-width="4" stroke-linecap="round"/>';
const COACH_ICON = '<svg viewBox="0 0 100 100"><use href="#pc-bn"/></svg>';
const YOU_ICON = c => `<svg viewBox="0 0 100 100"><use href="#pc-${c}k"/></svg>`;
(function inject() {
  const sym = [];
  for (const c of 'wb') for (const t of 'pnbrqk') sym.push(`<symbol id="pc-${c}${t}" viewBox="0 0 100 100">${pieceMarkup(c, t)}</symbol>`);
  sym.push(`<symbol id="star" viewBox="0 0 100 100">${STAR}</symbol>`);
  const host = document.createElement('div');
  host.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute;width:0;height:0" aria-hidden="true"><defs>${GRADS}</defs>${sym.join('')}</svg>`;
  document.body.prepend(host.firstChild);
})();
const pieceSvg = (c, t, px) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${px}" height="${px}"><defs>${GRADS}</defs>${pieceMarkup(c, t)}</svg>`;
const smallPiece = p => `<svg viewBox="0 0 100 100" aria-hidden="true"><use href="#pc-${code(p)}"/></svg>`;

/* ---------- Engine client: two workers, so grading never delays the coach's move ---------- */
class Engine {
  constructor() {
    this.n = 0; this.cb = new Map();
    try {
      this.w = new Worker('core.js');
      this.w.onmessage = e => {
        const { id, res, err } = e.data;
        const c = this.cb.get(id);
        if (!c) return;
        this.cb.delete(id);
        if (err) c.rej(new Error(err)); else c.res(res);
      };
      this.w.onerror = () => this.fallback();
    } catch (e) { this.w = null; }
  }
  fallback() {
    this.w = null;
    const pending = [...this.cb.values()];
    this.cb.clear();
    pending.forEach(c => this.local(c.cmd, c.args).then(c.res, c.rej));
  }
  local(cmd, args) {
    return new Promise((res, rej) => setTimeout(() => { try { res(FM[cmd](...args)); } catch (e) { rej(e); } }, 20));
  }
  call(cmd, ...args) {
    if (!this.w) return this.local(cmd, args);
    const id = ++this.n;
    return new Promise((res, rej) => { this.cb.set(id, { res, rej, cmd, args }); this.w.postMessage({ id, cmd, args }); });
  }
}
const brain = new Engine(), judge = new Engine();

/* ---------- Toast and clipboard ---------- */
let toastT = 0;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('on'), 2200);
}
async function copy(text, label) {
  try { await navigator.clipboard.writeText(text); toast(label + ' copied'); return true; }
  catch (e) {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.append(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (x) {}
    ta.remove();
    toast(ok ? label + ' copied' : 'Copy was blocked. Select the text and copy it by hand.');
    return ok;
  }
}

/* ---------- Board ---------- */
class Board {
  constructor(host, o = {}) {
    this.host = host; this.o = o; this.flip = false;
    this.map = new Map(); this.uid = 0;
    this.sel = -1; this.dests = []; this.marks = {}; this.stars = new Map();
    host.classList.add('board');
    host.setAttribute('role', 'application');
    host.dataset.flip = '0';
    host.innerHTML = '<div class="sqs"></div><div class="pcs"></div><svg class="arw" viewBox="0 0 800 800" aria-hidden="true"></svg>';
    [this.sqs, this.pcs, this.arw] = host.children;
    this.cells = [];
    for (let s = 0; s < 64; s++) {
      const d = document.createElement('div');
      d.className = 'sq ' + (((s >> 3) + (s & 7)) % 2 ? 'l' : 'd');
      this.sqs.append(d);
      this.cells[s] = d;
    }
    this.layout();
    host.addEventListener('pointerdown', e => this.down(e));
    host.addEventListener('pointermove', e => this.move(e));
    host.addEventListener('pointerup', e => this.up(e));
    host.addEventListener('pointercancel', () => this.cancel());
    host.addEventListener('contextmenu', e => e.preventDefault());
  }
  xy(s) { const f = s & 7, r = s >> 3; return this.flip ? [7 - f, r] : [f, 7 - r]; }
  layout() {
    for (let s = 0; s < 64; s++) {
      const [c, r] = this.xy(s), d = this.cells[s];
      d.style.left = c * 12.5 + '%';
      d.style.top = r * 12.5 + '%';
      d.innerHTML = (c === 0 ? `<span class="co r">${(s >> 3) + 1}</span>` : '') + (r === 7 ? `<span class="co f">${FM.FILES[s & 7]}</span>` : '');
    }
    for (const p of this.map.values()) this.place(p);
    for (const [s, el] of this.stars) this.placeAt(el, s);
    this.drawArrow();
  }
  setFlip(f) { if (this.flip === f) return; this.flip = f; this.host.dataset.flip = f ? '1' : '0'; this.layout(); }
  placeAt(el, s) { const [c, r] = this.xy(s); el.style.transform = `translate(${c * 100}%,${r * 100}%)`; }
  place(p) { this.placeAt(p.el, p.s); }
  makePiece(p, s) {
    const el = document.createElement('div');
    el.className = 'pc';
    el.innerHTML = `<svg viewBox="0 0 100 100"><use href="#pc-${code(p)}"/></svg>`;
    const o = { id: ++this.uid, p, s, el };
    this.place(o);
    this.pcs.append(el);
    this.map.set(o.id, o);
    return o;
  }
  pieceAt(s) { for (const o of this.map.values()) if (o.s === s) return o; return null; }

  /* Show a position. Pieces are matched to their old elements so moves slide instead of blinking. */
  set(arr, opts = {}) {
    const anim = opts.anim !== false && !reduce;
    const want = [];
    arr.forEach((p, s) => { if (p) want.push({ s, p, done: false }); });
    const olds = [...this.map.values()], used = new Set(), plan = [];
    const take = (w, o) => { used.add(o); plan.push([w, o]); w.done = true; };
    for (const w of want) { const o = olds.find(x => !used.has(x) && x.p === w.p && x.s === w.s); if (o) take(w, o); }
    const dist = (a, b) => Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3)));
    const passes = [(o, w) => o.p === w.p, (o, w) => FM.col(o.p) === FM.col(w.p) && FM.typ(o.p) === 'p' && FM.typ(w.p) !== 'p'];
    for (const ok of passes) {
      for (const w of want) {
        if (w.done) continue;
        let best = null, bd = 99;
        for (const o of olds) { if (used.has(o) || !ok(o, w)) continue; const d = dist(o.s, w.s); if (d < bd) { bd = d; best = o; } }
        if (best) take(w, best);
      }
    }
    for (const o of olds) {
      if (used.has(o)) continue;
      this.map.delete(o.id);
      if (anim) { o.el.classList.add('out'); setTimeout(() => o.el.remove(), 280); } else o.el.remove();
    }
    for (const [w, o] of plan) {
      o.el.classList.remove('ko', 'won', 'fall', 'lift');
      if (o.p !== w.p) { o.p = w.p; o.el.querySelector('use').setAttribute('href', '#pc-' + code(w.p)); }
      if (o.s !== w.s) {
        o.s = w.s;
        if (!anim) o.el.style.transition = 'none';
        this.place(o);
        if (!anim) { void o.el.offsetWidth; o.el.style.transition = ''; }
      }
    }
    let k = 0;
    for (const w of want) {
      if (w.done) continue;
      const o = this.makePiece(w.p, w.s);
      if (anim && opts.drop !== false) { o.el.classList.add('in'); o.el.style.setProperty('--dl', (opts.stagger ? k++ * opts.stagger : 0) + 'ms'); }
    }
    this.arr = arr.slice();
  }
  /* Exit animation: every piece drops away. */
  async clear(stagger = 18) {
    if (reduce || !this.map.size) { for (const o of this.map.values()) o.el.remove(); this.map.clear(); return; }
    const list = [...this.map.values()].sort((a, b) => (b.s >> 3) - (a.s >> 3) || (a.s & 7) - (b.s & 7));
    list.forEach((o, i) => { o.el.style.setProperty('--dl', i * stagger + 'ms'); o.el.classList.add('fall'); });
    this.map.clear();
    await wait(450 + list.length * stagger);
    list.forEach(o => o.el.remove());
  }
  paint() {
    const m = this.marks, dots = this.o.showDots ? this.o.showDots() : true;
    for (let s = 0; s < 64; s++) {
      const c = this.cells[s].classList;
      c.toggle('last', !!m.last && m.last.includes(s));
      c.toggle('chk', m.check === s);
      c.toggle('sel', this.sel === s);
      c.toggle('tgt', !!m.goal && m.goal.includes(s));
      const d = dots && this.dests.find(x => x.to === s);
      c.toggle('dot', !!d && !d.cap);
      c.toggle('capt', !!d && !!d.cap);
    }
    for (const o of this.map.values()) o.el.classList.toggle('lift', o.s === this.sel);
  }
  flash(s, ok) {
    const c = this.cells[s];
    if (!c) return;
    c.classList.remove('ok', 'no'); void c.offsetWidth; c.classList.add(ok ? 'ok' : 'no');
    setTimeout(() => c.classList.remove('ok', 'no'), 720);
  }
  select(s) {
    this.sel = s;
    this.dests = s >= 0 && this.o.dests ? this.o.dests(s) : [];
    this.paint();
    if (this.o.onSelect) this.o.onSelect(s, this.dests);
  }
  setStars(list) {
    const keep = new Set(list);
    for (const [s, el] of this.stars) if (!keep.has(s)) { el.classList.add('got'); this.stars.delete(s); setTimeout(() => el.remove(), 520); }
    for (const s of list) {
      if (this.stars.has(s)) continue;
      const el = document.createElement('div');
      el.className = 'star';
      el.innerHTML = '<svg viewBox="0 0 100 100"><use href="#star"/></svg>';
      this.placeAt(el, s);
      this.pcs.append(el);
      this.stars.set(s, el);
    }
  }
  arrow(from, to, color) { this.arrowSpec = from >= 0 ? [from, to, color || '#ffb000'] : null; this.drawArrow(); }
  drawArrow() {
    if (!this.arrowSpec) { this.arw.innerHTML = ''; return; }
    const [a, b, color] = this.arrowSpec;
    const [c1, r1] = this.xy(a), [c2, r2] = this.xy(b);
    const x1 = c1 * 100 + 50, y1 = r1 * 100 + 50, x2 = c2 * 100 + 50, y2 = r2 * 100 + 50;
    const len = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / len, uy = (y2 - y1) / len, px = -uy, py = ux;
    const hw = 11, hh = 30, hl = 40, ex = x2 - ux * 18, ey = y2 - uy * 18, bx = ex - ux * hl, by = ey - uy * hl;
    const sx = x1 + ux * 22, sy = y1 + uy * 22;
    const pts = [[sx + px * hw, sy + py * hw], [bx + px * hw, by + py * hw], [bx + px * hh, by + py * hh], [ex, ey], [bx - px * hh, by - py * hh], [bx - px * hw, by - py * hw], [sx - px * hw, sy - py * hw]];
    this.arw.innerHTML = `<polygon points="${pts.map(p => p.map(v => v.toFixed(1)).join(',')).join(' ')}" fill="${color}" fill-opacity=".9" stroke="rgba(0,0,0,.35)" stroke-width="2" stroke-linejoin="round" style="filter:drop-shadow(0 0 8px ${color})"/>`;
  }
  sqAt(e) {
    const r = this.host.getBoundingClientRect();
    const c = Math.floor((e.clientX - r.left) / r.width * 8), rr = Math.floor((e.clientY - r.top) / r.height * 8);
    if (c < 0 || c > 7 || rr < 0 || rr > 7) return -1;
    return this.flip ? rr * 8 + (7 - c) : (7 - rr) * 8 + c;
  }
  down(e) {
    if (e.button > 0 || this.promoOpen) return;
    const s = this.sqAt(e);
    if (s < 0) return;
    const locked = this.o.locked && this.o.locked();
    if (this.o.onTap) this.o.onTap(s, locked);
    if (locked) return;
    if (this.sel >= 0 && this.dests.some(d => d.to === s)) { this.commit(this.sel, s, false); return; }
    const pc = this.pieceAt(s);
    if (pc && this.o.canPick && this.o.canPick(s)) {
      const again = this.sel === s;
      if (!again) { this.select(s); Snd.play('tap'); }
      this.drag = { s, pc, x: e.clientX, y: e.clientY, on: false, again };
      try { this.host.setPointerCapture(e.pointerId); } catch (x) {}
      e.preventDefault();
    } else {
      if (this.sel >= 0) this.select(-1);
      if (pc && this.o.onInfo) this.o.onInfo(s);
    }
  }
  move(e) {
    const d = this.drag;
    if (!d) return;
    if (!d.on && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
    const r = this.host.getBoundingClientRect(), sz = r.width / 8;
    if (!d.on) { d.on = true; d.pc.el.classList.add('drag'); }
    d.pc.el.style.transform = `translate(${e.clientX - r.left - sz / 2}px,${e.clientY - r.top - sz / 2}px)`;
    const s = this.sqAt(e);
    if (s !== this.hov) { if (this.hov >= 0) this.cells[this.hov].classList.remove('hov'); this.hov = s; if (s >= 0 && this.dests.some(x => x.to === s)) this.cells[s].classList.add('hov'); }
  }
  up(e) {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    if (this.hov >= 0) { this.cells[this.hov].classList.remove('hov'); this.hov = -1; }
    if (d.on) {
      d.pc.el.classList.remove('drag');
      const s = this.sqAt(e);
      if (s >= 0 && s !== d.s && this.dests.some(x => x.to === s)) { this.commit(d.s, s, true); return; }
      this.place(d.pc);
      if (s !== d.s) Snd.play('err');
    } else if (d.again) this.select(-1);
  }
  cancel() { if (this.drag) { this.drag.pc.el.classList.remove('drag'); this.place(this.drag.pc); this.drag = null; } }
  commit(from, to, dropped) {
    const pc = this.pieceAt(from);
    if (dropped && pc) { pc.el.style.transition = 'none'; pc.s = to; this.place(pc); void pc.el.offsetWidth; pc.el.style.transition = ''; }
    this.select(-1);
    if (this.o.onMove) this.o.onMove(from, to);
  }
  /* Promotion picker over the target file. Resolves with q, r, b, n, or null. */
  pick(to, color) {
    return new Promise(res => {
      const [c, r] = this.xy(to);
      const box = document.createElement('div');
      box.className = 'promo';
      box.style.left = c * 12.5 + '%';
      if (r === 0) box.style.top = '0'; else box.style.bottom = '0';
      box.innerHTML = 'qnrb'.split('').map(t => `<button data-t="${t}" aria-label="${FM.NAME[t]}"><svg viewBox="0 0 100 100"><use href="#pc-${color}${t}"/></svg></button>`).join('');
      this.promoOpen = true;
      const done = v => { this.promoOpen = false; box.remove(); document.removeEventListener('pointerdown', outside, true); res(v); };
      const outside = e => { if (!box.contains(e.target)) { e.stopPropagation(); done(null); } };
      box.addEventListener('click', e => { const b = e.target.closest('button'); if (b) done(b.dataset.t); });
      this.host.append(box);
      setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
    });
  }
}

/* Legal destinations for the piece on s, de-duplicated across promotion choices. */
const destsOf = (moves, s) => {
  const out = [];
  for (const m of moves) if (m.from === s && !out.some(x => x.to === m.to)) out.push({ to: m.to, cap: !!m.cap });
  return out;
};
const sfxFor = rec => {
  if (/#$/.test(rec.san)) return 'check';
  if (/\+$/.test(rec.san)) return 'check';
  if (rec.m.promo) return 'promote';
  if (rec.m.flag === 'k' || rec.m.flag === 'q') return 'castle';
  return rec.m.cap ? 'capture' : 'move';
};
const applyBoardPrefs = () => {
  document.documentElement.dataset.board = S.settings.board;
  $$('.board').forEach(b => b.classList.toggle('nocoords', !S.settings.coords));
};

/* ---------- Modals ---------- */
let openModal = null, lastFocus = null;
function showModal(id) {
  if (openModal) closeModal(true);
  const m = $(id);
  lastFocus = document.activeElement;
  m.hidden = false;
  requestAnimationFrame(() => requestAnimationFrame(() => m.classList.add('open')));
  openModal = m;
  Snd.play('whoosh');
  setTimeout(() => { const f = m.querySelector('.sheet button:not(.x), .sheet textarea, .sheet input'); if (f && matchMedia('(hover:hover)').matches) f.focus({ preventScroll: true }); }, 60);
}
function closeModal(instant) {
  const m = openModal;
  if (!m) return;
  openModal = null;
  m.classList.remove('open');
  if (instant || reduce) m.hidden = true; else setTimeout(() => { if (!m.classList.contains('open')) m.hidden = true; }, 240);
  if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
}
$$('.modal').forEach(m => {
  m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-close]')) closeModal(); });
});

/* ---------- Home: a demo opening plays itself ---------- */
const DEMO = [
  ['e4', 'Claims the center.'], ['e5', 'Black claims it too.'], ['Nf3', 'Develops and attacks e5.'], ['Nc6', 'Develops and defends.'],
  ['Bc4', 'Aims at f7, the weakest square.'], ['Bc5', 'Mirrors the idea.'], ['O-O', 'Castles early. King safe.'], ['Nf6', 'Hits e4 back.'],
  ['d3', 'Supports the e4 pawn.'], ['d6', 'Solid. Both sides are ready.']
];
const Home = {
  init() {
    this.board = new Board($('#hboard'), {});
    this.g = new FM.Game();
    this.i = 0;
  },
  async start() {
    $('#h-done').textContent = S.done.length + ' / ' + LESSONS.length;
    $('#h-learn').textContent = S.done.length ? (S.done.length >= LESSONS.length ? 'Review the lessons' : 'Continue the tutorial') : 'Start the tutorial';
    if (this.on) return;
    this.on = true;
    const tok = this.tok = (this.tok || 0) + 1;
    this.g.reset(); this.i = 0;
    this.board.marks = {}; this.board.paint();
    this.board.set(this.g.pos.b, { stagger: 22 });
    this.caption('Ready', 'Watch an opening play itself.');
    await wait(1500);
    while (this.on && tok === this.tok) {
      if (this.i >= DEMO.length) {
        await wait(1600);
        if (!this.on || tok !== this.tok) return;
        await this.board.clear(10);
        this.g.reset(); this.i = 0;
        this.board.marks = {}; this.board.paint();
        this.board.set(this.g.pos.b, { stagger: 22 });
        this.caption('Again', 'Every game starts from here.');
        await wait(1400);
        continue;
      }
      const [san, note] = DEMO[this.i];
      const rec = this.g.playSan(san);
      const n = Math.floor(this.i / 2) + 1;
      this.board.set(this.g.pos.b);
      this.board.marks = { last: [rec.m.from, rec.m.to] }; this.board.paint();
      this.caption((this.i % 2 ? n + '… ' : n + '. ') + rec.san, note);
      this.i++;
      await wait(1700);
    }
  },
  stop() { this.on = false; },
  caption(a, b) {
    const c = $('#hcap');
    c.style.opacity = 0;
    setTimeout(() => { c.innerHTML = `<b>${esc(a)}</b><span>${esc(b)}</span>`; c.style.opacity = 1; }, 180);
  }
};

/* ---------- Tutorial ---------- */
const LESSONS = [
  { ch: 'Basics', t: 'The board', type: 'tap', targets: ['e4', 'a1', 'h8', 'd5'],
    text: ['Chess is played on an 8 by 8 board. Columns are called files, lettered a to h. Rows are ranks, numbered 1 to 8.', 'Every square has a name: its file, then its rank.'],
    goal: 'Tap the square named here.', win: 'You can read the board. Every move in chess is written with these names.' },
  { ch: 'Basics', t: 'The rook', type: 'stars', piece: 'R', at: 'a1', stars: ['a6', 'f6', 'f2', 'h2'],
    text: ['The rook slides any distance in a straight line: up, down, left or right.', 'It cannot jump over other pieces. Worth 5 points.'],
    goal: 'Collect every star with the rook.', win: 'Rooks love open lines.' },
  { ch: 'Basics', t: 'The bishop', type: 'stars', piece: 'B', at: 'c1', stars: ['e3', 'g5', 'd8', 'a5'],
    text: ['The bishop slides diagonally, any distance.', 'It stays on one colour of square all game. Worth 3 points.'],
    goal: 'Collect every star with the bishop.', win: 'Notice it never left the dark squares.' },
  { ch: 'Basics', t: 'The queen', type: 'stars', piece: 'Q', at: 'd1', stars: ['d6', 'g3', 'b3', 'b7'],
    text: ['The queen moves like a rook and a bishop combined: straight lines and diagonals.', 'She is your strongest piece. Worth 9 points.'],
    goal: 'Collect every star with the queen.', win: 'Powerful, so guard her well.' },
  { ch: 'Basics', t: 'The king', type: 'stars', piece: 'K', at: 'e1', stars: ['f2', 'f3', 'e4', 'd5'],
    text: ['The king steps one square in any direction.', 'He is slow, but the whole game is about him: trap the enemy king to win.'],
    goal: 'Walk the king to every star.', win: 'One step at a time.' },
  { ch: 'Basics', t: 'The knight', type: 'stars', piece: 'N', at: 'b1', stars: ['c3', 'e4', 'f6', 'h7'], blockers: ['a2', 'b2', 'c2', 'd2'],
    text: ['The knight jumps in an L: two squares one way, then one square to the side.', 'It is the only piece that can jump over others. Worth 3 points.'],
    goal: 'Hop the knight to every star.', win: 'The L shape takes practice. You have it.' },
  { ch: 'Basics', t: 'The pawn', type: 'stars', piece: 'P', at: 'e2', stars: ['e4', 'e5', 'e6'],
    text: ['Pawns move straight forward, one square at a time, and never backward.', 'On its very first move, a pawn may step two squares. Worth 1 point.'],
    goal: 'Push the pawn to every star.', win: 'Small, but they shape the whole game.' },

  { ch: 'Rules', t: 'Capturing', type: 'puzzle', fen: '4k3/8/2p1r3/8/3N4/8/8/K7 w - - 0 1', goal: 'san', ans: ['Nxe6'],
    text: ['To capture, move onto an enemy piece. It leaves the board.', 'Values: pawn 1, knight 3, bishop 3, rook 5, queen 9.'],
    task: 'Your knight can capture two pieces. Take the one worth more.',
    why: { Nxc6: 'That works, but the pawn is worth 1. The rook is worth 5.' }, win: 'Plus five. Always count before you capture.' },
  { ch: 'Rules', t: 'Pawns capture sideways', type: 'puzzle', fen: '4k3/8/8/3np3/4P3/8/8/4K3 w - - 0 1', goal: 'san', ans: ['exd5'],
    text: ['A pawn moves straight, but captures one square diagonally forward.', 'Your e-pawn is blocked by the pawn in front of it.'],
    task: 'Capture the knight with your pawn.', win: 'Pawns attack diagonally. Remember it, it wins games.' },
  { ch: 'Rules', t: 'Check', type: 'puzzle', fen: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1', goal: 'check',
    text: ['When a king is attacked, it is in check.', 'The player in check must get out of it on their very next move.'],
    task: 'Give check: attack the black king.', win: 'Check! Black now has to respond to it.' },
  { ch: 'Rules', t: 'Escaping check', type: 'puzzle', fen: '4k3/8/8/8/4r3/2N5/8/4K3 w - - 0 1', goal: 'san', ans: ['Nxe4'], last: ['e8', 'e4'],
    text: ['Three ways out of check: move the king, block the line, or capture the attacker.', 'The rook on e4 is checking your king.'],
    task: 'Escape by capturing the rook.', why: { '*': 'That escapes check, but capturing the rook also wins 5 points.' }, win: 'Escaped and won a rook.' },
  { ch: 'Rules', t: 'Checkmate', type: 'puzzle', fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', goal: 'mate',
    text: ['Checkmate is check with no escape. It ends the game: whoever delivers it wins.', 'Kings boxed in by their own pawns are easy targets.'],
    task: 'Checkmate in one move.', win: 'Back-rank mate. One of the most common in real games.' },
  { ch: 'Rules', t: 'Queen and king', type: 'puzzle', fen: 'k7/8/1K6/8/8/8/8/7Q w - - 0 1', goal: 'mate',
    text: ['A queen cannot checkmate alone, but with her king nearby she can.', 'Your king guards the squares next to the black king.'],
    task: 'Checkmate in one move.', win: 'Teamwork between queen and king.' },
  { ch: 'Rules', t: 'Stalemate', type: 'puzzle', fen: 'k7/8/2K5/8/8/8/8/1Q6 w - - 0 1', goal: 'mate',
    text: ['If the player to move has no legal move and is not in check, it is stalemate: a draw.', 'When you are winning, make sure the enemy king always has a move or is in check.'],
    task: 'Checkmate in one. Do not stalemate.', win: 'Mate, not stalemate. That is the full point.' },
  { ch: 'Rules', t: 'Castling', type: 'puzzle', fen: 'rnbqk2r/pppp1ppp/5n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4', goal: 'castle',
    text: ['Once per game, the king can castle: it moves two squares toward a rook, and the rook jumps to its other side.', 'Neither piece may have moved, the squares between must be empty, and the king cannot castle out of, through or into check.'],
    task: 'Castle kingside: move your king two squares to g1.', win: 'King safe, rook ready. Castle early in most games.' },
  { ch: 'Rules', t: 'Promotion', type: 'puzzle', fen: '8/4P3/8/8/8/k7/8/4K3 w - - 0 1', goal: 'promote',
    text: ['A pawn that reaches the last rank becomes a queen, rook, bishop or knight.', 'Nearly always choose a queen.'],
    task: 'Push the pawn to e8 and promote it.', win: 'A new queen. This is why endgames are about pawns.' },
  { ch: 'Rules', t: 'En passant', type: 'puzzle', fen: '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1', goal: 'san', ans: ['exd6'], last: ['d7', 'd5'],
    text: ['A special pawn rule. If an enemy pawn jumps two squares and lands right beside your pawn, you may capture it as if it had moved one.', 'You can only do it on the very next move.'],
    task: 'Black just played d7 to d5. Capture it en passant.', win: 'En passant: French for "in passing".' },

  { ch: 'Playing well', t: 'Count before you take', type: 'puzzle', fen: '4k3/5p2/n7/8/2B5/8/8/4K3 w - - 0 1', goal: 'san', ans: ['Bxa6'],
    text: ['A piece is safe to take when nothing can take back.', 'Before every capture, ask: who defends that square?'],
    task: 'Your bishop can take a pawn or a knight. Pick the safe one.',
    why: { 'Bxf7+': 'The king takes your bishop back. You traded 3 points for 1.' }, win: 'A free knight. Undefended pieces are gifts.' },
  { ch: 'Playing well', t: 'Watch for threats', type: 'puzzle', fen: 'r1bqkbnr/pppp1ppp/2n5/8/3QP3/8/PPP2PPP/RNB1KBNR w KQkq - 1 4', goal: 'safeQueen', last: ['b8', 'c6'],
    text: ['Before each move, ask what your opponent is attacking.', 'Black\'s knight just jumped to c6 and now attacks your queen.'],
    task: 'Move the queen to a square where nothing can take her.', win: 'Saved. Checking threats every turn is the habit that matters most.' },
  { ch: 'Playing well', t: 'Opening moves', type: 'puzzle', fen: FM.START, goal: 'san', ans: ['e4', 'd4'],
    text: ['A good opening does three things: puts a pawn in the center, brings out knights and bishops, and castles the king.', 'White always moves first.'],
    task: 'Start the game: push a center pawn two squares.', why: { '*': 'Legal, but a center pawn two squares forward (e4 or d4) does more.' },
    win: 'The most popular first moves of all time. You are ready to play.' }
];

const Learn = {
  i: Math.min(S.lesson, LESSONS.length - 1),
  init() {
    this.board = new Board($('#lboard'), {
      dests: s => this.dests(s),
      canPick: s => this.canPick(s),
      onMove: (a, b) => this.move(a, b),
      onTap: s => this.tap(s),
      locked: () => this.lock || this.mode === 'tap',
      showDots: () => true
    });
    this.rail();
    $('#l-next').onclick = () => { if (this.i < LESSONS.length - 1) this.open(this.i + 1); else location.hash = '#play'; };
    $('#l-prev').onclick = () => { if (this.i > 0) this.open(this.i - 1); };
    $('#l-reset').onclick = () => this.open(this.i, true);
  },
  rail() {
    let ch = '', h = '';
    LESSONS.forEach((L, i) => {
      if (L.ch !== ch) { ch = L.ch; h += `<h3>${esc(ch)}</h3>`; }
      h += `<button data-i="${i}" class="${S.done.includes(i) ? 'done' : ''}${i === this.i ? ' on' : ''}"><span class="n">${S.done.includes(i) ? '✓' : i + 1}</span><span class="t">${esc(L.t)}</span></button>`;
    });
    const r = $('#rail');
    r.innerHTML = h;
    r.onclick = e => { const b = e.target.closest('button'); if (b) this.open(+b.dataset.i); };
    const on = r.querySelector('.on');
    if (on && r.scrollWidth > r.clientWidth) r.scrollTo({ left: on.offsetLeft - 16, behavior: reduce ? 'auto' : 'smooth' });
  },
  async open(i, reset) {
    const changing = i !== this.i || reset;
    this.i = i; S.lesson = i; persist();
    const L = LESSONS[i];
    this.mode = L.type; this.lock = false; this.won = false;
    this.rail();
    $('#l-ch').textContent = L.ch + ' · lesson ' + (i + 1) + ' of ' + LESSONS.length;
    $('#l-title').textContent = L.t;
    $('#l-text').innerHTML = L.text.map(p => `<p>${esc(p)}</p>`).join('');
    this.fb('', '');
    $('#l-next').classList.remove('glow');
    $('#l-next').textContent = i === LESSONS.length - 1 ? 'Play the coach' : 'Next lesson';
    $('#l-prev').disabled = i === 0;
    const b = this.board;
    b.arrow(-1); b.select(-1);
    if (changing && b.map.size) await b.clear(8);
    b.setFlip(false);
    b.marks = {};
    if (L.type === 'tap') {
      this.step = 0;
      b.setStars([]);
      b.set(new Array(64).fill(''));
      b.sqs.parentElement.classList.remove('nocoords');
      this.goalTap();
    } else if (L.type === 'stars') {
      this.arr = new Array(64).fill('');
      this.at = FM.idx(L.at);
      this.arr[this.at] = L.piece;
      (L.blockers || []).forEach(s => { this.arr[FM.idx(s)] = 'P'; });
      this.left = L.stars.map(FM.idx);
      this.moves = 0;
      b.set(this.arr, { stagger: 30 });
      b.setStars(this.left);
      $('#l-goal').textContent = L.goal;
      this.prog();
    } else {
      b.setStars([]);
      this.g = new FM.Game(L.fen);
      b.set(this.g.pos.b, { stagger: 14 });
      if (L.last) b.marks.last = L.last.map(FM.idx);
      this.markCheck();
      $('#l-goal').textContent = L.task;
      $('#l-prog').textContent = '';
    }
    b.paint();
    applyBoardPrefs();
    if (L.type === 'tap') b.host.classList.remove('nocoords');
    this.mirror();
  },
  goalTap() {
    const L = LESSONS[this.i];
    $('#l-goal').innerHTML = this.step < L.targets.length ? `Tap <span class="big">${L.targets[this.step]}</span>` : 'All found.';
    $('#l-prog').textContent = Math.min(this.step, L.targets.length) + ' / ' + L.targets.length;
    this.mirror();
  },
  prog() { const L = LESSONS[this.i]; $('#l-prog').textContent = (L.stars.length - this.left.length) + ' / ' + L.stars.length; this.mirror(); },
  fb(tone, text) {
    const f = $('#l-fb');
    f.className = tone;
    f.innerHTML = text ? `<span class="dotc ${tone}"></span><span>${text}</span>` : '';
    this.mirror();
  },
  /* On phones the card sits below the board, so repeat the goal and feedback right under it. */
  mirror() {
    const prog = $('#l-prog').textContent;
    $('#l-under').innerHTML = `<span class="g">${$('#l-goal').innerHTML}${prog ? ' · ' + esc(prog) : ''}</span>` + ($('#l-fb').innerHTML ? `<span class="f">${$('#l-fb').innerHTML}</span>` : '');
  },
  markCheck() {
    const p = this.g.pos;
    this.board.marks.check = p.inCheck() ? p.king(p.turn) : -1;
  },
  tap(s) {
    const L = LESSONS[this.i];
    if (L.type !== 'tap' || this.won) return;
    const want = FM.idx(L.targets[this.step]);
    if (s === want) {
      this.board.flash(s, true); Snd.play('star');
      this.step++;
      this.fb('good', `Yes, that is <b>${FM.sq(s)}</b>.`);
      this.goalTap();
      if (this.step >= L.targets.length) this.success();
    } else {
      this.board.flash(s, false); Snd.play('err');
      const t = L.targets[this.step];
      this.fb('bad', `That is <b>${FM.sq(s)}</b>. Find file <b>${t[0]}</b>, then rank <b>${t[1]}</b>.`);
    }
  },
  canPick(s) {
    if (this.won) return false;
    if (this.mode === 'stars') return s === this.at;
    if (this.mode === 'puzzle') { const p = this.g.pos.b[s]; return !!p && FM.col(p) === this.g.turn; }
    return false;
  },
  dests(s) {
    if (this.mode === 'stars') return this.geo(s);
    if (this.mode === 'puzzle') return destsOf(this.g.moves(), s);
    return [];
  },
  /* Moves for one piece on a board with no enemy king (star lessons). */
  geo(s) {
    const p = this.arr[s], t = FM.typ(p), out = [];
    const free = x => !this.arr[x];
    if (t === 'n' || t === 'k') (t === 'n' ? FM.NT : FM.KT)[s].forEach(x => { if (free(x)) out.push({ to: x }); });
    else if (t === 'p') {
      if (s + 8 < 64 && free(s + 8)) { out.push({ to: s + 8 }); if ((s >> 3) === 1 && free(s + 16)) out.push({ to: s + 16 }); }
    } else {
      const dirs = t === 'r' ? [0, 1, 2, 3] : t === 'b' ? [4, 5, 6, 7] : [0, 1, 2, 3, 4, 5, 6, 7];
      dirs.forEach(d => { for (const x of FM.RAYS[s][d]) { if (!free(x)) break; out.push({ to: x }); } });
    }
    return out;
  },
  async move(from, to) {
    const L = LESSONS[this.i];
    if (this.mode === 'stars') {
      this.arr[to] = this.arr[from]; this.arr[from] = '';
      this.at = to; this.moves++;
      this.board.set(this.arr);
      this.board.marks.last = [from, to];
      this.board.paint();
      const k = this.left.indexOf(to);
      if (k >= 0) {
        this.left.splice(k, 1);
        this.board.setStars(this.left);
        Snd.play('star');
        this.prog();
        if (!this.left.length) { this.success(); return; }
        this.fb('good', this.left.length + (this.left.length === 1 ? ' star' : ' stars') + ' to go.');
      } else { Snd.play('move'); this.fb('info', 'No star there. Keep going.'); }
      if (this.arr[to] === 'P' && (to >> 3) === 7) { this.arr[to] = 'Q'; this.board.set(this.arr); }
      if (!this.won) setTimeout(() => { if (!this.won && this.mode === 'stars') this.board.select(this.at); }, 260);
      return;
    }
    if (this.mode !== 'puzzle') return;
    const cands = this.g.moves().filter(m => m.from === from && m.to === to);
    if (!cands.length) { this.board.set(this.g.pos.b); return; }
    let promo = '';
    if (cands[0].promo) { promo = await this.board.pick(to, this.g.turn); if (!promo) { this.board.set(this.g.pos.b); return; } }
    const m = cands.find(x => (x.promo || '') === promo);
    const rec = this.g.play(m);
    Snd.play(sfxFor(rec));
    this.board.set(this.g.pos.b);
    this.board.marks.last = [from, to];
    this.markCheck();
    this.board.paint();
    const san = rec.san.replace(/[+#]$/, '');
    const st = this.g.status();
    let ok = false;
    if (L.goal === 'mate') ok = st.kind === 'checkmate';
    else if (L.goal === 'check') ok = /[+#]$/.test(rec.san);
    else if (L.goal === 'san') ok = L.ans.includes(san);
    else if (L.goal === 'promote') ok = !!m.promo;
    else if (L.goal === 'castle') ok = m.flag === 'k' || m.flag === 'q';
    else if (L.goal === 'safeQueen') ok = FM.typ(m.p) === 'q' && !FM.hanging(this.g.pos, 'w').some(h => h.p === 'Q') && !this.g.pos.attackers(to, 'b').length;
    if (ok) {
      if (st.kind === 'checkmate') { const k = this.board.pieceAt(this.g.pos.king(this.g.turn)); if (k) k.el.classList.add('ko'); }
      if (m.promo && m.promo !== 'q') this.fb('good', 'Promoted to a ' + FM.NAME[m.promo] + '. A queen is usually best, but that counts.');
      this.success();
      return;
    }
    this.lock = true;
    Snd.play('err');
    this.board.flash(to, false);
    let why = (L.why && (L.why[rec.san] || L.why[san] || L.why['*'])) || '';
    if (!why) {
      if (st.kind === 'stalemate') why = 'Stalemate! The king cannot move but is not in check, so it is a draw.';
      else if (L.goal === 'mate' && /\+$/.test(rec.san)) why = 'Check, but the king can still escape.';
      else if (L.goal === 'mate') why = 'Not checkmate. Look for a check the king cannot escape.';
      else if (L.goal === 'check') why = 'No check. Line a piece up with the king.';
      else if (L.goal === 'safeQueen') why = FM.typ(m.p) === 'q' ? 'She can still be taken there.' : 'Your queen is still under attack.';
      else if (L.goal === 'castle') why = 'Not castling. Pick up the king and move it two squares right.';
      else if (L.goal === 'promote') why = 'Push the pawn all the way to the last rank.';
      else why = 'Not quite.';
    }
    this.fb('bad', esc(why) + ' Try again.');
    await wait(1100);
    this.g.undo();
    this.board.set(this.g.pos.b);
    this.board.marks.last = L.last ? L.last.map(FM.idx) : null;
    this.markCheck();
    this.board.paint();
    this.lock = false;
  },
  success() {
    const L = LESSONS[this.i];
    this.won = true;
    if (!S.done.includes(this.i)) S.done.push(this.i);
    persist();
    Snd.play('ok');
    const b = this.board.host;
    b.classList.remove('win'); void b.offsetWidth; b.classList.add('win');
    if (!$('#l-fb').textContent || this.mode !== 'puzzle' || !/Promoted/.test($('#l-fb').textContent)) this.fb('good', '<b>Done.</b> ' + esc(L.win));
    $('#l-next').classList.add('glow');
    this.rail();
  }
};

/* ---------- Coach game ---------- */
const QUAL = [[15, 'Best', 'good'], [60, 'Good', 'good2'], [150, 'Inaccuracy', 'warn'], [350, 'Mistake', 'bad'], [Infinity, 'Blunder', 'bad']];
const Play = {
  g: new FM.Game(), user: 'w', mode: 'live', q: {}, notes: {}, view: 0, busy: false, token: 0, over: null, started: false,
  grading: new Set(), evalCache: new Map(),
  init() {
    this.board = new Board($('#pboard'), {
      dests: s => this.canPick(s) ? destsOf(this.g.moves(), s) : [],
      canPick: s => this.canPick(s),
      onMove: (a, b) => this.move(a, b),
      onSelect: (s, d) => this.info(s, d),
      onInfo: s => this.info(s, null),
      locked: () => this.locked(),
      showDots: () => S.settings.dots
    });
    $('#ava-coach').innerHTML = COACH_ICON;
    $('#p-hint').onclick = () => this.hint();
    $('#p-undo').onclick = () => this.undo();
    $('#p-flip').onclick = () => this.flip();
    $('#p-new').onclick = () => openNew();
    $('#n-first').onclick = () => this.goto(0);
    $('#n-prev').onclick = () => this.goto(this.view - 1);
    $('#n-next').onclick = () => this.goto(this.view + 1);
    $('#n-last').onclick = () => this.goto(this.g.hist.length);
    $('#mv-form').onsubmit = e => { e.preventDefault(); this.typed($('#mv-in').value); };
    $('#mlist').onclick = e => { const b = e.target.closest('button[data-p]'); if (b) this.goto(+b.dataset.p); };
    $('#coach').onclick = e => {
      const b = e.target.closest('[data-show]');
      if (b) { const u = b.dataset.show; this.board.arrow(FM.idx(u.slice(0, 2)), FM.idx(u.slice(2, 4)), '#2b59ff'); Snd.play('hint'); }
    };
  },
  /* Restore a saved game, or start fresh. */
  enter() {
    if (this.started) return;
    this.started = true;
    const sg = S.game;
    if (sg && sg.start) {
      try {
        const g = new FM.Game(sg.start);
        (sg.moves || []).forEach(u => { if (!g.playUci(u)) throw new Error('bad'); });
        g.headers = sg.headers || {};
        this.g = g; this.user = sg.user || 'w'; this.mode = sg.mode || 'live'; this.q = sg.q || {};
        this.view = sg.mode === 'review' ? Math.min(sg.view | 0, g.hist.length) : g.hist.length;
        this.board.setFlip(!!sg.flip);
        const st = g.status();
        this.over = st.over ? st : null;
        this.sync({ stagger: 14 });
        this.renderCoach();
        if (this.mode === 'live' && !this.over && g.turn !== this.user) this.botTurn();
        return;
      } catch (e) { /* fall through to a new game */ }
    }
    this.newGame(S.settings.color === 'b' ? 'b' : 'w', true);
  },
  save() {
    S.game = { start: this.g.start, moves: this.g.hist.map(h => h.uci), user: this.user, mode: this.mode, q: this.q, flip: this.board.flip, headers: this.g.headers, view: this.view };
    persist();
  },
  async newGame(color, first) {
    this.token++;
    this.busy = false; this.thinking(false);
    closeModal(true);
    if (!first) { Snd.play('whoosh'); await this.board.clear(); }
    this.g = new FM.Game();
    this.user = color; this.mode = 'live'; this.q = {}; this.notes = {}; this.view = 0; this.over = null;
    this.board.arrow(-1);
    this.board.setFlip(color === 'b');
    this.board.marks = {};
    this.sync({ stagger: 16 });
    this.renderCoach();
    this.save();
    Snd.play('intro');
    if (color === 'b') { await wait(900); this.botTurn(); }
  },
  /* Load an imported game for review. */
  async loadGame(g) {
    this.token++;
    this.busy = false; this.thinking(false);
    await this.board.clear(8);
    this.g = g; this.mode = 'review'; this.user = 'w'; this.q = {}; this.notes = {}; this.view = 0; this.over = null;
    this.board.arrow(-1);
    this.board.setFlip(false);
    const st = g.status();
    this.over = st.over ? st : null;
    this.sync({ stagger: 14 });
    this.renderCoach();
    this.save();
  },
  canPick(s) {
    if (this.locked()) return false;
    const p = this.g.pos.b[s];
    return !!p && FM.col(p) === this.user && this.g.turn === this.user;
  },
  locked() { return this.mode !== 'live' || this.busy || !!this.over || this.view !== this.g.hist.length || this.g.turn !== this.user; },
  posAt(k) { return k >= this.g.hist.length ? this.g.pos : new FM.Pos(this.g.hist[k].fen); },
  sync(opts = {}) {
    const k = this.view, pos = this.posAt(k);
    this.board.set(pos.b, opts);
    const last = k > 0 ? this.g.hist[k - 1].m : null;
    this.board.marks = { last: last ? [last.from, last.to] : null, check: pos.inCheck() ? pos.king(pos.turn) : -1 };
    if (this.over && k === this.g.hist.length && this.over.kind === 'checkmate') {
      setTimeout(() => { const kp = this.board.pieceAt(pos.king(pos.turn)); if (kp) kp.el.classList.add('ko'); }, 50);
    }
    this.board.select(-1);
    this.players();
    this.renderMoves();
    this.banner();
    this.evalBar();
    const len = this.g.hist.length;
    $('#n-first').disabled = $('#n-prev').disabled = k === 0;
    $('#n-next').disabled = $('#n-last').disabled = k >= len;
    $('#p-undo').disabled = this.mode !== 'live' || !this.g.hist.some((h, i) => this.moverOf(i) === this.user);
    $('#p-hint').disabled = this.locked();
  },
  moverOf(i) { return new FM.Pos(this.g.hist[i].fen).turn; },
  players() {
    const top = this.board.flip ? 'w' : 'b', bot = FM.opp(top);
    const h = this.g.headers || {};
    const label = c => this.mode === 'review'
      ? [h[c === 'w' ? 'White' : 'Black'] && h[c === 'w' ? 'White' : 'Black'] !== '?' ? h[c === 'w' ? 'White' : 'Black'] : (c === 'w' ? 'White' : 'Black'), c === 'w' ? 'White pieces' : 'Black pieces']
      : c === this.user ? ['You', c === 'w' ? 'White' : 'Black'] : ['Coach', LEVELS[S.settings.level - 1] + ' · ' + (c === 'w' ? 'White' : 'Black')];
    const [nt, st] = label(top), [nb, sb] = label(bot);
    $('#n-top').textContent = nt; $('#s-top').textContent = st;
    $('#n-bot').textContent = nb; $('#s-bot').textContent = sb;
    $('#ava-top').innerHTML = this.mode === 'live' && top !== this.user ? COACH_ICON : YOU_ICON(top);
    $('#ava-bot').innerHTML = this.mode === 'live' && bot !== this.user ? COACH_ICON : YOU_ICON(bot);
    /* Captured pieces from material missing versus the start position. */
    const pos = this.posAt(this.view), start = new FM.Pos(this.g.start);
    const count = b => { const c = {}; b.forEach(p => { if (p) c[p] = (c[p] || 0) + 1; }); return c; };
    const now = count(pos.b), was = count(start.b);
    let mat = 0;
    pos.b.forEach(p => { if (p) mat += (FM.col(p) === 'w' ? 1 : -1) * FM.VAL[FM.typ(p)]; });
    const took = c => { /* pieces of the other colour that c has captured */
      let h2 = '';
      for (const t of 'qrbnp') { const p = c === 'w' ? t : t.toUpperCase(); const n = Math.max(0, (was[p] || 0) - (now[p] || 0)); for (let i = 0; i < n; i++) h2 += smallPiece(p); }
      const adv = c === 'w' ? mat : -mat;
      return h2 + (adv > 0 ? `<b>+${adv}</b>` : '');
    };
    $('#c-top').innerHTML = took(top);
    $('#c-bot').innerHTML = took(bot);
  },
  thinking(on) {
    $('#think').classList.toggle('on', on);
    $('#c-turn').textContent = on ? 'thinking' : '';
  },
  banner() {
    const b = $('#banner'), len = this.g.hist.length;
    const a = $('#ban-a'), c = $('#ban-b');
    if (this.mode === 'review') {
      b.hidden = false;
      $('#ban-t').textContent = len ? `Reviewing · move ${this.view} of ${len}` : 'Reviewing a position';
      a.textContent = 'Play from here'; a.hidden = false; a.onclick = () => this.playFromHere();
      c.textContent = 'New game'; c.hidden = false; c.onclick = () => openNew();
    } else if (this.view < len) {
      b.hidden = false;
      $('#ban-t').textContent = `Looking back · move ${this.view} of ${len}`;
      a.textContent = 'Back to the game'; a.hidden = false; a.onclick = () => this.goto(len);
      c.hidden = true;
    } else b.hidden = true;
  },
  async playFromHere() {
    while (this.g.hist.length > this.view) this.g.undo();
    for (const k of Object.keys(this.q)) if (+k > this.view) delete this.q[k];
    this.mode = 'live';
    this.user = this.g.turn;
    this.over = null;
    this.board.setFlip(this.user === 'b');
    this.sync();
    this.renderCoach();
    this.save();
    Snd.play('ok');
    toast('You take over as ' + (this.user === 'w' ? 'White' : 'Black'));
  },
  goto(k) {
    const len = this.g.hist.length;
    k = Math.max(0, Math.min(len, k));
    if (k === this.view) return;
    const fwd = k > this.view;
    this.view = k;
    this.board.arrow(-1);
    this.sync();
    this.renderCoach();
    if (k > 0 && fwd) Snd.play(sfxFor(this.g.hist[k - 1])); else Snd.play('tap');
    if (this.mode === 'review') this.save();
  },
  info(s, dests) {
    const p = this.posAt(this.view).b[s];
    const el = $('#pinfo');
    el.classList.remove('bad');
    if (s < 0 || !p) { el.innerHTML = this.locked() ? '&nbsp;' : 'Tap or drag a piece to move it.'; return; }
    const t = FM.typ(p), mine = FM.col(p) === this.user;
    const n = dests ? dests.length : null;
    el.innerHTML = `<b>${mine ? 'Your' : 'Their'} ${FM.NAME[t]}</b> ${FM.HOW[t]}` + (n === null ? '.' : ` · ${n ? n + (n === 1 ? ' move' : ' moves') : 'no moves right now'}.`);
  },
  /* Moves typed as SAN (Nf3, exd5, O-O, e8=Q) or coordinates (g1f3). */
  typed(text) {
    const el = $('#pinfo'), t = String(text || '').trim();
    const say = (msg, bad) => { el.textContent = msg; el.classList.toggle('bad', !!bad); };
    if (!t) return;
    if (this.locked()) { say(this.mode === 'review' ? 'Press Play from here to take over first.' : this.view !== this.g.hist.length ? 'Go back to the latest move first.' : 'Wait for your turn.', true); return; }
    const legal = this.g.moves();
    const norm = x => x.replace(/[+#!?=\s]/g, '').replace(/0/g, 'O').toLowerCase();
    const want = norm(t);
    let m = legal.find(x => norm(this.g.pos.san(x, legal, true)) === want) || legal.find(x => FM.uciOf(x) === want.replace('-', ''));
    if (!m && /^[a-h][1-8]$/.test(want)) m = legal.find(x => FM.typ(x.p) === 'p' && FM.sq(x.to) === want && (!x.promo || x.promo === 'q'));
    if (!m) { say('"' + t + '" is not a legal move here. Try a form like Nf3, exd5, O-O or g1f3.', true); Snd.play('err'); return; }
    $('#mv-in').value = '';
    say('', false);
    this.apply(m, true);
  },
  async move(from, to) {
    const cands = this.g.moves().filter(m => m.from === from && m.to === to);
    if (!cands.length) { this.sync(); return; }
    let promo = '';
    if (cands[0].promo) { promo = await this.board.pick(to, this.user); if (!promo) { this.sync(); return; } }
    this.apply(cands.find(m => (m.promo || '') === promo), true);
  },
  apply(m, mine) {
    const fen = this.g.fen();
    const rec = this.g.play(m);
    if (!rec) return;
    this.view = this.g.hist.length;
    this.board.arrow(-1);
    Snd.play(sfxFor(rec));
    const ply = this.g.hist.length;
    this.notes[ply] = FM.explain(fen, rec.uci, this.user);
    const st = this.g.status();
    this.over = st.over ? st : null;
    this.sync();
    this.renderCoach();
    if (mine && S.settings.grade) this.grade(ply);
    this.save();
    if (this.over) { this.finish(); return; }
    if (this.mode === 'live' && this.g.turn !== this.user) this.botTurn();
  },
  async botTurn() {
    const t = ++this.token;
    this.busy = true; this.thinking(true);
    $('#p-hint').disabled = true;
    const t0 = Date.now();
    let r = null;
    try { r = await brain.call('think', this.g.fen(), S.settings.level, this.g.keys.slice(0, -1)); } catch (e) { r = null; }
    await wait(Math.max(0, 520 - (Date.now() - t0)));
    if (t !== this.token) return;
    this.busy = false; this.thinking(false);
    if (!r) { this.sync(); return; }
    const m = this.g.moves().find(x => FM.uciOf(x) === r.uci);
    if (m) this.apply(m, false); else this.sync();
  },
  async grade(ply) {
    const h = this.g.hist[ply - 1];
    if (!h || this.q[ply] || this.grading.has(ply + h.uci)) return;
    this.grading.add(ply + h.uci);
    let r = null;
    try { r = await judge.call('review', h.fen, h.uci, 2); } catch (e) {}
    this.grading.delete(ply + h.uci);
    const cur = this.g.hist[ply - 1];
    if (!r || !cur || cur.uci !== h.uci) return;
    const cl = x => Math.max(-1500, Math.min(1500, x));
    const loss = cl(r.bestScore) - cl(r.playedScore);
    let [, label, tone] = QUAL.find(([lim]) => r.best === h.uci || loss <= lim);
    if (r.best === h.uci) [label, tone] = ['Best', 'good'];
    if (new FM.Pos(h.fen).moves().length === 1) [label, tone] = ['Only move', 'good2'];
    this.q[ply] = { label, tone, better: r.best !== h.uci && loss > 60 ? r.bestSan : '', bu: r.best };
    this.renderCoach();
    this.renderMoves();
    this.save();
  },
  async evalBar() {
    const pos = this.posAt(this.view), fen = pos.fen();
    let w = this.evalCache.get(fen);
    if (w === undefined) {
      let r = null;
      try { r = await judge.call('score', fen, 2); } catch (e) { return; }
      if (!r) return;
      w = pos.turn === 'w' ? r.score : -r.score;
      this.evalCache.set(fen, w);
      if (this.posAt(this.view).fen() !== fen) return;
    }
    const mate = Math.abs(w) > FM.MATE - 1000;
    const pct = mate ? (w > 0 ? 100 : 0) : 100 / (1 + Math.exp(-w / 280));
    $('#evf').style.height = pct + '%';
    $('#evb').classList.toggle('flip', this.board.flip);
    $('#evb').title = 'Evaluation: ' + (mate ? (w > 0 ? 'White' : 'Black') + ' mates' : (w >= 0 ? '+' : '') + (w / 100).toFixed(1) + ' for White');
  },
  renderMoves() {
    const list = $('#mlist'), hist = this.g.hist;
    if (!hist.length) { list.innerHTML = '<li class="empty">No moves yet.</li>'; return; }
    const p0 = new FM.Pos(this.g.start);
    let n = p0.full, t = p0.turn, h = '';
    hist.forEach((r, i) => {
      const ply = i + 1, q = this.q[ply];
      const btn = `<button data-p="${ply}" class="${ply === this.view ? 'on' : ''}">${esc(r.san)}${q ? `<i class="${q.tone}" title="${q.label}"></i>` : ''}</button>`;
      if (t === 'w') h += `<li class="num">${n}.</li>` + btn;
      else { if (i === 0) h += `<li class="num">${n}.</li><li></li>`; h += btn; n++; }
      t = FM.opp(t);
    });
    list.innerHTML = h;
    const on = list.querySelector('.on');
    if (on) { const top = on.offsetTop - list.clientHeight / 2; list.scrollTo({ top, behavior: 'auto' }); }
  },
  entry(ply, who) {
    let n = this.notes[ply];
    const h = this.g.hist[ply - 1];
    if (!n) { n = this.notes[ply] = FM.explain(h.fen, h.uci, this.mode === 'live' ? this.user : ''); }
    if (!n) return '';
    const q = this.q[ply];
    if (!q && (this.mode === 'review' || (S.settings.grade && this.moverOf(ply - 1) === this.user))) this.grade(ply);
    const list = S.settings.notes ? n.notes : n.notes.slice().sort((a, b) => rank(b.tone) - rank(a.tone)).slice(0, 1);
    const p0 = new FM.Pos(h.fen), num = p0.full + (p0.turn === 'w' ? '.' : '…');
    return `<div class="entry"><div class="mvh"><small>${esc(who)} · move ${num}</small><span class="san">${esc(n.san)}</span><span class="words">${esc(n.words)}</span>${q ? `<span class="q ${q.tone}"><i></i>${q.label}</span>` : ''}</div>
      <ul class="notes">${list.map(x => `<li><span class="dotc ${x.tone}"></span><span>${esc(x.text)}</span></li>`).join('')}</ul>
      ${q && q.better ? `<p class="better">Stronger was <b>${esc(q.better)}</b>. <button class="lnk" data-show="${q.bu}">Show it</button></p>` : ''}</div>`;
  },
  renderCoach() {
    const c = $('#coach'), len = this.g.hist.length, k = this.view;
    let h = '';
    if (this.mode === 'review') {
      if (k === 0) h = `<div class="entry"><p class="say"><b>${len ? 'Game loaded: ' + len + ' moves.' : 'Position loaded.'}</b> Step through it with the arrows below or the arrow keys. I will explain each move and grade it.</p><p class="say">Press <b>Play from here</b> at any point to take over against the coach.</p></div>`;
      else h = this.entry(k, this.moverOf(k - 1) === 'w' ? 'White played' : 'Black played');
    } else if (k < len) {
      h = this.entry(k, this.moverOf(k - 1) === this.user ? 'You played' : 'Coach played');
    } else if (!len) {
      h = this.user === 'w'
        ? '<div class="entry"><p class="say"><b>You have White, so you move first.</b> A strong start: push the e-pawn or d-pawn two squares, then bring out your knights.</p><p class="say">Tap a piece to see where it can go. Stuck? Press <b>Hint</b>.</p></div>'
        : '<div class="entry"><p class="say"><b>You have Black.</b> The coach moves first. Watch what it does, then answer.</p></div>';
    } else {
      const lastUser = [...Array(len).keys()].reverse().find(i => this.moverOf(i) === this.user);
      const lastBot = this.moverOf(len - 1) !== this.user ? len : null;
      if (lastUser !== undefined && (!lastBot || lastUser + 1 < lastBot)) h += this.entry(lastUser + 1, 'You played');
      if (lastBot) h += this.entry(lastBot, 'Coach played');
      if (!this.over && this.g.turn === this.user) {
        const st = this.g.status();
        h += `<p class="say">${st.check ? '<b>You are in check.</b> Get your king to safety first.' : '<b>Your move.</b> Look for checks, captures and threats.'}</p>`;
      }
      if (this.over) h += `<p class="say"><b>${esc(this.resultText().title)}.</b> ${esc(this.resultText().why)}</p>`;
    }
    c.innerHTML = h;
  },
  resultText() {
    const st = this.over;
    if (!st) return { title: '', why: '' };
    const whyMap = { checkmate: 'Checkmate', stalemate: 'Draw by stalemate', fifty: 'Draw: 50 moves without a capture or pawn move', material: 'Draw: not enough pieces left to checkmate', repetition: 'Draw: the same position three times' };
    let title;
    if (st.kind === 'checkmate') title = this.mode === 'review' ? (st.winner === 'w' ? 'White wins' : 'Black wins') : st.winner === this.user ? 'You win' : 'The coach wins';
    else title = 'Draw';
    return { title, why: whyMap[st.kind] };
  },
  async finish() {
    const st = this.over, R = this.resultText();
    const won = st.kind === 'checkmate' && st.winner === this.user;
    this.g.headers.Result = st.kind === 'checkmate' ? (st.winner === 'w' ? '1-0' : '0-1') : '1/2-1/2';
    this.save();
    await wait(450);
    Snd.play(st.kind !== 'checkmate' ? 'draw' : won ? 'win' : 'lose');
    if (st.kind === 'checkmate') {
      const pos = this.g.pos;
      const loser = this.board.pieceAt(pos.king(pos.turn)), winner = this.board.pieceAt(pos.king(FM.opp(pos.turn)));
      if (loser) loser.el.classList.add('ko');
      if (winner) winner.el.classList.add('won');
    }
    await wait(1100);
    if (this.over !== st) return;
    $('#o-why').textContent = R.why;
    $('#t-over').textContent = R.title;
    const mine = Object.keys(this.q).filter(p => this.moverOf(+p - 1) === this.user).map(p => this.q[p]);
    const cnt = l => mine.filter(x => x.label === l).length;
    const good = mine.filter(x => x.tone === 'good' || x.tone === 'good2').length;
    const acc = mine.length ? Math.round(good / mine.length * 100) : null;
    const yourMoves = this.g.hist.filter((h, i) => this.moverOf(i) === this.user).length;
    $('#o-stats').innerHTML = `<div><b>${yourMoves}</b><small>your moves</small></div><div><b>${acc === null ? '–' : acc + '%'}</b><small>good or best</small></div><div><b>${LEVELS[S.settings.level - 1]}</b><small>coach level</small></div>`;
    const rows = [['Best', 'var(--blue)'], ['Good', 'var(--good2)'], ['Inaccuracy', 'var(--gold)'], ['Mistake', 'var(--coral)'], ['Blunder', 'var(--coral)']];
    const max = Math.max(1, ...rows.map(r => cnt(r[0])));
    $('#o-bars').innerHTML = mine.length ? rows.map(([l, c]) => `<div>${l}<span><i style="width:${cnt(l) / max * 100}%;background:${c}"></i></span><b>${cnt(l)}</b></div>`).join('') : '';
    showModal('#m-over');
  },
  undo() {
    if (this.mode !== 'live' || !this.g.hist.length) return;
    this.token++;
    this.busy = false; this.thinking(false);
    this.over = null;
    const pop = () => { const ply = this.g.hist.length; delete this.q[ply]; delete this.notes[ply]; this.g.undo(); };
    pop();
    while (this.g.hist.length && this.g.turn !== this.user) pop();
    this.view = this.g.hist.length;
    this.board.arrow(-1);
    this.sync();
    this.renderCoach();
    this.save();
    Snd.play('tap');
    if (this.g.turn !== this.user) this.botTurn();
  },
  flip() {
    this.board.setFlip(!this.board.flip);
    this.players();
    this.evalBar();
    this.save();
    Snd.play('whoosh');
  },
  async hint() {
    if (this.locked()) return;
    const t = this.token, fen = this.g.fen();
    $('#p-hint').disabled = true;
    let r = null;
    try { r = await brain.call('think', fen, 3); } catch (e) {}
    $('#p-hint').disabled = this.locked();
    if (!r || t !== this.token || this.g.fen() !== fen) return;
    const from = FM.idx(r.uci.slice(0, 2)), to = FM.idx(r.uci.slice(2, 4));
    this.board.arrow(from, to);
    Snd.play('hint');
    const n = FM.explain(fen, r.uci, this.user);
    const best = n.notes.find(x => x.tone === 'good') || n.notes[0];
    const c = $('#coach');
    c.querySelectorAll('.hintbox').forEach(x => x.remove());
    c.insertAdjacentHTML('beforeend', `<div class="entry hintbox"><div class="mvh"><small>Hint</small><span class="san">${esc(n.san)}</span><span class="words">${esc(n.words)}</span></div><ul class="notes"><li><span class="dotc warn"></span><span>${esc(best.text)}</span></li></ul></div>`);
  }
};
const rank = t => ({ bad: 3, good: 2, warn: 1, info: 0 }[t] || 0);

/* ---------- New game, settings, import, share ---------- */
function segLevel(host, onPick) {
  host.innerHTML = LEVELS.map((l, i) => `<button data-v="${i + 1}" class="${S.settings.level === i + 1 ? 'on' : ''}">${l}</button>`).join('');
  host.onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    S.settings.level = +b.dataset.v;
    $$('button', host).forEach(x => x.classList.toggle('on', x === b));
    persist(true); Snd.play('tap');
    if (onPick) onPick();
  };
}
let newColor = 'w';
function openNew() {
  newColor = S.settings.color || 'w';
  $$('#new-color button').forEach(b => b.classList.toggle('on', b.dataset.v === newColor));
  segLevel($('#new-level'), () => Play.players());
  showModal('#m-new');
}
$('#new-color').onclick = e => {
  const b = e.target.closest('button');
  if (!b) return;
  newColor = b.dataset.v;
  S.settings.color = newColor; persist();
  $$('#new-color button').forEach(x => x.classList.toggle('on', x === b));
  Snd.play('tap');
};
$('#new-go').onclick = () => {
  const c = newColor === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : newColor;
  if (location.hash !== '#play') location.hash = '#play';
  Play.started = true;
  Play.newGame(c);
};

function openSettings() {
  segLevel($('#set-level'), () => Play.players());
  $('#set-board').innerHTML = Object.entries(BOARDS).map(([k, [l, d]]) => `<button data-v="${k}" aria-label="${k} board" title="${k[0].toUpperCase() + k.slice(1)}" class="${S.settings.board === k ? 'on' : ''}"><i style="background:${l}"></i><i style="background:${d}"></i><i style="background:${d}"></i><i style="background:${l}"></i></button>`).join('');
  for (const k of ['dots', 'notes', 'grade', 'coords', 'sound']) $('#set-' + k).checked = !!S.settings[k];
  showModal('#m-settings');
}
$('#set-board').onclick = e => {
  const b = e.target.closest('button');
  if (!b) return;
  S.settings.board = b.dataset.v; persist(true); applyBoardPrefs();
  $$('#set-board button').forEach(x => x.classList.toggle('on', x === b));
  Snd.play('tap');
};
for (const k of ['dots', 'notes', 'grade', 'coords', 'sound']) {
  $('#set-' + k).addEventListener('change', e => {
    S.settings[k] = e.target.checked; persist(true);
    applyBoardPrefs(); soundIcon();
    Play.board.paint(); Learn.board.paint();
    if (k === 'notes' || k === 'grade') Play.renderCoach();
    Snd.play('tap');
  });
}
function soundIcon() {
  const b = $('#b-sound'), on = S.settings.sound;
  b.classList.toggle('off', !on);
  b.setAttribute('aria-pressed', on);
  b.setAttribute('aria-label', on ? 'Sound on' : 'Sound off');
  $('.wv', b).toggleAttribute('hidden', !on);
  $('.mt', b).toggleAttribute('hidden', on);
}
$('#b-sound').onclick = () => {
  S.settings.sound = !S.settings.sound; persist(true); soundIcon();
  Snd.play('tap');
  toast(S.settings.sound ? 'Sounds on' : 'Sounds off');
};
$('#b-settings').onclick = openSettings;

const EXAMPLES = [
  ['The Opera Game, 1858', '[Event "Paris"]\n[Date "1858.??.??"]\n[White "Paul Morphy"]\n[Black "Duke Karl and Count Isouard"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0'],
  ["Scholar's mate", '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0'],
  ['Queen endgame (FEN)', '8/8/8/4k3/8/8/8/3QK3 w - - 0 1']
];
$('#imp-ex').innerHTML = EXAMPLES.map((x, i) => `<button data-i="${i}">${esc(x[0])}</button>`).join('');
$('#imp-ex').onclick = e => { const b = e.target.closest('button'); if (b) { $('#imp-text').value = EXAMPLES[+b.dataset.i][1]; $('#imp-err').textContent = ''; Snd.play('tap'); } };
$('#b-import').onclick = () => { $('#imp-err').textContent = ''; showModal('#m-import'); };
async function importText(text) {
  let g;
  try { g = FM.parseGame(text); }
  catch (e) { $('#imp-err').textContent = e.message; Snd.play('err'); return false; }
  closeModal();
  if (location.hash !== '#play') location.hash = '#play';
  Play.started = true;
  await wait(260);
  Play.loadGame(g);
  toast(g.hist.length ? 'Loaded ' + g.hist.length + ' moves' : 'Position loaded');
  Snd.play('ok');
  return true;
}
$('#imp-go').onclick = () => importText($('#imp-text').value);
$('#imp-file').onchange = e => readFile(e.target.files[0]);
function readFile(f) {
  if (!f) return;
  if (f.size > 2e6) { toast('That file is too large.'); return; }
  const r = new FileReader();
  r.onload = () => { $('#imp-text').value = String(r.result); importText(String(r.result)); };
  r.readAsText(f);
}
/* Drop a .pgn anywhere on the page. */
let dragDepth = 0, dropEl = null;
addEventListener('dragenter', e => { if (![...(e.dataTransfer?.types || [])].includes('Files')) return; dragDepth++; if (!dropEl) { dropEl = document.createElement('div'); dropEl.className = 'drop-hint'; dropEl.textContent = 'Drop a PGN file to import it'; document.body.append(dropEl); } });
addEventListener('dragleave', () => { if (--dragDepth <= 0 && dropEl) { dropEl.remove(); dropEl = null; dragDepth = 0; } });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => {
  e.preventDefault(); dragDepth = 0;
  if (dropEl) { dropEl.remove(); dropEl = null; }
  const f = e.dataTransfer?.files?.[0];
  if (f) readFile(f);
});

/* Share card: drawn on a canvas, shown as an image the viewer can long-press to save. */
const imgCache = {};
const pieceImg = p => imgCache[p] || (imgCache[p] = new Promise(res => {
  const im = new Image();
  im.onload = () => res(im);
  im.onerror = () => res(null);
  im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(pieceSvg(FM.col(p), FM.typ(p), 200));
}));
let logoP = null;
const logoImg = () => logoP || (logoP = new Promise(res => {
  const im = new Image();
  im.onload = () => res(im);
  im.onerror = () => res(null);
  im.src = $('.brand .logo').src;
}));
async function drawCard() {
  const W = 1080, H = 1350, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  const [L, D] = BOARDS[S.settings.board] || BOARDS.cobalt;
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, W, H);
  const font = (w, s) => `${w} ${s}px "Inter Tight", Inter, system-ui, sans-serif`;
  const logo = await logoImg();
  if (logo) x.drawImage(logo, 78, 80, 44, 44);
  x.fillStyle = '#0b0c0f'; x.font = font(700, 36); x.textBaseline = 'middle'; x.fillText('Firstmove', 132, 102);
  const len = Play.g.hist.length, k = Play.view;
  const R = Play.over && k === len ? Play.resultText() : null;
  const title = R ? R.title + '.' : k ? 'After ' + Play.g.hist[k - 1].san : 'Starting position';
  x.font = font(700, 72); x.fillText(title, 80, 200);
  x.fillStyle = '#5d626c'; x.font = `500 32px Inter, system-ui, sans-serif`;
  const sub = R ? R.why + ' · ' + Math.ceil(len / 2) + ' moves' : (Play.mode === 'review' ? 'Game review' : 'Playing the ' + LEVELS[S.settings.level - 1].toLowerCase() + ' coach') + (k ? ' · move ' + Math.ceil(k / 2) : '');
  x.fillText(sub, 80, 262);
  const B = 920, bx = 80, by = 330, sz = B / 8, pos = Play.posAt(k), flip = Play.board.flip;
  x.fillStyle = '#0b0c0f'; x.fillRect(bx - 6, by - 6, B + 12, B + 12);
  const last = k ? [Play.g.hist[k - 1].m.from, Play.g.hist[k - 1].m.to] : [];
  for (let s = 0; s < 64; s++) {
    const f = s & 7, r = s >> 3, cx = flip ? 7 - f : f, cy = flip ? r : 7 - r;
    x.fillStyle = (f + r) % 2 ? L : D;
    x.fillRect(bx + cx * sz, by + cy * sz, sz, sz);
    if (last.includes(s)) { x.fillStyle = 'rgba(255,206,40,.25)'; x.fillRect(bx + cx * sz, by + cy * sz, sz, sz); x.strokeStyle = 'rgba(255,188,0,.95)'; x.lineWidth = 6; x.strokeRect(bx + cx * sz + 3, by + cy * sz + 3, sz - 6, sz - 6); }
  }
  if (pos.inCheck()) {
    const s = pos.king(pos.turn), f = s & 7, r = s >> 3, cx = flip ? 7 - f : f, cy = flip ? r : 7 - r;
    const gx = bx + cx * sz + sz / 2, gy = by + cy * sz + sz / 2, gr = x.createRadialGradient(gx, gy, 0, gx, gy, sz * .62);
    gr.addColorStop(0, 'rgba(255,70,48,1)'); gr.addColorStop(1, 'rgba(255,70,48,0)');
    x.fillStyle = gr; x.fillRect(bx + cx * sz, by + cy * sz, sz, sz);
  }
  for (let s = 0; s < 64; s++) {
    const p = pos.b[s];
    if (!p) continue;
    const im = await pieceImg(p);
    if (!im) continue;
    const f = s & 7, r = s >> 3, cx = flip ? 7 - f : f, cy = flip ? r : 7 - r;
    x.drawImage(im, bx + cx * sz, by + cy * sz, sz, sz);
  }
  x.fillStyle = '#5d626c'; x.font = `500 28px Inter, system-ui, sans-serif`;
  x.fillText('Learn chess by playing it.', 80, H - 50);
  x.fillStyle = '#2b59ff'; x.fillRect(W - 80 - 120, H - 52, 120, 4);
  return c;
}
async function openShare() {
  const pgn = sharePgn();
  $('#sh-raw').value = pgn;
  $('#sh-img').removeAttribute('src');
  showModal('#m-share');
  try {
    const c = await drawCard();
    $('#sh-img').src = c.toDataURL('image/png');
    shareCanvas = c;
  } catch (e) { $('#sh-img').alt = 'The picture could not be drawn in this browser.'; }
}
let shareCanvas = null;
function sharePgn() {
  const h = Object.assign({}, Play.g.headers);
  if (Play.mode === 'live') { h.White = Play.user === 'w' ? 'You' : 'Firstmove coach (' + LEVELS[S.settings.level - 1] + ')'; h.Black = Play.user === 'b' ? 'You' : 'Firstmove coach (' + LEVELS[S.settings.level - 1] + ')'; }
  return Play.g.pgn(h);
}
$('#b-share').onclick = openShare;
$('#o-share').onclick = openShare;
$('#sh-pgn').onclick = () => copy(sharePgn(), 'PGN');
$('#sh-fen').onclick = () => copy(Play.posAt(Play.view).fen(), 'FEN');
$('#sh-txt').onclick = () => {
  const R = Play.over ? Play.resultText() : null, len = Play.g.hist.length;
  const line = R ? `${R.title} (${R.why.toLowerCase()}) in ${Math.ceil(len / 2)} moves on Firstmove.` : `My game on Firstmove, ${Math.ceil(len / 2)} moves in.`;
  copy(line + '\n\n' + sharePgn(), 'Summary');
};
$('#sh-pic').onclick = async () => {
  if (!shareCanvas || !window.ClipboardItem || !navigator.clipboard?.write) { toast('Long-press or right-click the picture to save it.'); return; }
  try {
    const blob = await new Promise(r => shareCanvas.toBlob(r, 'image/png'));
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    toast('Picture copied');
  } catch (e) { toast('Long-press or right-click the picture to save it.'); }
};
$('#o-again').onclick = () => { closeModal(); setTimeout(openNew, 250); };
$('#o-review').onclick = () => { closeModal(); Play.goto(0); toast('Step through with the arrows'); };

/* ---------- Views and routing ---------- */
const VIEWS = ['home', 'learn', 'play'];
let cur = null, firstEnter = { learn: true };
function route() {
  const h = location.hash.slice(1);
  show(VIEWS.includes(h) ? h : 'home');
}
function show(v) {
  if (v === cur) return;
  const old = cur && $('#v-' + cur), nw = $('#v-' + v), prev = cur;
  cur = v;
  $$('.tabs a').forEach(a => a.classList.toggle('on', a.dataset.v === v));
  if (prev === 'home') Home.stop();
  const enter = () => {
    $$('.view').forEach(x => { x.hidden = x !== nw; x.classList.remove('leave'); });
    nw.classList.add('enter');
    requestAnimationFrame(() => requestAnimationFrame(() => nw.classList.remove('enter')));
    window.scrollTo(0, 0);
    if (v === 'home') Home.start();
    if (v === 'play') Play.enter();
    if (v === 'learn' && firstEnter.learn) { firstEnter.learn = false; Learn.open(Learn.i, true); }
  };
  if (old && !reduce) { old.classList.add('leave'); Snd.play('whoosh'); setTimeout(enter, 200); } else enter();
}

/* ---------- Keyboard ---------- */
addEventListener('keydown', e => {
  if (e.target.closest && e.target.closest('input, textarea, select')) return;
  if (e.key === 'Escape') { if (openModal) closeModal(); else { Play.board.select(-1); Learn.board.select(-1); } return; }
  if (openModal || e.metaKey || e.altKey) return;
  if (cur === 'play') {
    const k = e.key.toLowerCase();
    if (e.key === 'ArrowLeft') { Play.goto(Play.view - 1); e.preventDefault(); }
    else if (e.key === 'ArrowRight') { Play.goto(Play.view + 1); e.preventDefault(); }
    else if (e.key === 'Home') { Play.goto(0); e.preventDefault(); }
    else if (e.key === 'End') { Play.goto(Play.g.hist.length); e.preventDefault(); }
    else if (e.ctrlKey && k === 'z') { Play.undo(); e.preventDefault(); }
    else if (e.ctrlKey) return;
    else if (k === 'f') Play.flip();
    else if (k === 'h') Play.hint();
    else if (k === 'u') Play.undo();
    else if (k === 'n') openNew();
  } else if (cur === 'learn' && !e.ctrlKey) {
    if (e.key === 'ArrowRight' && Learn.i < LESSONS.length - 1) Learn.open(Learn.i + 1);
    if (e.key === 'ArrowLeft' && Learn.i > 0) Learn.open(Learn.i - 1);
    if (e.key.toLowerCase() === 'r') Learn.open(Learn.i, true);
  }
});

/* ---------- Intro ---------- */
function intro() {
  const el = $('#intro');
  const w = $('#introWord');
  w.innerHTML = [...'Firstmove'].map((ch, i) => `<span style="--i:${i}">${ch}</span>`).join('');
  if (reduce) { el.remove(); return; }
  let gone = false;
  const bye = () => { if (gone) return; gone = true; el.classList.add('bye'); setTimeout(() => el.remove(), 800); };
  el.addEventListener('pointerdown', bye);
  setTimeout(bye, 1700);
}

/* ---------- Boot ---------- */
function boot(data) {
  if (data && data.S) {
    Object.assign(S.settings, data.S.settings || {});
    if (Array.isArray(data.S.done)) S.done = data.S.done;
    if (typeof data.S.lesson === 'number') S.lesson = data.S.lesson;
    if (data.S.game) S.game = data.S.game;
    Learn.i = Math.min(S.lesson, LESSONS.length - 1);
  }
  intro();
  Home.init();
  Learn.init();
  Play.init();
  applyBoardPrefs();
  soundIcon();
  route();
  addEventListener('hashchange', route);
  /* Keep the board aligned after rotation on iOS. */
  addEventListener('orientationchange', () => setTimeout(() => window.scrollTo(0, window.scrollY), 300));
}
/* ---------- Install and offline ---------- */
let installEvt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('#b-install').hidden = false; });
addEventListener('appinstalled', () => { installEvt = null; $('#b-install').hidden = true; toast('Installed. Find Firstmove with your apps.'); });
$('#b-install').onclick = async () => {
  if (!installEvt) return;
  installEvt.prompt();
  try { await installEvt.userChoice; } catch (e) {}
  installEvt = null; $('#b-install').hidden = true;
};
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  addEventListener('load', () => { try { navigator.serviceWorker.register('sw.js').catch(() => {}); } catch (e) {} });
}

const hot = window.claude && window.claude.hot;
if (hot) {
  hot.snapshot(() => ({ S: JSON.parse(JSON.stringify(S)) }));
  hot.ready(boot);
} else boot(hot ? hot.data : null);
}
