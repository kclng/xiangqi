# Follow-ups

Review notes and deferred items, by the PR or milestone that should pick them
up. Each is either folded into that PR or deferred again there, with the
reason. Remove an item once it is done.

## Milestone 1, PR 2b (game state and adjudication)

From Muse's follow-up review of PR 2a (#2, at `9cec13a`). None block anything.

1. **`sortMoves` no longer validates its input.** Since it switched to a
   numeric sort key, invalid or identical squares sort silently instead of
   throwing `RangeError`. Restore the validation or document that it takes
   moves as given (its in-place sort is already documented).
2. **Unknown colors become Black** in `isInCheck(color)`,
   `isSquareAttacked(by)` and `generalSquare(color)`, through `sideFromColor`.
   This only happens from plain JavaScript, but is inconsistent with the
   stricter `Position.fromPieces`. One guard in `sideFromColor` covers all
   three.
3. **ESLint gaps.** `no-restricted-imports` does not catch dynamic `import()`
   or `require`; the bare built-in list omits `buffer`, `stream`, `util`,
   `assert`, `events`, `http` and others; and the `process` and `Buffer`
   globals in `engine/src` are not caught. The build config's `types: []` is
   the backstop today. Cheap hardening.
4. **Fixture loader edges.** An empty `provenance.source` passes (only its type
   is checked), and a fixture file with no `cases` list passes the loader and
   fails later in the tests.
5. **Search-facing API.** Decide what the Milestone 2 bot worker calls per
   search node before it is built on `legalMoves`/`playMove`: the game state
   sits on the internal packed make/unmake.
6. **Repetition identity.** Add an identity/hash API (Zobrist) for repetition,
   so nobody repurposes `Position.equals`, which includes the counters.

## Milestone 2 (web app)

From the PR 1 review, deferred at the time:

- A `development`/source export condition (or Vite alias) for `@xiangqi/engine`,
  so Vite dev mode does not depend on a fresh `dist/`.
- One root `check` script used by CI, the PR template and the README, instead
  of repeating the command list.
- Dependabot for npm and GitHub Actions, grouped, so the pinned action SHAs and
  caret ranges do not go stale.
- When `web/` ships bundled code, the licenses of bundled transitive
  dependencies become attribution obligations in `NOTICE.md`.
