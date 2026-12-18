/* Firstmove core: chess rules, notation, a small engine and the coach's notes.
   Loaded by the page, and also run as a Web Worker so the engine never blocks the UI. */
(function (root) {
'use strict';

const FILES = 'abcdefgh';
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const sq = i => FILES[i & 7] + ((i >> 3) + 1);
const idx = s => FILES.indexOf(s[0]) + (s.charCodeAt(1) - 49) * 8;
const col = p => (p ? (p < 'a' ? 'w' : 'b') : '');
const typ = p => p.toLowerCase();
const opp = c => (c === 'w' ? 'b' : 'w');
const cap1 = s => s.charAt(0).toUpperCase() + s.slice(1);
const uciOf = m => sq(m.from) + sq(m.to) + (m.promo || '');

/* Precomputed jump targets and sliding rays (rook directions 0-3, bishop directions 4-7). */
const NT = [], KT = [], RAYS = [];
for (let i = 0; i < 64; i++) {
  const f = i & 7, r = i >> 3;
  const jump = list => list.map(([a, b]) => [f + a, r + b])
    .filter(([x, y]) => x >= 0 && x < 8 && y >= 0 && y < 8).map(([x, y]) => y * 8 + x);
  NT[i] = jump([[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]]);
  KT[i] = jump([[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]]);
  RAYS[i] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => {
    const out = [];
    let x = f + a, y = r + b;
    while (x >= 0 && x < 8 && y >= 0 && y < 8) { out.push(y * 8 + x); x += a; y += b; }
    return out;
  });
}

/* A position: board[64] (a1 = 0, h8 = 63) holding '' or a FEN letter. */
class Pos {
  constructor(fen) { this.load(fen || START); }

  load(fen) {
    const parts = String(fen).trim().split(/\s+/);
    const rows = (parts[0] || '').split('/');
    if (rows.length !== 8) throw new Error('A FEN needs 8 ranks separated by "/".');
    const b = new Array(64).fill('');
    let kw = 0, kb = 0;
    rows.forEach((row, ri) => {
      const r = 7 - ri;
      let f = 0;
      for (const ch of row) {
        if (/[1-8]/.test(ch)) f += +ch;
        else if (/[pnbrqkPNBRQK]/.test(ch)) {
          if (f > 7) throw new Error('Rank ' + (r + 1) + ' has more than 8 squares.');
          if ((ch === 'p' || ch === 'P') && (r === 0 || r === 7)) throw new Error('Pawns cannot stand on the first or last rank.');
          b[r * 8 + f] = ch;
          if (ch === 'K') kw++;
          if (ch === 'k') kb++;
          f++;
        } else throw new Error('Unexpected "' + ch + '" in the FEN.');
      }
      if (f !== 8) throw new Error('Rank ' + (r + 1) + ' does not add up to 8 squares.');
    });
    if (kw !== 1 || kb !== 1) throw new Error('Each side needs exactly one king.');
    this.b = b;
    this.turn = parts[1] === 'b' ? 'b' : 'w';
    const c = parts[2] || '-';
    let cs = (c.includes('K') ? 1 : 0) | (c.includes('Q') ? 2 : 0) | (c.includes('k') ? 4 : 0) | (c.includes('q') ? 8 : 0);
    if (b[4] !== 'K') cs &= ~3;
    if (b[7] !== 'R') cs &= ~1;
    if (b[0] !== 'R') cs &= ~2;
    if (b[60] !== 'k') cs &= ~12;
    if (b[63] !== 'r') cs &= ~4;
    if (b[56] !== 'r') cs &= ~8;
    this.castle = cs;
    this.ep = parts[3] && /^[a-h][36]$/.test(parts[3]) ? idx(parts[3]) : -1;
    this.half = parseInt(parts[4], 10) || 0;
    this.full = Math.max(1, parseInt(parts[5], 10) || 1);
    this.stack = [];
    if (this.isAtt(this.king(opp(this.turn)), this.turn)) throw new Error('The side that just moved is still in check.');
  }

  fen() {
    let s = '';
    for (let r = 7; r >= 0; r--) {
      let e = 0;
      for (let f = 0; f < 8; f++) {
        const p = this.b[r * 8 + f];
        if (!p) e++;
        else { if (e) { s += e; e = 0; } s += p; }
      }
      if (e) s += e;
      if (r) s += '/';
    }
    const c = (this.castle & 1 ? 'K' : '') + (this.castle & 2 ? 'Q' : '') + (this.castle & 4 ? 'k' : '') + (this.castle & 8 ? 'q' : '');
    return [s, this.turn, c || '-', this.ep >= 0 ? sq(this.ep) : '-', this.half, this.full].join(' ');
  }

  key() { return this.fen().split(' ').slice(0, 4).join(' '); }
  king(c) { return this.b.indexOf(c === 'w' ? 'K' : 'k'); }

  /* Squares of `by` pieces that attack square s. With `first`, stops at the first one. */
  attackers(s, by, first) {
    const b = this.b, out = [], w = by === 'w';
    const P = w ? 'P' : 'p', N = w ? 'N' : 'n', B = w ? 'B' : 'b', R = w ? 'R' : 'r', Q = w ? 'Q' : 'q', K = w ? 'K' : 'k';
    const f = s & 7;
    const hit = x => { out.push(x); return first; };
    if (w) {
      if (f > 0 && s - 9 >= 0 && b[s - 9] === P && hit(s - 9)) return out;
      if (f < 7 && s - 7 >= 0 && b[s - 7] === P && hit(s - 7)) return out;
    } else {
      if (f > 0 && s + 7 < 64 && b[s + 7] === P && hit(s + 7)) return out;
      if (f < 7 && s + 9 < 64 && b[s + 9] === P && hit(s + 9)) return out;
    }
    for (const x of NT[s]) if (b[x] === N && hit(x)) return out;
    for (const x of KT[s]) if (b[x] === K && hit(x)) return out;
    const rays = RAYS[s];
    for (let d = 0; d < 8; d++) {
      const ray = rays[d];
      for (let j = 0; j < ray.length; j++) {
        const p = b[ray[j]];
        if (!p) continue;
        if (p === Q || p === (d < 4 ? R : B)) { if (hit(ray[j])) return out; }
        break;
      }
    }
    return out;
  }

  isAtt(s, by) { return s >= 0 && this.attackers(s, by, true).length > 0; }
  inCheck() { return this.isAtt(this.king(this.turn), opp(this.turn)); }

  /* Pseudo-legal moves. Flags: n normal, b double pawn step, c capture, e en passant,
     k / q castling; promotions carry `promo`. */
  gen(capsOnly) {
    const b = this.b, me = this.turn, out = [];
    const isMine = me === 'w' ? p => p && p < 'a' : p => p && p >= 'a';
    const isTheirs = me === 'w' ? p => p && p >= 'a' : p => p && p < 'a';
    for (let i = 0; i < 64; i++) {
      const p = b[i];
      if (!isMine(p)) continue;
      const t = typ(p);
      if (t === 'p') {
        const dir = me === 'w' ? 8 : -8, startR = me === 'w' ? 1 : 6, lastR = me === 'w' ? 7 : 0;
        const r = i >> 3, f = i & 7, to = i + dir;
        const push = (dest, capd, flag) => {
          if ((dest >> 3) === lastR) { for (const pr of 'qrbn') out.push({ from: i, to: dest, p, cap: capd, promo: pr, flag }); }
          else out.push({ from: i, to: dest, p, cap: capd, promo: '', flag });
        };
        if (to >= 0 && to < 64 && !b[to]) {
          if (!capsOnly || (to >> 3) === lastR) push(to, '', 'n');
          if (!capsOnly && r === startR && !b[to + dir]) out.push({ from: i, to: to + dir, p, cap: '', promo: '', flag: 'b' });
        }
        for (const df of [-1, 1]) {
          const ff = f + df;
          if (ff < 0 || ff > 7) continue;
          const t2 = to + df;
          if (t2 < 0 || t2 > 63) continue;
          if (isTheirs(b[t2])) push(t2, b[t2], 'c');
          else if (t2 === this.ep && !b[t2]) out.push({ from: i, to: t2, p, cap: me === 'w' ? 'p' : 'P', promo: '', flag: 'e' });
        }
        continue;
      }
      if (t === 'n' || t === 'k') {
        for (const to of (t === 'n' ? NT : KT)[i]) {
          const q = b[to];
          if (isMine(q)) continue;
          if (q) out.push({ from: i, to, p, cap: q, promo: '', flag: 'c' });
          else if (!capsOnly) out.push({ from: i, to, p, cap: '', promo: '', flag: 'n' });
        }
        if (t === 'k' && !capsOnly) {
          const o = me === 'w' ? 0 : 56, them = opp(me), R = me === 'w' ? 'R' : 'r';
          if (i === o + 4) {
            if ((this.castle & (me === 'w' ? 1 : 4)) && !b[o + 5] && !b[o + 6] && b[o + 7] === R &&
              !this.isAtt(o + 4, them) && !this.isAtt(o + 5, them) && !this.isAtt(o + 6, them))
              out.push({ from: i, to: o + 6, p, cap: '', promo: '', flag: 'k' });
            if ((this.castle & (me === 'w' ? 2 : 8)) && !b[o + 3] && !b[o + 2] && !b[o + 1] && b[o] === R &&
              !this.isAtt(o + 4, them) && !this.isAtt(o + 3, them) && !this.isAtt(o + 2, them))
              out.push({ from: i, to: o + 2, p, cap: '', promo: '', flag: 'q' });
          }
        }
        continue;
      }
      const dirs = t === 'r' ? [0, 1, 2, 3] : t === 'b' ? [4, 5, 6, 7] : [0, 1, 2, 3, 4, 5, 6, 7];
      for (const d of dirs) {
        for (const to of RAYS[i][d]) {
          const q = b[to];
          if (!q) { if (!capsOnly) out.push({ from: i, to, p, cap: '', promo: '', flag: 'n' }); continue; }
          if (isTheirs(q)) out.push({ from: i, to, p, cap: q, promo: '', flag: 'c' });
          break;
        }
      }
    }
    return out;
  }

  make(m) {
    const b = this.b, me = this.turn;
    this.stack.push([m, this.castle, this.ep, this.half, this.full]);
    b[m.from] = '';
    b[m.to] = m.promo ? (me === 'w' ? m.promo.toUpperCase() : m.promo) : m.p;
    if (m.flag === 'e') b[m.to + (me === 'w' ? -8 : 8)] = '';
    else if (m.flag === 'k') { b[m.to - 1] = b[m.to + 1]; b[m.to + 1] = ''; }
    else if (m.flag === 'q') { b[m.to + 1] = b[m.to - 2]; b[m.to - 2] = ''; }
    if (m.p === 'K') this.castle &= ~3;
    else if (m.p === 'k') this.castle &= ~12;
    if (m.from === 0 || m.to === 0) this.castle &= ~2;
    if (m.from === 7 || m.to === 7) this.castle &= ~1;
    if (m.from === 56 || m.to === 56) this.castle &= ~8;
    if (m.from === 63 || m.to === 63) this.castle &= ~4;
    this.ep = m.flag === 'b' ? (m.from + m.to) >> 1 : -1;
    this.half = (m.p === 'p' || m.p === 'P' || m.cap) ? 0 : this.half + 1;
    if (me === 'b') this.full++;
    this.turn = opp(me);
  }

  unmake() {
    const [m, c, ep, h, fu] = this.stack.pop();
    const b = this.b, me = opp(this.turn);
    this.turn = me; this.castle = c; this.ep = ep; this.half = h; this.full = fu;
    b[m.from] = m.p;
    if (m.flag === 'e') { b[m.to] = ''; b[m.to + (me === 'w' ? -8 : 8)] = m.cap; }
    else b[m.to] = m.cap;
    if (m.flag === 'k') { b[m.to + 1] = b[m.to - 1]; b[m.to - 1] = ''; }
    else if (m.flag === 'q') { b[m.to - 2] = b[m.to + 1]; b[m.to + 1] = ''; }
  }

  moves(capsOnly) {
    const me = this.turn, them = opp(me), K = me === 'w' ? 'K' : 'k';
    return this.gen(capsOnly).filter(m => {
      this.make(m);
      const ok = !this.isAtt(this.b.indexOf(K), them);
      this.unmake();
      return ok;
    });
  }

  san(m, legal, noSuffix) {
    legal = legal || this.moves();
    let s;
    if (m.flag === 'k') s = 'O-O';
    else if (m.flag === 'q') s = 'O-O-O';
    else {
      const t = typ(m.p);
      if (t === 'p') s = (m.cap ? FILES[m.from & 7] + 'x' : '') + sq(m.to) + (m.promo ? '=' + m.promo.toUpperCase() : '');
      else {
        let d = '';
        const rivals = legal.filter(o => o.p === m.p && o.to === m.to && o.from !== m.from);
        if (rivals.length) {
          const sameFile = rivals.some(o => (o.from & 7) === (m.from & 7));
          const sameRank = rivals.some(o => (o.from >> 3) === (m.from >> 3));
          d = !sameFile ? FILES[m.from & 7] : !sameRank ? String((m.from >> 3) + 1) : sq(m.from);
        }
        s = t.toUpperCase() + d + (m.cap ? 'x' : '') + sq(m.to);
      }
    }
    if (noSuffix) return s;
    this.make(m);
    if (this.inCheck()) s += this.moves().length ? '+' : '#';
    this.unmake();
    return s;
  }
}

function insufficient(b) {
  const pcs = [];
  b.forEach((p, i) => { if (p && typ(p) !== 'k') pcs.push([typ(p), ((i >> 3) + (i & 7)) & 1]); });
  if (!pcs.length) return true;
  if (pcs.length === 1 && (pcs[0][0] === 'n' || pcs[0][0] === 'b')) return true;
  return pcs.every(x => x[0] === 'b') && pcs.every(x => x[1] === pcs[0][1]);
}

const cleanSan = s => {
  s = String(s).replace(/[+#!?]/g, '').replace(/^0-0-0$/, 'O-O-O').replace(/^0-0$/, 'O-O');
  const pr = s.match(/^([a-h](?:x[a-h])?[18])=?([qrbnQRBN])$/);
  if (pr) s = pr[1] + '=' + pr[2].toUpperCase();
  return s;
};

/* A game: a start position plus the moves played from it. */
class Game {
  constructor(fen) { this.reset(fen); }
  reset(fen) {
    this.pos = new Pos(fen || START);
    this.start = this.pos.fen();
    this.hist = [];
    this.headers = {};
    this.keys = [this.pos.key()];
  }
  get turn() { return this.pos.turn; }
  fen() { return this.pos.fen(); }
  moves() { return this.pos.moves(); }
  find(from, to, promo) {
    return this.pos.moves().find(m => m.from === from && m.to === to && (m.promo || '') === (promo || '')) || null;
  }
  play(m) {
    const legal = this.pos.moves();
    const real = legal.find(x => x.from === m.from && x.to === m.to && (x.promo || '') === (m.promo || ''));
    if (!real) return null;
    const san = this.pos.san(real, legal);
    const fen = this.pos.fen();
    this.pos.make(real);
    const rec = { m: real, san, fen, uci: uciOf(real) };
    this.hist.push(rec);
    this.keys.push(this.pos.key());
    return rec;
  }
  playUci(u) {
    if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(u)) return null;
    return this.play({ from: idx(u.slice(0, 2)), to: idx(u.slice(2, 4)), promo: u[4] || '' });
  }
  playSan(text) {
    const t = cleanSan(text);
    const legal = this.pos.moves();
    for (const m of legal) if (this.pos.san(m, legal, true) === t) return this.play(m);
    const low = t.toLowerCase();
    if (/^[a-h][1-8]-?[a-h][1-8][qrbn]?$/.test(low)) return this.playUci(low.replace('-', ''));
    return null;
  }
  undo() {
    if (!this.hist.length) return null;
    this.pos.unmake();
    this.keys.pop();
    return this.hist.pop();
  }
  status() {
    const legal = this.pos.moves();
    if (!legal.length) return this.pos.inCheck()
      ? { over: true, kind: 'checkmate', winner: opp(this.pos.turn) }
      : { over: true, kind: 'stalemate' };
    if (this.pos.half >= 100) return { over: true, kind: 'fifty' };
    if (insufficient(this.pos.b)) return { over: true, kind: 'material' };
    const k = this.keys[this.keys.length - 1];
    if (this.keys.filter(x => x === k).length >= 3) return { over: true, kind: 'repetition' };
    return { over: false, check: this.pos.inCheck() };
  }
  pgn(extra) {
    const d = new Date();
    const date = d.getFullYear() + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + String(d.getDate()).padStart(2, '0');
    const h = Object.assign({ Event: 'Casual game', Site: 'Firstmove', Date: date, White: '?', Black: '?', Result: '*' }, this.headers, extra || {});
    if (this.start !== START) { h.SetUp = '1'; h.FEN = this.start; }
    let out = Object.entries(h).map(([k, v]) => '[' + k + ' "' + String(v).replace(/["\\]/g, '') + '"]').join('\n') + '\n\n';
    const p0 = new Pos(this.start);
    let n = p0.full, t = p0.turn;
    const toks = [];
    this.hist.forEach((r, i) => {
      if (t === 'w') toks.push(n + '.');
      else if (i === 0) toks.push(n + '...');
      toks.push(r.san);
      if (t === 'b') n++;
      t = opp(t);
    });
    toks.push(h.Result);
    let line = '';
    for (const tk of toks) {
      if ((line + ' ' + tk).trim().length > 79) { out += line.trim() + '\n'; line = ''; }
      line += ' ' + tk;
    }
    return out + line.trim() + '\n';
  }
}

const FEN_RE = /^\s*([pnbrqkPNBRQK1-8]{1,8}\/){7}[pnbrqkPNBRQK1-8]{1,8}(\s+[wb](\s+(-|[KQkq]{1,4})(\s+(-|[a-h][36]))?(\s+\d+\s+\d+)?)?)?\s*$/;

/* Reads a PGN or a FEN. Returns a Game, or throws an Error with a readable message. */
function parseGame(text) {
  text = String(text || '').replace(/\r/g, '').trim();
  if (!text) throw new Error('Paste a PGN or a FEN first.');
  if (FEN_RE.test(text)) {
    let f = text.trim().split(/\s+/);
    if (f.length === 1) f.push('w');
    if (f.length === 2) f.push('-', '-');
    if (f.length === 4) f.push('0', '1');
    return new Game(f.join(' '));
  }
  const headers = {};
  text.replace(/\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]/g, (_, k, v) => { headers[k] = v; return ''; });
  let body = text.replace(/\[[^\]]*\]/g, ' ').replace(/\{[^}]*\}/g, ' ').replace(/;[^\n]*/g, ' ');
  let prev;
  do { prev = body; body = body.replace(/\([^()]*\)/g, ' '); } while (body !== prev);
  body = body.replace(/\$\d+/g, ' ').replace(/(1-0|0-1|1\/2-1\/2|\*)\s*$/g, ' ').replace(/\d+\s*\.(\s*\.\.)?/g, ' ');
  const toks = body.split(/\s+/).filter(Boolean);
  const g = new Game(headers.FEN || START);
  const p0 = new Pos(g.start), shift = p0.turn === 'b' ? 1 : 0;
  toks.forEach((tk, i) => {
    if (g.playSan(tk)) return;
    const n = p0.full + Math.floor((i + shift) / 2), side = (i + shift) % 2 ? n + '...' : n + '.';
    throw new Error('Could not read move ' + side + ' "' + tk.slice(0, 12) + '". Check that move and the ones before it.');
  });
  if (!toks.length && !headers.FEN) throw new Error('No moves found. A PGN looks like "1. e4 e5 2. Nf3".');
  g.headers = headers;
  return g;
}

/* ---------------- Engine ---------------- */
const PV = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
const PST = {
  p: [0,0,0,0,0,0,0,0, 50,50,50,50,50,50,50,50, 10,10,20,30,30,20,10,10, 5,5,10,25,25,10,5,5, 0,0,0,20,20,0,0,0, 5,-5,-10,0,0,-10,-5,5, 5,10,10,-20,-20,10,10,5, 0,0,0,0,0,0,0,0],
  n: [-50,-40,-30,-30,-30,-30,-40,-50, -40,-20,0,0,0,0,-20,-40, -30,0,10,15,15,10,0,-30, -30,5,15,20,20,15,5,-30, -30,0,15,20,20,15,0,-30, -30,5,10,15,15,10,5,-30, -40,-20,0,5,5,0,-20,-40, -50,-40,-30,-30,-30,-30,-40,-50],
  b: [-20,-10,-10,-10,-10,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,10,10,5,0,-10, -10,5,5,10,10,5,5,-10, -10,0,10,10,10,10,0,-10, -10,10,10,10,10,10,10,-10, -10,5,0,0,0,0,5,-10, -20,-10,-10,-10,-10,-10,-10,-20],
  r: [0,0,0,0,0,0,0,0, 5,10,10,10,10,10,10,5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, 0,0,0,5,5,0,0,0],
  q: [-20,-10,-10,-5,-5,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,5,5,5,0,-10, -5,0,5,5,5,5,0,-5, 0,0,5,5,5,5,0,-5, -10,5,5,5,5,5,0,-10, -10,0,5,0,0,0,0,-10, -20,-10,-10,-5,-5,-10,-10,-20],
  km: [-30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -20,-30,-30,-40,-40,-30,-30,-20, -10,-20,-20,-20,-20,-20,-20,-10, 20,20,0,0,0,0,20,20, 20,30,10,0,0,10,30,20],
  ke: [-50,-40,-30,-20,-20,-30,-40,-50, -30,-20,-10,0,0,-10,-20,-30, -30,-10,20,30,30,20,-10,-30, -30,-10,30,40,40,30,-10,-30, -30,-10,30,40,40,30,-10,-30, -30,-10,20,30,30,20,-10,-30, -30,-30,0,0,0,0,-30,-30, -50,-30,-30,-30,-30,-30,-30,-50]
};
const MATE = 100000;

/* Static score in centipawns from the side to move's view. */
function evaluate(pos) {
  const b = pos.b;
  let npm = 0, s = 0, bw = 0, bb = 0;
  for (let i = 0; i < 64; i++) { const p = b[i]; if (p && p !== 'p' && p !== 'P' && p !== 'k' && p !== 'K') npm += PV[typ(p)]; }
  const kt = npm <= 2600 ? PST.ke : PST.km;
  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (!p) continue;
    const w = p < 'a', t = typ(p), r = i >> 3, f = i & 7;
    const v = PV[t] + (t === 'k' ? kt : PST[t])[w ? (7 - r) * 8 + f : r * 8 + f];
    s += w ? v : -v;
    if (t === 'b') { if (w) bw++; else bb++; }
  }
  if (bw > 1) s += 30;
  if (bb > 1) s -= 30;
  return pos.turn === 'w' ? s : -s;
}

