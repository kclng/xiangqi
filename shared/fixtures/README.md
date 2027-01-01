# shared/fixtures

Versioned JSON test cases shared by the TypeScript engine and the
Python training code. Both must pass every case. See spec
§4.4 and [`docs/contract.md`](../../docs/contract.md).

These files are not reformatted by Prettier, so that both languages read
exactly the same bytes.

## Common header

Every file starts with:

```json
{
  "schema": "xiangqi-fixtures/<kind>",
  "fixture_schema_version": 1,
  "contract_version": 1
}
```

A loader must refuse a file whose `schema`, `fixture_schema_version` or
`contract_version` it does not know, and should check that the case list is there
and not empty, that case ids are unique and that every case has a provenance
with a source (the TypeScript loader does). `fixture_schema_version` changes when a
file's layout changes; `contract_version` when the expected answers change
because the contract changed. So only `record.json` and
`encoding.json` say 1, and the others 0.

Every case has a `provenance` object:

- `kind`: `published` (counts taken from a cited external source),
  `handcrafted` (worked out by hand from the rules), or `generated` (made by
  a program). If that program is the code under test, such a case only shows that nothing has
  changed, not that it is right. For `encoding.json` it is a separate script, written from the
  contract: `training/tests/encoding_fixture.py`;
- `source`: where it came from; `url` when there is one.

## Files

| File              | Cases                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `perft.json`      | `{ id, fen, original_fen, dialect, depths: { "<depth>": count } }`: leaf counts of the legal-move tree. `original_fen` is the FEN as the source wrote it.                                                                                                                                                                                                                                                                          |
| `movegen.json`    | `{ id, fen, fen_mode?, note, in_check, legal_moves }`: the side to move's legal moves in ICCS, sorted as strings. `fen_mode` is `"permissive"` for positions only permissive parsing accepts (default `"strict"`).                                                                                                                                                                                                                 |
| `fen.json`        | `{ id, mode, input, expect, note }`, plus for `expect: "accept"`: `canonical` (the FEN the parser must write back) and `normalizations` (the exact sequence of normalization kinds, contract §3.3). Only accept/reject is checked for rejected cases.                                                                                                                                                                              |
| `transforms.json` | `positions: { id, fen, mirror, color_swap }` (canonical FENs) and `moves: { move, mirror, color_swap }` (ICCS).                                                                                                                                                                                                                                                                                                                    |
| `game.json`       | `{ id, initial_fen, fen_mode?, ply_cap, moves_iccs, note, fens, result, reason, in_check, occurrences }`: a game under `house-v1`. `fens` is the FEN after each ply; the rest describes the end: status, whether the side to move is in check, and how often the final position has occurred.                                                                                                                                      |
| `record.json`     | `{ id, expect, field?, note, record }`: game records to accept or reject (contract §6). `field` (rejected cases) names the field at fault, `null` if the record is not an object; like `FenError.code`, it is a hint and optional to check.                                                                                                                                                                                        |
| `encoding.json`   | `cases: { id, initial_fen, moves_iccs, note, pieces, ones, repeated, halfmove, policy }`: what a network sees after the moves (contract §7). `ones` lists the numbers of planes 0–13 that are 1, and `pieces` the same as squares by plane, seen by the side to move. `own_checks` and `their_checks` are for planes 15 and 16. `policy` has the index of every legal move, in normal ICCS. `values: { id, result, side, index }`. |

In `game.json`, the status before every ply is `ongoing`, since no move can
follow the end of a game; only the status after the last ply is spelled out. A
runner should check that too, and should run every case mirrored and
color-swapped (contract §2.4).

In `record.json`, `record` can be any JSON value. Numbers follow contract §6: a
Python loader must accept `300.0` as 300, and must not take `true` and `false` for
1 and 0. There are cases for both.

## Sources

- Initial-position perft, depths 1–4: the published counts in spec §4.4
  (44 / 1,920 / 79,666 / 3,290,240), confirmed at depth 4 by Fairy-Stockfish.
- Two further perft positions, depth 4: Fairy-Stockfish
  [`tests/perft.sh`](https://github.com/fairy-stockfish/Fairy-Stockfish/blob/master/tests/perft.sh)
  (GPL-3.0 project; only the positions and counts, which are facts, are used
  here, not its code). Their FENs are already canonical.
- `game.json`: positions, moves and outcomes composed by hand from the contract,
  except two mutual-check cycles found by computer search and then checked by
  hand (their provenance says so). The FENs after each ply were filled in by a
  script that only moves pieces; no expected value came from the engine.
- Everything else: handcrafted.
