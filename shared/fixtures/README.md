# shared/fixtures

Versioned JSON test cases shared by the TypeScript engine and, from
Milestone 3, the Python implementation. Both must pass every case. See spec
§4.4 and [`docs/contract.md`](../../docs/contract.md).

These files are not reformatted by Prettier, so that both languages read
exactly the same bytes.

## Common header

Every file starts with:

```json
{
  "schema": "xiangqi-fixtures/<kind>",
  "fixture_schema_version": 1,
  "contract_version": 0
}
```

A loader must refuse a file whose `schema`, `fixture_schema_version` or
`contract_version` it does not know, and should check that case ids are unique
and every case has a provenance (the TypeScript loader does). `fixture_schema_version` changes when a
file's layout changes; `contract_version` when the expected answers change
because the contract changed.

Every case has a `provenance` object:

- `kind`: `published` (counts taken from a cited external source),
  `handcrafted` (worked out by hand from the rules), or `generated`
  (produced by the engine; regression evidence only, not correctness
  evidence);
- `source`: where it came from; `url` when there is one.

## Files

| File              | Cases                                                                                                                                                                                                                                                 |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `perft.json`      | `{ id, fen, original_fen, dialect, depths: { "<depth>": count } }`: leaf counts of the legal-move tree. `original_fen` is the FEN as the source wrote it.                                                                                             |
| `movegen.json`    | `{ id, fen, fen_mode?, note, in_check, legal_moves }`: the side to move's legal moves in ICCS, sorted as strings. `fen_mode` is `"permissive"` for positions only permissive parsing accepts (default `"strict"`).                                    |
| `fen.json`        | `{ id, mode, input, expect, note }`, plus for `expect: "accept"`: `canonical` (the FEN the parser must write back) and `normalizations` (the exact sequence of normalization kinds, contract §3.3). Only accept/reject is checked for rejected cases. |
| `transforms.json` | `positions: { id, fen, mirror, color_swap }` (canonical FENs) and `moves: { move, mirror, color_swap }` (ICCS).                                                                                                                                       |

Game-state fixtures (repetition, perpetual check, no-capture, ply cap, game
records) arrive with Milestone 1, PR 2b.

## Sources

- Initial-position perft, depths 1–4: the published counts in spec §4.4
  (44 / 1,920 / 79,666 / 3,290,240), confirmed at depth 4 by Fairy-Stockfish.
- Two further perft positions, depth 4: Fairy-Stockfish
  [`tests/perft.sh`](https://github.com/fairy-stockfish/Fairy-Stockfish/blob/master/tests/perft.sh)
  (GPL-3.0 project; only the positions and counts, which are facts, are used
  here, not its code). Their FENs are already canonical.
- Everything else: handcrafted.
