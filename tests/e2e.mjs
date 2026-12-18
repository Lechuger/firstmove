// End-to-end checks in headless Chromium. Run: npm run test:e2e
import { chromium, devices } from 'playwright';
import { serve } from '../scripts/serve.mjs';

const PORT = 8799, URL = `http://localhost:${PORT}/index.html`;
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail && !ok ? ' :: ' + detail : ''}`); };

const server = await serve(PORT);
const browser = await chromium.launch();

async function page(opts = {}) {
  const ctx = await browser.newContext(opts);
  const p = await ctx.newPage();
  p.problems = [];
  p.on('pageerror', e => p.problems.push('pageerror: ' + e.message));
  p.on('console', m => { if (['error', 'warning'].includes(m.type()) && !/fonts\.g|ERR_FAILED/.test(m.text())) p.problems.push(m.type() + ': ' + m.text()); });
  await p.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort()); // keep runs offline and deterministic
  return p;
}
const sq = async (p, board, s) => {
  const b = await p.locator(board).boundingBox();
  const flip = await p.$eval(board, el => el.dataset.flip === '1');
  let f = s.charCodeAt(0) - 97, r = +s[1] - 1;
  if (flip) { f = 7 - f; r = 7 - r; }
  return [b.x + (f + 0.5) * b.width / 8, b.y + (7 - r + 0.5) * b.height / 8];
};
const tap = async (p, board, s) => { const [x, y] = await sq(p, board, s); await p.mouse.click(x, y); await p.waitForTimeout(250); };
const visibleViews = p => p.$$eval('.view', v => v.filter(x => !x.hidden).map(x => x.id));

try {
  /* Desktop flow */
  const p = await page({ viewport: { width: 1360, height: 860 } });
  await p.goto(URL);
  await p.waitForSelector('#intro', { state: 'detached', timeout: 5000 });
  check('home is the only visible view on load', JSON.stringify(await visibleViews(p)) === '["v-home"]', JSON.stringify(await visibleViews(p)));

  await p.click('.tabs a[data-v=learn]');
  await p.waitForTimeout(900);
  check('learn is the only visible view', JSON.stringify(await visibleViews(p)) === '["v-learn"]');
  await p.click('#rail button[data-i="1"]'); await p.waitForTimeout(900);
  for (const s of ['a1', 'a6']) await tap(p, '#lboard', s);
  for (const s of ['f6', 'f2', 'h2']) { await p.waitForTimeout(300); await tap(p, '#lboard', s); } // piece stays selected
  check('rook lesson completes with auto-selected piece', /Done/.test(await p.textContent('#l-fb')), await p.textContent('#l-fb'));
  await p.click('#rail button[data-i="13"]'); await p.waitForTimeout(900);
  await tap(p, '#lboard', 'b1'); await tap(p, '#lboard', 'b6');
  check('stalemate lesson explains a stalemate', /Stalemate/.test(await p.textContent('#l-fb')));
  await p.waitForTimeout(1300);
  await tap(p, '#lboard', 'b1'); await tap(p, '#lboard', 'b7');
  check('stalemate lesson accepts the mate', /Done/.test(await p.textContent('#l-fb')));

  await p.click('.tabs a[data-v=play]'); await p.waitForTimeout(1500);
  await tap(p, '#pboard', 'e2'); await tap(p, '#pboard', 'e4');
  await p.waitForFunction(() => document.querySelectorAll('#mlist button').length >= 2, null, { timeout: 8000 });
  check('coach replies to a move', (await p.$$('#mlist button')).length === 2);
  await p.waitForSelector('#coach .q', { timeout: 6000 }).catch(() => {});
  check('your move gets a grade', !!(await p.$('#coach .q')));
  await p.click('#p-hint'); await p.waitForSelector('#coach .hintbox', { timeout: 6000 }).catch(() => {});
  check('hint shows an arrow and a note', !!(await p.$('#pboard .arw polygon')) && !!(await p.$('#coach .hintbox')));
  await p.click('#p-undo'); await p.waitForTimeout(500);
  check('undo takes back both moves', (await p.$$('#mlist button')).length === 0);
  await p.fill('#mv-in', 'Nh5'); await p.press('#mv-in', 'Enter'); await p.waitForTimeout(200);
  check('an illegal typed move is explained', /not a legal move/.test(await p.textContent('#pinfo')));
  await p.fill('#mv-in', 'nf3'); await p.press('#mv-in', 'Enter');
  await p.waitForFunction(() => document.querySelectorAll('#mlist button').length >= 2, null, { timeout: 8000 }).catch(() => {});
  check('a typed move is played and answered', /Nf3/.test(await p.textContent('#mlist')) && (await p.$$('#mlist button')).length === 2);
  await p.click('#p-flip'); await p.waitForTimeout(300);
  check('flip exposes board orientation', (await p.getAttribute('#pboard', 'data-flip')) === '1');
  await p.click('#p-flip'); await p.waitForTimeout(300);
  await p.click('#p-undo'); await p.waitForTimeout(400);

  /* Import: errors, then a real game */
  await p.click('#b-import'); await p.waitForTimeout(350);
  await p.fill('#imp-text', '1. e4 e5 2. Kxe8'); await p.click('#imp-go'); await p.waitForTimeout(200);
  check('bad PGN shows a readable error', /Kxe8/.test(await p.textContent('#imp-err')), await p.textContent('#imp-err'));
  await p.click('#imp-ex button[data-i="0"]'); await p.click('#imp-go'); await p.waitForTimeout(1500);
  check('imported game loads 33 moves', (await p.$$('#mlist button')).length === 33);
  for (let i = 0; i < 4; i++) await p.keyboard.press('ArrowRight');
  await p.waitForTimeout(400);
  check('arrow keys step through a review', /move 4 of 33/.test(await p.textContent('#ban-t')));
  const active = await p.$eval('#mlist', l => { const on = l.querySelector('.on'); const a = l.getBoundingClientRect(), b = on.getBoundingClientRect(); return b.top >= a.top && b.bottom <= a.bottom; });
  check('move list keeps the current move in view', active);

  /* Play from a mate-in-one position to reach the end screen */
  await p.click('#b-import'); await p.waitForTimeout(350);
  await p.fill('#imp-text', '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1'); await p.click('#imp-go'); await p.waitForTimeout(1200);
  await p.click('#ban-a'); await p.waitForTimeout(500);
  await tap(p, '#pboard', 'a1'); await tap(p, '#pboard', 'a8');
  await p.waitForSelector('#m-over.open', { timeout: 6000 }).catch(() => {});
  check('checkmate opens the result sheet', (await p.textContent('#t-over')) === 'You win');
  await p.click('#o-share'); await p.waitForFunction(() => document.querySelector('#sh-img').src.startsWith('data:image/png'), null, { timeout: 6000 }).catch(() => {});
  check('share card renders as a PNG', (await p.$eval('#sh-img', i => i.naturalWidth)) === 1080);
  check('share PGN contains the result', /1-0/.test(await p.inputValue('#sh-raw')));
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);

  /* Promotion picker */
  await p.click('#b-import'); await p.waitForTimeout(350);
  await p.fill('#imp-text', '8/4P3/8/8/8/k7/8/4K3 w - - 0 1'); await p.click('#imp-go'); await p.waitForTimeout(1200);
  await p.click('#ban-a'); await p.waitForTimeout(500);
  await tap(p, '#pboard', 'e7'); await tap(p, '#pboard', 'e8');
  check('promotion picker opens', !!(await p.$('#pboard .promo')));
  await p.click('#pboard .promo button[data-t="n"]'); await p.waitForTimeout(400);
  check('under-promotion to a knight is played', /e8=N/.test(await p.textContent('#mlist')));

  /* Settings persist */
  await p.click('#b-settings'); await p.waitForTimeout(350);
  await p.click('#set-board button[data-v="clay"]');
  await p.click('label:has(#set-sound)');
  await p.keyboard.press('Escape');
  await p.reload(); await p.waitForTimeout(2500);
  check('board colour persists after reload', (await p.$eval('html', h => h.dataset.board)) === 'clay');
  check('sound setting persists after reload', (await p.getAttribute('#b-sound', 'aria-pressed')) === 'false');
  const sw = await p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return !!r; });
  check('offline service worker registers', sw);
  check('no console errors or warnings on desktop', !p.problems.length, p.problems.join(' | '));

  /* Install metadata and icon parity */
  const head = await p.evaluate(() => ({
    manifest: document.querySelector('link[rel=manifest]')?.getAttribute('href'),
    apple: document.querySelector('link[rel=apple-touch-icon]')?.getAttribute('href'),
    capable: document.querySelector('meta[name=apple-mobile-web-app-capable]')?.content,
    status: document.querySelector('meta[name=apple-mobile-web-app-status-bar-style]')?.content,
    title: document.querySelector('meta[name=apple-mobile-web-app-title]')?.content,
    favicon: document.querySelector('link[rel=icon][type="image/svg+xml"]')?.getAttribute('href'),
    logo: document.querySelector('.brand img')?.getAttribute('src')
  }));
  check('iOS install tags present', head.apple && head.capable === 'yes' && head.status && head.title, JSON.stringify(head));
  check('in-app logo and favicon are the same file', head.logo && head.logo === head.favicon, JSON.stringify(head));
  let manifest = null;
  try { manifest = await (await fetch(new globalThis.URL(head.manifest || 'missing', URL))).json(); } catch {}
  check('manifest is standalone with matching colours', manifest && manifest.display === 'standalone' && manifest.theme_color && manifest.background_color && manifest.name);
  const icons = (manifest?.icons || []).concat([{ src: head.apple, sizes: '180x180', purpose: 'apple' }]);
  check('manifest lists 192, 512 any and 512 maskable', ['192x192 any', '512x512 any', '512x512 maskable'].every(k => icons.some(i => `${i.sizes} ${i.purpose || 'any'}` === k)));
  for (const ic of icons) {
    const r = await p.evaluate(async ({ src }) => {
      const img = new Image(); img.src = src;
      try { await img.decode(); } catch { return null; }
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
      const x = c.getContext('2d'); x.drawImage(img, 0, 0);
      const px = (fx, fy) => [...x.getImageData(Math.floor(fx * c.width), Math.floor(fy * c.height), 1, 1).data];
      return { w: c.width, h: c.height, mid: px(0.5, 0.5), tl: px(0.36, 0.36), br: px(0.64, 0.64), tr: px(0.64, 0.36) };
    }, { src: new globalThis.URL(ic.src, URL).href });
    const [w] = ic.sizes.split('x').map(Number);
    const near = (a, b) => a && a.slice(0, 3).every((v, i) => Math.abs(v - b[i]) < 40);
    check(`icon ${ic.src} (${ic.purpose || 'any'}) is ${ic.sizes} and shows the logo`, r && (ic.sizes === 'any' || (r.w === w && r.h === w)) && near(r.tl, [11, 12, 15]) && near(r.br, [43, 89, 255]) && near(r.tr, [255, 255, 255]), JSON.stringify(r));
  }

  /* Phone: no sideways scroll, goal visible under the board */
  const m = await page({ ...devices['iPhone SE'] });
  await m.goto(URL + '#learn'); await m.waitForTimeout(3000);
  for (const v of ['#learn', '#play', '#home']) {
    await m.evaluate(h => { location.hash = h; }, v); await m.waitForTimeout(1200);
    const over = await m.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(`no sideways scroll on a 375px phone (${v})`, over <= 0, 'overflow ' + over);
  }
  await m.evaluate(() => { location.hash = '#learn'; }); await m.waitForTimeout(1200);
  check('lesson goal repeats under the board on phones', await m.isVisible('#l-under') && /Tap/.test(await m.textContent('#l-under')));
  await m.evaluate(() => { location.hash = '#play'; }); await m.waitForTimeout(1500);
  const [x1, y1] = await sq(m, '#pboard', 'g1'), [x2, y2] = await sq(m, '#pboard', 'f3');
  await m.touchscreen.tap(x1, y1); await m.waitForTimeout(250); await m.touchscreen.tap(x2, y2);
  await m.waitForFunction(() => document.querySelectorAll('#mlist button').length >= 1, null, { timeout: 6000 }).catch(() => {});
  check('touch taps move pieces', /Nf3/.test(await m.textContent('#mlist')));
  check('no console errors or warnings on phone', !m.problems.length, m.problems.join(' | '));

  /* Dark mode renders with dark ground */
  const d = await page({ viewport: { width: 1200, height: 800 }, colorScheme: 'dark' });
  await d.goto(URL + '#play'); await d.waitForTimeout(2500);
  const bg = await d.evaluate(() => getComputedStyle(document.body).backgroundColor);
  check('dark mode uses a dark background', bg === 'rgb(12, 13, 16)', bg);
} finally {
  await browser.close();
  server.close();
}
const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