function makeSearch(pos, ms, seen) {
  const past = new Set(seen || []);
  const t0 = Date.now();
  let nodes = 0;
  const S = { stop: false };
  const order = (list, pv) => list.map(m => [m,
    (pv && m.from === pv.from && m.to === pv.to && m.promo === pv.promo) ? 1e7 :
      (m.cap ? 10000 + 10 * PV[typ(m.cap)] - PV[typ(m.p)] : 0) + (m.promo ? 8000 + PV[m.promo] : 0)])
    .sort((a, b) => b[1] - a[1]).map(x => x[0]);
  const tick = () => { if ((++nodes & 1023) === 0 && Date.now() - t0 > ms) S.stop = true; return S.stop; };
  function qs(alpha, beta, d) {
    if (tick()) return 0;
    if (d < 4 && pos.inCheck()) {
      /* In check there is no standing pat: try every evasion. */
      const ev = pos.moves();
      if (!ev.length) return -MATE + 50 + d;
      for (const m of order(ev)) {
        pos.make(m);
        const sc = -qs(-beta, -alpha, d + 1);
        pos.unmake();
        if (S.stop) return 0;
        if (sc >= beta) return sc;
        if (sc > alpha) alpha = sc;
      }
      return alpha;
    }
    const stand = evaluate(pos);
    if (d >= 6 || stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    for (const m of order(pos.moves(true))) {
      pos.make(m);
      const sc = -qs(-beta, -alpha, d + 1);
      pos.unmake();
      if (S.stop) return 0;
      if (sc >= beta) return sc;
      if (sc > alpha) alpha = sc;
    }
    return alpha;
  }
  function nega(depth, alpha, beta, ply) {
    if (tick()) return 0;
    if (ply <= 2 && past.size && past.has(pos.key())) return 0; /* repeating a game position heads for a draw */
    if (depth <= 0) return qs(alpha, beta, 0);
    const list = pos.moves();
    if (!list.length) return pos.inCheck() ? -MATE + ply : 0;
    let best = -Infinity;
    for (const m of order(list)) {
      pos.make(m);
      const sc = -nega(depth - 1, -beta, -alpha, ply + 1);
      pos.unmake();
      if (S.stop) return 0;
      if (sc > best) best = sc;
      if (sc > alpha) alpha = sc;
      if (alpha >= beta) break;
    }
    return best;
  }
  /* Iterative deepening at the root. `full` scores every root move exactly. */
  function root(maxDepth, full) {
    let done = null, pv = null;
    for (let d = 1; d <= maxDepth; d++) {
      const list = order(pos.moves(), pv);
      if (!list.length) return null;
      let alpha = -Infinity, best = null;
      const scores = [];
      for (const m of list) {
        pos.make(m);
        const sc = full ? -nega(d - 1, -Infinity, Infinity, 1) : -nega(d - 1, -Infinity, -alpha, 1);
        pos.unmake();
        if (S.stop) break;
        scores.push({ m, sc });
        if (sc > alpha) { alpha = sc; best = m; }
      }
      if (S.stop && done) break;
      if (best) { done = { move: best, score: alpha, depth: d, scores }; pv = best; }
      if (S.stop || Math.abs(alpha) > MATE - 1000) break;
    }
    return done;
  }
  return { root, nega, S };
}

const LEVELS = [
  { depth: 1, ms: 300, noise: 200, slip: 0.2 },
  { depth: 2, ms: 700, noise: 35, slip: 0.05 },
  { depth: 3, ms: 1500, noise: 12, slip: 0 },
  { depth: 4, ms: 2600, noise: 0, slip: 0 }
];

/* Picks a move for the computer. level is 1 to 4. */
function think(fen, level, seen) {
  const pos = new Pos(fen);
  const L = LEVELS[Math.max(0, Math.min(3, (level || 2) - 1))];
  const r = makeSearch(pos, L.ms, seen).root(L.depth, L.noise > 0);
  if (!r) return null;
  let pick = r.move;
  if (L.noise > 0) {
    const ok = r.scores.filter(x => x.sc >= r.score - L.noise && Math.abs(r.score) < MATE - 1000);
    if (Math.random() < L.slip) {
      const loose = r.scores.filter(x => x.sc > r.score - 450);
      pick = loose[Math.floor(Math.random() * loose.length)].m;
    } else if (ok.length) pick = ok[Math.floor(Math.random() * ok.length)].m;
  }
  const chosen = r.scores.find(x => x.m === pick);
  return { uci: uciOf(pick), score: chosen ? chosen.sc : r.score, depth: r.depth };
}

/* Engine opinion on a played move: best move, its score and the played move's score (mover's view). */
function review(fen, uci, depth) {
  const pos = new Pos(fen);
  const s = makeSearch(pos, 900);
  const r = s.root(depth || 2, false);
  if (!r) return null;
  const legal = pos.moves();
  const m = legal.find(x => uciOf(x) === uci);
  if (!m) return null;
  let played = r.score;
  if (uciOf(r.move) !== uci) {
    pos.make(m);
    const s2 = makeSearch(pos, 700);
    played = -s2.nega(Math.max(0, r.depth - 1), -Infinity, Infinity, 1);
    pos.unmake();
  }
  return { best: uciOf(r.move), bestSan: pos.san(r.move, legal), bestScore: r.score, playedScore: played, depth: r.depth };
}

/* Quick score of a position (side to move's view), used by the evaluation bar. */
function score(fen, depth) {
  const pos = new Pos(fen);
  if (!pos.moves().length) return { score: pos.inCheck() ? -MATE : 0 };
  const r = makeSearch(pos, 600).root(depth || 2, false);
  return { score: r ? r.score : evaluate(pos) };
}

/* ---------------- Coach ---------------- */

/* Pieces of `side` that can be won: attacked and undefended, or attacked by something cheaper. */
function hanging(pos, side) {
  const out = [], other = opp(side);
  for (let s = 0; s < 64; s++) {
    const p = pos.b[s];
    if (!p || col(p) !== side || typ(p) === 'k') continue;
    const atk = pos.attackers(s, other);
    if (!atk.length) continue;
    const def = pos.attackers(s, side);
    const real = atk.filter(a => typ(pos.b[a]) !== 'k' || !def.length);
    if (!real.length) continue;
    const v = VAL[typ(p)];
    if (!def.length) out.push({ s, p, free: true, by: pos.b[real[0]] });
    else {
      const cheap = real.filter(a => VAL[typ(pos.b[a])] < v);
      if (cheap.length) out.push({ s, p, free: false, by: pos.b[cheap[0]] });
    }
  }
  return out.sort((a, b) => VAL[typ(b.p)] - VAL[typ(a.p)]);
}

function moveWords(m) {
  if (m.flag === 'k') return 'Castles kingside';
  if (m.flag === 'q') return 'Castles queenside';
  const n = cap1(NAME[typ(m.p)]);
  let s = m.cap ? n + ' takes the ' + NAME[typ(m.cap)] + ' on ' + sq(m.flag === 'e' ? m.to + (col(m.p) === 'w' ? -8 : 8) : m.to)
    : n + ' to ' + sq(m.to);
  if (m.promo) s += ' and becomes a ' + NAME[m.promo];
  return s;
}

/* Plain-language notes on one move.
   pov: the learner's colour ('w' / 'b'), or '' to speak about White and Black. */
function explain(fen, uci, pov) {
  const pos = new Pos(fen);
  const me = pos.turn, them = opp(me);
  const legal = pos.moves();
  const m = legal.find(x => uciOf(x) === uci);
  if (!m) return null;
  const owner = c => pov ? (c === pov ? 'your' : 'their') : (c === 'w' ? "White's" : "Black's");
  const Owner = c => cap1(owner(c));
  const san = pos.san(m, legal);
  const notes = [];
  const add = (tone, text) => notes.push({ tone, text });
  const full = pos.full, t = typ(m.p), name = NAME[t];

  /* What was available before the move. */
  let mateSan = '';
  for (const x of legal) {
    pos.make(x);
    const mate = pos.inCheck() && !pos.moves().length;
    pos.unmake();
    if (mate) { mateSan = pos.san(x, legal); break; }
  }
  const freeBefore = hanging(pos, them).filter(h => h.free && VAL[typ(h.p)] >= 3)[0];
  const castleBefore = pos.castle & (me === 'w' ? 3 : 12);

  pos.make(m);
  const after = pos.moves();
  const check = pos.inCheck();
  const mate = check && !after.length;

  if (mate) add('good', 'Checkmate. The king is attacked and has no way out.');
  else if (!after.length) add('warn', 'Stalemate: no legal moves, but no check either. The game is a draw.');
  else if (check) add(pov === them ? 'bad' : 'good', pov === them
    ? 'Check: your king is attacked. Move it, block the line, or capture the attacker.'
    : 'Check. The ' + (pov ? 'enemy' : (them === 'w' ? 'white' : 'black')) + ' king must get out of it first.');

  if (m.flag === 'k' || m.flag === 'q') add('good', 'Castling tucks the king behind pawns and brings a rook toward the middle.');
  if (m.flag === 'e') add('info', 'En passant: a pawn that jumped two squares can be captured as if it had moved one.');
  if (m.promo) add('good', 'Promotion: the pawn reached the last rank and became a ' + NAME[m.promo] + '.');

  if (m.cap && !mate) {
    const v = VAL[typ(m.cap)], mine = VAL[m.promo || t];
    const back = pos.attackers(m.to, them).length > 0;
    if (!back) add('good', 'Wins a ' + NAME[typ(m.cap)] + ' (worth ' + v + ') for free.');
    else if (mine > v) add('warn', 'Takes a ' + NAME[typ(m.cap)] + ' (' + v + '), but the ' + name + ' (' + mine + ') can be taken back.');
    else if (mine === v && t !== 'k') add('info', 'An even trade: ' + v + ' for ' + v + '.');
    else if (t !== 'k') add('good', 'Wins material: the ' + NAME[typ(m.cap)] + ' is worth ' + v + ', the ' + name + ' only ' + mine + '.');
  }

  if (full <= 10 && !m.cap && !mate) {
    const home = me === 'w' ? 0 : 7;
    if (t === 'p' && [27, 28, 35, 36].includes(m.to)) add('good', 'Claims the center. Pawns in the middle give the pieces room.');
    if ((t === 'n' || t === 'b') && (m.from >> 3) === home) add('good', 'Develops a piece. Knights and bishops belong off the back rank early.');
    if (t === 'n' && ((m.to & 7) === 0 || (m.to & 7) === 7)) add('warn', 'A knight on the edge reaches fewer squares.');
    if (t === 'q' && full <= 6) add('warn', 'Early queen moves can get chased by smaller pieces, which costs time.');
    if (t === 'k' && m.flag !== 'k' && m.flag !== 'q' && castleBefore) add('warn', 'Moving the king gives up the right to castle.');
    if (t === 'p' && (m.from & 7) === 5 && full <= 8) add('warn', 'Moving the f-pawn early opens lines toward the king.');
  }

  /* What the moved piece now attacks. */
  if (!mate && after.length) {
    const targets = [];
    for (let s = 0; s < 64; s++) {
      const p = pos.b[s];
      if (!p || col(p) !== them || typ(p) === 'k') continue;
      if (!pos.attackers(s, me).includes(m.to)) continue;
      const undefended = pos.attackers(s, them).length === 0;
      if (undefended || VAL[typ(p)] > VAL[typ(pos.b[m.to])]) targets.push(s);
    }
    const list = targets.map(s => 'the ' + NAME[typ(pos.b[s])] + ' on ' + sq(s));
    if (check) list.unshift('the king');
    if (list.length >= 2) add('good', 'Fork: one ' + NAME[typ(pos.b[m.to])] + ' attacks ' + list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1] + '.');
    else if (targets.length === 1) add(pov === them ? 'bad' : 'info', 'Threat: it attacks ' + owner(them) + ' ' + NAME[typ(pos.b[targets[0]])] + ' on ' + sq(targets[0]) + '.');

    const hangMine = hanging(pos, me)[0];
    if (hangMine) {
      const where = NAME[typ(hangMine.p)] + ' on ' + sq(hangMine.s);
      const how = hangMine.free ? 'is undefended and can be captured' : 'can be taken by a ' + NAME[typ(hangMine.by)];
      add(pov === me || !pov ? 'bad' : 'good', hangMine.s === m.to
        ? Owner(me) + ' ' + where + ' ' + how + '.'
        : 'Heads up: ' + owner(me) + ' ' + where + ' ' + how + '.');
    }
    const hangThem = hanging(pos, them).filter(h => !targets.includes(h.s))[0];
    if (hangThem && pov === them) add('warn', 'Watch out: your ' + NAME[typ(hangThem.p)] + ' on ' + sq(hangThem.s) +
      (hangThem.free ? ' is undefended and under attack.' : ' is attacked by a ' + NAME[typ(hangThem.by)] + '.'));
  }

  if (mateSan && !mate) add('bad', 'Missed: ' + mateSan + ' was checkmate.');
  else if (freeBefore && !mate && m.to !== freeBefore.s) add('warn', 'Missed: the ' + NAME[typ(freeBefore.p)] + ' on ' + sq(freeBefore.s) + ' was free to take.');

  if (!notes.length) add('info', 'A quiet move. Each turn, look for checks, captures and threats first.');
  pos.unmake();
  return { san, words: moveWords(m), notes, check, mate, uci, cap: m.cap, flag: m.flag, promo: m.promo, piece: m.p };
}

/* What a single piece does, for the hover / select line. */
const HOW = {
  p: 'moves straight ahead, captures one square diagonally',
  n: 'jumps in an L shape, over anything',
  b: 'slides any distance diagonally',
  r: 'slides any distance in straight lines',
  q: 'slides any distance, straight or diagonal',
  k: 'steps one square in any direction'
};

const api = {
  START, NAME, VAL, HOW, FILES, Pos, Game, parseGame, sq, idx, col, typ, opp, uciOf,
  evaluate, think, review, score, explain, hanging, moveWords, MATE, NT, KT, RAYS
};

if (typeof window === 'undefined' && typeof self !== 'undefined' && typeof importScripts === 'function') {
  self.onmessage = e => {
    const { id, cmd, args } = e.data || {};
    let res = null, err = null;
    try { res = api[cmd].apply(null, args || []); } catch (x) { err = String((x && x.message) || x); }
    self.postMessage({ id, res, err });
  };
}
root.FM = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : this);
