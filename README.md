# Firstmove

Learn chess by playing it. Firstmove is a small web app with two parts:

- **Tutorial.** Twenty short lessons. Collect stars with each piece, then solve one-move puzzles on capturing, check, checkmate, stalemate, castling, promotion and en passant.
- **Coach game.** Play a computer coach at one of four levels. After every move it explains, in plain words, what the move did, what it threatens and what was missed. It also grades your moves (Best, Good, Inaccuracy, Mistake, Blunder).

Also included: hints, undo, flip board, move review with arrow keys, typed moves (`Nf3`, `e2e4`), PGN/FEN import (paste, file or drag and drop), and sharing as PGN, FEN or a picture. Sounds are synthesized, it works in light and dark mode, and it runs offline once installed.

There's no build step, no framework and no runtime dependencies: just `index.html`, `app.js` and `core.js`.

## Run it locally

You need Node.js 18 or newer.

```bash
npm install      # dev tools only: ESLint and Playwright
npm start        # serves the app at http://localhost:8080
```

Any static file server works too (for example `python3 -m http.server`). Opening `index.html` straight from disk also works, but then the engine runs on the main thread and offline mode is off.

## Check it

```bash
npm run lint       # ESLint
npm test           # rules, notation, engine and coach unit tests
npm run test:e2e   # browser tests in headless Chromium (desktop, phone, dark mode, install icons)
npm run check      # all three
```

If Playwright can't find a browser, run `npx playwright install chromium` once.

## Install it as an app

The app needs to be served over HTTPS (GitHub Pages works) or from `localhost`.

- **iPhone or iPad:** open the page in Safari, tap **Share**, then **Add to Home Screen**.
- **Android:** in Chrome, tap the menu, then **Install app** (or **Add to Home screen**).
- **Windows, macOS, Linux:** in Chrome or Edge, click the install icon in the address bar, or use the **Install** button in the app's header.

The home screen icon is made from the same logo the app shows in its header.

### Publish with GitHub Pages

1. On GitHub, open **Settings**, then **Pages**.
2. Under **Source**, choose **Deploy from a branch**. Pick `main` and `/ (root)`.
3. Open `https://<user>.github.io/<repo>/` and install it from there.

## Icons

`icons/logo.svg` is the single source of truth: the header logo, the favicon and every app icon come from it. After editing it, regenerate the rest:

```bash
npm run icons
```

This writes `apple-touch-icon.png` (180), `icon-192.png`, `icon-512.png`, the maskable versions, `favicon.ico` (16/32/48) and `favicon.svg`.

## Files

| Path | What it is |
|------|------------|
| `index.html` | Markup and styles |
| `app.js` | Interface: board, tutorial, coach game, import and share, sound |
| `core.js` | Chess rules, PGN/FEN, engine and coach notes. Also runs as a Web Worker |
| `sw.js` | Service worker for offline use |
| `manifest.webmanifest` | Install metadata |
| `icons/` | Logo and generated app icons |
| `tests/` | Unit tests and browser tests |
| `scripts/` | Local server and icon generator |
| `docs/AUDIT.md` | QA audit and what was fixed |

## License

MIT
