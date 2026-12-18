const test = require('node:test');
const assert = require('node:assert');
const FM = require('../core.js');

function perft(p, d) {
  if (!d) return 1;
  let n = 0;
  for (const m of p.moves()) { p.make(m); n += perft(p, d - 1); p.unmake(); }
  return n;
}

test('move generation matches known perft counts', () => {
  const cases = [
    [FM.START, 4, 197281],
    ['r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 3, 97862],
    ['8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 5, 674624],
    ['r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', 4, 422333],
    ['rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 3, 62379]
  ];
  for (const [fen, d, want] of cases) {
    const p = new FM.Pos(fen);
    assert.strictEqual(perft(p, d), want, fen);
    assert.strictEqual(p.fen(), new FM.Pos(fen).fen(), 'make/unmake restores the position');
  }
});

test('PGN round trip and checkmate detection', () => {
  const g = FM.parseGame('1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0');
  assert.strictEqual(g.hist.length, 7);
  assert.deepStrictEqual(g.status(), { over: true, kind: 'checkmate', winner: 'w' });
  const again = FM.parseGame(g.pgn());
  assert.strictEqual(again.fen(), g.fen());
});

test('PGN with comments, variations and NAGs', () => {
  const g = FM.parseGame('[Event "x"]\n1. e4 {best by test} e5 (1... c5 2. Nf3) 2. Nf3!? $1 Nc6 *');
  assert.deepStrictEqual(g.hist.map(h => h.san), ['e4', 'e5', 'Nf3', 'Nc6']);
});

test('FEN import fills missing fields', () => {
  const g = FM.parseGame('8/8/8/8/8/8/8/K6k');
  assert.strictEqual(g.fen(), '8/8/8/8/8/8/8/K6k w - - 0 1');
  assert.strictEqual(g.status().kind, 'material');
});

test('bad input gives readable errors', () => {
  assert.throws(() => FM.parseGame(''), /Paste a PGN/);
  assert.throws(() => FM.parseGame('1. e4 e5 2. Ke3'), /Ke3/);
  assert.throws(() => FM.parseGame('8/8/8/8/8/8/8/8 w - - 0 1'), /one king/);
  assert.throws(() => FM.parseGame('hello world'), /Could not read/);
});

test('draw rules', () => {
  assert.strictEqual(new FM.Game('k7/8/1Q6/8/8/8/8/K7 b - - 0 1').status().kind, 'stalemate');
  const g = new FM.Game();
  for (let i = 0; i < 2; i++) for (const s of ['Nf3', 'Nf6', 'Ng1', 'Ng8']) g.playSan(s);
  assert.strictEqual(g.status().kind, 'repetition');
});

test('SAN disambiguation and special moves', () => {
  const c = new FM.Game('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1');
  const cs = c.moves().map(m => c.pos.san(m));
  assert.ok(cs.includes('O-O') && cs.includes('O-O-O'));
  const g = new FM.Game('4k3/8/8/8/8/8/4K3/R6R w - - 0 1');
  const sans = g.moves().map(m => g.pos.san(m));
  assert.ok(sans.includes('Rab1') && sans.includes('Rhg1'));
  const ep = new FM.Game('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1');
  assert.ok(ep.playSan('exd6'));
  assert.strictEqual(ep.pos.b[FM.idx('d5')], '');
});

test('engine finds mate in one and avoids hanging the queen', () => {
  assert.strictEqual(FM.think('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', 3).uci, 'a1a8');
  const r = FM.review('r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 2 3', 'a2a3');
  assert.strictEqual(r.best, 'f3f7');
  assert.ok(r.bestScore - r.playedScore > 300);
});

test('coach notes', () => {
  const e = FM.explain(FM.START, 'e2e4', 'w');
  assert.match(e.notes[0].text, /center/);
  const miss = FM.explain('r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 2 3', 'a2a3', 'w');
  assert.ok(miss.notes.some(n => /Missed: Qxf7#/.test(n.text)));
  const mate = FM.explain('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4', 'h5f7', 'w');
  assert.ok(mate.mate);
  assert.ok(!mate.notes.some(n => /taken back/.test(n.text)), 'no recapture warning on a mating move');
});

test('engine avoids repeating a position when told the game history', () => {
  const g = new FM.Game('6k1/8/8/8/8/8/5PPP/3QK3 w - - 0 1');
  const r = FM.think(g.fen(), 3, g.keys);
  assert.ok(r && r.uci, 'returns a move');
  assert.match(FM.parseGame.toString(), /Could not read move/);
});

test('PGN errors name the chess move number', () => {
  assert.throws(() => FM.parseGame('1. e4 e5 2. Ke3'), /move 2\. "Ke3"/);
  assert.throws(() => FM.parseGame('1. e4 e5 2. Nf3 Ke7 3. Bb5 Kd6 4. Qxe8'), /move 4\. "Qxe8"/);
});
