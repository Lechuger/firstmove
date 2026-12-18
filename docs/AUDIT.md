# Audit report

Agent 1 (QA, bug and UX audit). Checks run: ESLint, 9 unit tests (`tests/core.test.js`), 33 browser checks (`tests/e2e.mjs`) on desktop, a 375px phone and dark mode.

First run: lint 1 error, unit 8 of 9 passed, browser 26 of 33 passed.

## Critical

None. No crashes, no console errors, no broken imports.

## High

| ID | Problem | Where |
|----|---------|-------|
| H1 | Settings changed in the last 120 ms before a reload or tab close are lost. Saving is debounced and never flushed. (2 browser checks failed.) | `app.js:25` |
| H2 | The app cannot be installed with a proper icon. There's no manifest, no `apple-touch-icon`, and no PNG icons. The in-app logo is built from CSS spans, so no icon can be generated from it. (5 browser checks failed.) | `index.html:8-9`, `index.html:383`, `index.html:376` |
| H3 | The coach warns "can be taken back" on a capture that is checkmate. (Unit check failed.) | `core.js:612` |

## Medium

| ID | Problem | Where |
|----|---------|-------|
| M1 | The engine ignores repetition. While winning, the coach can repeat moves and draw by accident. Quiescence also stands pat while in check. | `core.js:420` |
| M2 | PGN errors count tokens, not chess moves. In `1. e4 e5 2. Ke3` the error says "move 3" instead of "move 2". | `core.js:381` |
| M3 | The board can't be used with a keyboard or a screen reader. There's no other way to enter a move. | `app.js` Board, `index.html` play view |
| M4 | There's no offline support. Once installed, the app needs the network to open. | none |
| M5 | `theme-color` is always white, so the status bar doesn't match in dark mode. | `index.html:9` |
| M6 | `dvh` has no fallback. Older iOS (before 15.4) drops these rules and the board loses its height cap. | `index.html:147,168,176,196,268` |

## Polish

| ID | Problem | Where |
|----|---------|-------|
| P1 | Unused parameter `locked` (lint error). | `app.js:677` |
| P2 | The evaluation label `#evl` is never shown. Dead markup. | `index.html:456` |
| P3 | The board's orientation isn't exposed (`data-flip`). Tests and assistive tools can't read it. | `app.js:223` |
| P4 | The share card draws its own copy of the logo, not the shared asset. | `app.js:1334` |
| P5 | Chrome's install prompt is never surfaced. There's no Install button. | none |

## Resolution

Agent 2 fixed every item. Then Agent 1 re-ran all checks: ESLint clean, 11 of 11 unit tests, 42 of 42 browser checks.

| ID | Fix |
|----|-----|
| H1 | Saves flush on `pagehide` and when the tab is hidden. Settings save immediately. |
| H2 | `icons/logo.svg` is now the only logo. The header, intro, favicon, share card and every app icon use it. `npm run icons` generates the PNGs and the ICO. The manifest and the iOS tags were added. |
| H3 | Capture notes are skipped on a mating move. |
| M1 | The engine gets the game's earlier positions and scores a repetition as a draw. Quiescence searches check evasions. |
| M2 | Errors name the chess move, for example `move 2. "Ke3"`. |
| M3 | Added a "Type a move" field (SAN or coordinates) with a spoken error line (`aria-live`). |
| M4 | Added `sw.js`: an offline app shell and cached fonts. |
| M5 | There are now light and dark `theme-color` tags. |
| M6 | Added `vh` fallbacks before each `dvh` rule. |
| P1 to P5 | Removed the unused parameter and the dead label. Added `data-flip`. The share card draws `logo.svg`. Added an Install button for Chrome's install prompt, plus iOS steps in Settings. |

The browser tests check icon parity directly. Each icon file is decoded, and the ink, white and blue quadrants of the logo are sampled. Icons are padded, never cropped: 84% for "any", 58% for maskable (inside the 80% safe zone) and 70% for the Apple icon on white.
