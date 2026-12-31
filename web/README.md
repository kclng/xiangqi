# web

Static Vite + React + TypeScript app for playing Xiangqi, to be hosted on GitHub
Pages. See §3.2 of the [spec](../docs/claude-spec-handoff-v4.md).

**Status:** Milestone 2, PR 1. Two people can play a full game on one device.
Not here yet: deployment, saved games and shareable positions (PR 2), and bots
(PR 3).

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
- `src/App.tsx`: status line, controls and move list. `src/text.ts`: all wording.
- `src/style.css`: sizes the board to fit a phone screen without scrolling, in both
  orientations. Very small windows scroll instead of shrinking the board further.
  Pinch-zoom is off, because the board takes every touch and a zoomed page could
  not be zoomed back from it; the system zoom still works.

The app imports the engine's TypeScript source through an alias (in
`vite.config.ts` and `tsconfig.json`), so it can never run against a stale build.
`npm run smoke` covers the built engine package.

Needs Safari 16.4 or a browser of similar age (March 2023), Vite's default target.

Piece characters use the device's own Chinese font; none is bundled. Red pieces
are light discs and Black pieces dark ones, so the sides differ without color.
