# web

Static Vite + React + TypeScript app for playing Xiangqi, to be hosted on GitHub
Pages. See §3.2 of the [spec](../docs/claude-spec-handoff-v4.md).

**Status:** Milestone 2, PR 2. Two people can play a full game on one device, close
the page and carry on later, and share a position as a link. Bots come in PR 3.

```sh
npm run dev     # from the repository root; no engine build needed
npm run dev -w @xiangqi/web -- --host   # also reachable from a phone on your network
npm test -w @xiangqi/web
npm run build -w @xiangqi/web && npm run preview -w @xiangqi/web
```

## How it is put together

- `src/session.ts`: the app's state and a reducer: the game's history, the
  selected piece, and which side is at the bottom. No React or DOM. Rules come
  only from the engine's `GameState`; undo goes back to an earlier one.
- `src/Board.tsx`: one SVG drawing (hidden from screen readers) under a grid of 90
  invisible buttons, one full cell each, which take every tap and key. Flipping
  changes only where squares are drawn, never their coordinates.
- `src/controller.ts`: owns what is on screen and keeps it in step with the saved game,
  which all tabs share. It checks storage right before every change, so that an old tab
  cannot overwrite a newer game, and saves at once. No React or DOM, so two tabs are
  two controllers in a test. The check and the write are not one atomic step; that
  would only matter for moves made in two tabs within the same few milliseconds.
- `src/storage.ts`: the saved form of a game, an engine game record in a versioned
  wrapper.
- `src/link.ts`: links to a position, `#fen=` and the FEN with `_` for spaces.
  `src/browser.ts`: the share sheet and the address bar.
- `src/App.tsx`: status line, controls and move list. `src/text.ts`: all wording.
- `src/style.css`: sizes the board to fit a phone screen without scrolling, in both
  orientations. Very small windows scroll instead of shrinking the board further.
  Pinch-zoom is off, because the board takes every touch and a zoomed page could
  not be zoomed back from it; the system zoom still works.

The app imports the engine's TypeScript source through an alias (in
`vite.config.ts` and `tsconfig.json`), so it can never run against a stale build.
`npm run smoke` covers the built engine package.

## Saved games in Safari

If you use Safari for seven days without opening the app, Safari may delete its saved
game. An app added to the home screen is exempt, but has its own saved game, separate
from Safari's.

## Deployment

Each push to `main` that passes CI is published to GitHub Pages by the `deploy` job in
`.github/workflows/ci.yml`, which then fetches the live page and its files. The
repository's Pages source must be "GitHub Actions". Files in `public/` are copied as
they are. `icon.svg` is original artwork, drawn without a font; the two PNGs are
renderings of it at 180 and 512 pixels, so redo them if it changes.

Needs Safari 16.4 or a browser of similar age (March 2023), Vite's default target.

Piece characters use the device's own Chinese font; none is bundled. Red pieces
are light discs and Black pieces dark ones, so the sides differ without color.
