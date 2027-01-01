# Rules contract

**Contract version: 1** (Milestone 3, PR 2)

This is the agreement that every implementation of the rules must follow: the
TypeScript engine in `engine/` and the Python training code in `training/`. Where this document and an implementation disagree, the implementation
has a bug.

**Versioning.** Version 0 is frozen when Milestone 1, PR 1 merges. After that,
any change to this document that changes observable behavior bumps the version,
and lands in the same PR as the code that implements it. The version is recorded
in every game record (§6) and checkpoint manifest. Version 1 added the
neural-network encoding (§7). Nothing about the rules or game records changed
with it.

**Scope.** Coordinates, notation, board geometry, transforms, FEN, the status
model, ruleset `house-v1`, the game-record format and the neural-network encoding. The engine's API
(the `Position` / `GameState` split, `applyMove` and undo, see spec §4.3) is an
implementation matter that arrives with Milestone 1, PR 2. It is not part of
this contract, but it must produce exactly the behavior defined here.

## 1. Sides and pieces

Two sides: **Red** moves first and starts at the bottom of the board; **Black**
starts at the top.

| Piece            | Red | Black |
| ---------------- | --- | ----- |
| General (帅/将)  | `K` | `k`   |
| Advisor (仕/士)  | `A` | `a`   |
| Elephant (相/象) | `B` | `b`   |
| Horse (马)       | `N` | `n`   |
| Chariot (车)     | `R` | `r`   |
| Cannon (炮)      | `C` | `c`   |
| Soldier (兵/卒)  | `P` | `p`   |

Uppercase is Red, lowercase is Black.

## 2. Coordinates and notation

### 2.1 Squares

- Files `a`–`i` are file numbers 0–8, from Red's left to Red's right.
- Ranks `0`–`9` run from Red's back rank (0) to Black's back rank (9).
- Square index: `sq = rank * 9 + file`. So `a0 = 0`, `i0 = 8`, `e0 = 4` (Red
  general's start), `e9 = 85` (Black general's start), `a9 = 81`, `i9 = 89`.
- A square's name is its file letter followed by its rank digit, lowercase
  (`a0` … `i9`).
- Flipping the board for display never changes coordinates.

### 2.2 Moves (ICCS)

A move is written as the from-square name followed by the to-square name,
lowercase, four characters, with no separator: for example `h2e2` (Red's right
cannon to the centre file). From and to must differ. Chinese move notation is
a later UI feature and is not part of the contract.

### 2.3 Board geometry

The river lies between ranks 4 and 5. Red's side is ranks 0–4; Black's side is
ranks 5–9.

| Set                   | Red                               | Black                             |
| --------------------- | --------------------------------- | --------------------------------- |
| Palace (9 squares)    | files `d`–`f`, ranks 0–2          | files `d`–`f`, ranks 7–9          |
| Advisor points (5)    | `d0 f0 e1 d2 f2`                  | `d9 f9 e8 d7 f7`                  |
| Elephant points (7)   | `c0 g0 a2 e2 i2 c4 g4`            | `c9 g9 a7 e7 i7 c5 g5`            |
| Soldier, before river | ranks 3–4, files `a c e g i` only | ranks 5–6, files `a c e g i` only |
| Soldier, across river | ranks 5–9, any file               | ranks 0–4, any file               |
| Soldier, never        | ranks 0–2; ranks 3–4 on `b d f h` | ranks 7–9; ranks 5–6 on `b d f h` |

Generals must stay in their palace, advisors on their advisor points, and
elephants on their elephant points. Movement rules are in spec §4.2 and are
implemented in Milestone 1, PR 2.

### 2.4 Transforms

- **Mirror:** `file → 8 − file`, rank unchanged. Pieces and side to move are
  unchanged.
- **Color swap:** `rank → 9 − rank`, file unchanged; every piece changes
  color (case) and the side to move flips.

Both are involutions (applying one twice gives back the original), and both
map each set in §2.3 onto the matching set (color swap exchanges Red's and
Black's). The initial position is unchanged by mirroring, and becomes the same
board with Black to move under a color swap.

How the transforms act on everything else:

- **ICCS moves:** apply the square map to both squares.
- **Halfmove counter:** unchanged by both transforms.
- **Fullmove number:** unchanged by both transforms. It is bookkeeping, not
  part of position identity (§5.1). After a color swap it no longer matches
  "increments after Black's move" for the original game; this is accepted.
- **Game history and occurrence counts:** apply the transform to the initial
  position and to every move; occurrence counts are carried over unchanged
  to the transformed positions. A transformed game must reach the same result
  and reason, with Red and Black exchanged by a color swap.
- **Network input and policy indices:** see §7.5.

## 3. FEN

### 3.1 Canonical form

A canonical FEN has exactly six fields separated by single ASCII spaces, with
no leading or trailing whitespace:

```text
<board> <side> - - <halfmove> <fullmove>
```

- **Board:** ten ranks from 9 down to 0, separated by `/`. Within a rank,
  files `a` to `i`: a piece letter from §1, or a digit `1`–`9` for that many
  empty squares. Each rank sums to 9. Two digits are never adjacent (`8`, not
  `44`) and `0` never appears.
- **Side:** `w` for Red, `b` for Black.
- **Fields 3 and 4:** always `-` (Xiangqi has no castling or en passant).
- **Halfmove:** plies since the last capture, 0–120 (§5.2).
- **Fullmove:** starts at 1 and increases by one after each Black move.
- **Numbers:** ASCII decimal digits only. No sign, no decimal point, and no
  leading zeros (`0` is fine, `01` is not). Fullmove has at most 6 digits.

Initial position:

```text
rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1
```

Serialization always produces the canonical form, in both modes.

### 3.2 Accept/reject table

The parser has two modes. **Strict** accepts only canonical FEN describing a
realistic position. **Permissive** is for importing positions from other
sources, and accepts more.

This table is exhaustive. "Realistic" means exactly the position checks in the
table, and nothing more: neither mode checks whether a position could be
reached from the initial position (for example, material combinations that no
real game produces). An implementation must not add further checks.

**Whitespace.** Only ASCII space (U+0020) and tab (U+0009) separate fields.
Permissive mode also strips leading and trailing space, tab, CR and LF (so a
line read from a file, with its line ending, is accepted). Any other whitespace
(a CR or LF between fields, a non-breaking space, other Unicode spaces) is
rejected in both modes.

| Input                                                            | Strict | Permissive                                                     |
| ---------------------------------------------------------------- | ------ | -------------------------------------------------------------- |
| Canonical FEN, realistic position                                | accept | accept                                                         |
| Empty input, or only whitespace (0 fields)                       | reject | reject                                                         |
| Leading/trailing whitespace, or runs of spaces/tabs              | reject | accept, normalized (`whitespace`)                              |
| 1 field (board only)                                             | reject | accept; fills `w`, `0`, `1` (`filled_side`, `filled_counters`) |
| 2 fields (board, side)                                           | reject | accept; fills `0`, `1` (`filled_counters`)                     |
| 3, 4, 5 or 7+ fields                                             | reject | reject                                                         |
| Piece alias `E`/`e` (elephant), `H`/`h` (horse)                  | reject | accept as `B`/`b`, `N`/`n` (`alias_piece`)                     |
| Side `r` (Red)                                                   | reject | accept as `w` (`alias_side`)                                   |
| Any other piece letter or side value                             | reject | reject                                                         |
| Adjacent digits (`44`), if the rank still sums to 9              | reject | accept, merged (`merged_digits`)                               |
| Digit `0`, wrong number of ranks, rank not summing to 9          | reject | reject                                                         |
| Fields 3 or 4 other than `-`                                     | reject | reject                                                         |
| Counter with sign, decimal point, leading zero or non-digit      | reject | reject                                                         |
| Halfmove above 120, fullmove below 1 or over 6 digits            | reject | reject                                                         |
| Not exactly one general per side                                 | reject | reject                                                         |
| General outside its palace                                       | reject | reject                                                         |
| Advisor off its advisor points, elephant off its elephant points | reject | reject                                                         |
| Side **not** to move is in check (includes facing generals)      | reject | reject                                                         |
| Soldier on a "never" square (§2.3)                               | reject | accept                                                         |
| More pieces of a type than a side starts with                    | reject | accept                                                         |

Starting counts per side: 1 general, 2 advisors, 2 elephants, 2 horses, 2
chariots, 2 cannons, 5 soldiers.

Permissive mode never accepts a position the engine cannot play. Generals,
advisors and elephants are always inside their zones, so their movement is
always defined, and the side not to move is never in check, so a general can
never be captured. Soldiers on unusual squares and extra pieces still move by
the normal rules.

### 3.3 Normalization report

Permissive parsing returns, with the position, a list of normalizations. Each
entry has a `kind` and a human-readable `detail`. Strict parsing, and permissive
parsing of canonical input, return an empty list.

The **sequence of kinds** is part of the contract, and fixtures compare it
exactly. `detail` is for people and is never compared. Entries appear in this
order, with this granularity:

1. `whitespace`: at most one entry, if any whitespace was stripped or
   collapsed anywhere in the input.
2. Board field, scanned from rank 9 to rank 0 and from file `a` to file `i`:
   - `alias_piece`: one entry per aliased piece letter, in scan order;
   - `merged_digits`: one entry per run of two or more adjacent digits, in
     scan order (interleaved with `alias_piece` entries by position).
3. Side field: `alias_side` if the side was `r`, or `filled_side` if the side
   field was missing (at most one of the two).
4. Counters: `filled_counters`, one entry if the counters were missing.

A caller that knows the real side to move for a board-only FEN should supply it
rather than accept the filled-in `w`.

Decided by Kevin on 2026-12-31; the permissive rules may be revisited if dataset
import needs it (with a version bump).

## 4. Game status

A game's `result` is one of `ongoing`, `red_win`, `black_win` or `draw`. A
finished game also has a `reason`, and the pairings are fixed:

| Reason            | Allowed result           | Winner                                                          |
| ----------------- | ------------------------ | --------------------------------------------------------------- |
| `checkmate`       | `red_win` or `black_win` | the side that delivered it                                      |
| `stalemate`       | `red_win` or `black_win` | the side that delivered it (no legal move **loses** in Xiangqi) |
| `perpetual_check` | `red_win` or `black_win` | the side that did **not** give perpetual check (§5.1)           |
| `resignation`     | `red_win` or `black_win` | the side that did not resign                                    |
| `repetition`      | `draw`                   | (§5.1)                                                          |
| `no_capture`      | `draw`                   | (§5.2)                                                          |
| `ply_cap`         | `draw`                   | (§5.4)                                                          |
| `agreement`       | `draw`                   |                                                                 |

`ongoing` always has `reason: null`; a finished game never does. Any other
pairing is invalid.

Whether the side to move is in check is a separate boolean, `in_check`, not a
status.

A side with no legal moves loses: the reason is `checkmate` if it is in
check, otherwise `stalemate`.

There is no draw for too few pieces left to win: such games end by repetition, by
the no-capture rule or by the ply cap (Kevin, 2027-01-01).

## 5. Ruleset `house-v1`

Decided by Kevin on 2026-12-31. The ruleset ID is recorded in every game
record, evaluation result and checkpoint manifest.

### 5.1 Repetition and perpetual check

- **Position identity** is the board plus the side to move. Counters are not
  part of it.
- The initial position of a game counts as its first occurrence.
- When a position occurs for the **third** time, look at the moves played
  after its second occurrence, up to and including the move that produced the
  third occurrence:
  - if exactly one side gave check with every one of its moves in that
    stretch, that side loses (`perpetual_check`);
  - otherwise the game is drawn (`repetition`).
- Perpetual chase is **not** judged in `house-v1`. This is a known, deliberate
  deviation from the Asian rules.

A repeated position can never be checkmate or stalemate (the game would have
ended at its first occurrence), so those results never coincide with a
repetition result.

### 5.2 No-capture rule

- The halfmove counter counts plies since the last capture. It resets to 0
  on a capture and **only** on a capture; soldier moves do not reset it (unlike
  pawn moves in Western chess).
- When the counter reaches 120 (60 moves by each side without a capture), the
  game is drawn (`no_capture`), unless the move that reached 120 delivers
  checkmate or stalemate, in which case that result stands.
- If the same move also produces a third occurrence of a position, the
  repetition result (§5.1) applies instead, so that a side cannot escape a
  `perpetual_check` loss through the no-capture draw.
- A FEN with a halfmove counter of exactly 120 is accepted and describes a
  finished game; above 120 is rejected (§3.2).

Decided by Kevin on 2026-12-31.

### 5.3 Status of a position loaded from FEN

A game started from a FEN has no earlier history: its initial position is
occurrence 1 (§5.1), and no repetition result is possible on load. Its initial
status is decided in this order:

1. The side to move has no legal moves: the side to move has lost, reason
   `checkmate` if in check, otherwise `stalemate`. This applies even if the
   halfmove counter is 120.
2. Otherwise, the halfmove counter is 120: `draw`, reason `no_capture`.
3. Otherwise: `ongoing`.

The ply cap never applies on load, because its count starts at 0 and a cap is
at least 1 (§6).

### 5.4 Ply cap (training and evaluation games only)

- Training and evaluation games may set a ply cap (default 300). Games in the
  web app have none.
- The count is the number of plies played **in this game record**, that is,
  the length of `moves_iccs`, starting from `initial_fen` (which may be a
  mid-game position). The FEN's fullmove number is not used.
- When the count reaches the cap, the game is drawn (`ply_cap`).
- Precedence on a single move, highest first: checkmate or stalemate,
  repetition or perpetual check, `no_capture`, `ply_cap`. So the rules of the
  game always outrank the training cap.
- The cap in force is recorded in the game record (`ply_cap`, §6), so that a
  `ply_cap` result can be reproduced from the record alone.

Training adjudication must otherwise match web-app adjudication exactly.

## 6. Game record format

A finished or unfinished game is stored as JSON:

```json
{
  "contract_version": 1,
  "ruleset": "house-v1",
  "initial_fen": "rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1",
  "moves_iccs": ["h2e2", "h9g7"],
  "ply_cap": null,
  "result": "ongoing",
  "reason": null,
  "provenance": { "source": "web-app" }
}
```

- `contract_version`: the version of this contract the record follows. Writers use
  `1`. Readers also accept `0`, whose records are the same in everything else.
- `ruleset`: ruleset ID (`house-v1`).
- `initial_fen`: the starting position, written in canonical FEN (§3.1). It
  must be a position that permissive parsing accepts with an empty
  normalization report. So a record may start from a position that strict
  parsing would reject (an imported one with an extra piece, say), and loaders
  must accept it. Records the web app writes always start from positions that
  strict parsing accepts.
- `moves_iccs`: the moves played, in order, in ICCS notation (§2.2). Every move
  must be legal in the position it is played from, and there are no moves after
  the game has ended.
- `ply_cap`: the ply cap in force (§5.4): `null` for none, or an integer of at
  least 1. Zero, negative numbers, non-integers and strings are invalid.
- `result` and `reason`: one of the valid pairings in §4. For the reasons that
  the rules decide (`checkmate`, `stalemate`, `perpetual_check`, `repetition`,
  `no_capture`, `ply_cap`), replaying the moves must give exactly this result
  and reason after the last move. `resignation` and `agreement` may only appear
  where replaying gives `ongoing`. `ongoing` must match a replay that is still
  `ongoing`.
- `provenance`: an object saying where the game came from (for example the app
  version, the bot checkpoint IDs, or a dataset source). Required, but may be
  `{}`. Its contents are free-form; their fields are defined by whichever
  milestone first produces such records.

**Integers.** For `contract_version` and `ply_cap`, a JSON number with an integral
value is an integer however it is written: `300`, `300.0` and `3e2` are the same,
because some JSON readers cannot tell them apart. `true` and `false` are never
integers. The largest valid `ply_cap` is 9007199254740991 (2^53 − 1), the largest
integer that every common JSON reader holds exactly. Writers use plain digits.

All eight fields are required. A record with any other top-level field is
invalid; adding a field means a new contract version.

This JSON form is for interchange and web storage. Bulk training data may use a
more compact form, provided it converts losslessly to and from this one.

## 7. Neural-network encoding `planes-v1`

What a network gets to see of a game, and what its answers mean. The ID `planes-v1`
is recorded with every network and all training data. **Any change to §7.1 to §7.5
needs a new ID and a new contract version**, since it makes existing networks and data
useless. How a network gets from the input to its answers is not part of this.

Only games that are `ongoing` are encoded. Once a game is over, the rules give its
value, and a search must use that and not ask the network.

### 7.1 The side to move

Everything is seen by the side to move. With Red to move, the board is as it is. With
Black to move, it is color-swapped first (§2.4): ranks are turned around, files stay,
and every piece changes its color. So "own" pieces always start on ranks 0 to 4 and
move up, and the network never learns which color it plays.

A square in this section is `rank × 9 + file` **after** that step.

### 7.2 Input

18 planes of 10 ranks by 9 files, as 32-bit floating-point numbers. The order is
plane, rank, file, so square `s` of plane `p` is number `p × 90 + s` of 1,620. Rank 0
comes first.

| Plane | Value                                                                                                                                   |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 0–6   | 1 where the side to move has a general, advisor, elephant, horse, chariot, cannon, soldier (one plane each, in this order), otherwise 0 |
| 7–13  | the same for the other side                                                                                                             |
| 14    | 1 everywhere if this position has occurred before in the game (§5.1), otherwise 0                                                       |
| 15    | 1 everywhere if it has, and the side to move gave check with every one of its moves since the last time, otherwise 0                    |
| 16    | the same for the other side                                                                                                             |
| 17    | the halfmove counter divided by 120, everywhere                                                                                         |

- **One plane is enough for repetition:** the third occurrence ends the game, so a
  position that is encoded has occurred once or twice. Occurrences count as in §5.1,
  from the position the game was loaded from.
- **In a repeated position, planes 15 and 16 say how the game would end** if the same
  moves were repeated once more: if
  exactly one of them is 1, that side loses, and otherwise it is a draw.
- **The counter** is at most 119, since 120 ends the game. The quotient is worked out in
  double precision and then rounded to 32 bits.

Not part of the input: the color to move, the fullmove number, the ply cap, and which
other positions have occurred before.

### 7.3 Policy

8,100 numbers, one for every pair of squares: the move from `f` to `t`, both as the
side to move sees them (§7.1), is number `t × 90 + f`. As the output of a convolution,
that is 90 channels, one for each square to move to, over the 10 by 9 squares to move
from.

The numbers are logits. Most pairs are never a legal move, so the numbers of all moves
that are not legal are left out, and a softmax over the others gives the probabilities.
Resigning and offering a draw are not moves and have no number.

To turn an index back into an ICCS move: `t` is the index divided by 90, rounded down,
and `f` is the remainder. With Black to move, rank `r` of both squares is then `9 − r`.

### 7.4 Value

Three logits. A softmax gives the probabilities, which add up to 1, that the side to
move **wins** (0), **draws** (1) and **loses** (2). Where a search needs one number, it
is P(win) − P(loss): from +1 if the side to move wins to −1 if it loses.

The probabilities are for how the game ends **by the rules of §5**, without a ply cap
and without anyone resigning or agreeing on a draw, if both sides go on as in the games
that the network learns from.

So the result of a game is only what a position is worth if the rules ended the game:
`checkmate`, `stalemate`, `perpetual_check`, `repetition` or `no_capture`. A game that
ended by `resignation`, `agreement` or `ply_cap` gives no value to learn from by
itself. Its moves can still be used. Training data that gets a value for such a game in
another way, from a stronger player for example, has to say so in its description.

### 7.5 Transforms

- **Color swap:** input, policy index and value stay the same. The result changes
  color, and so does the side to move.
- **Mirror:** in each plane, file `f` becomes `8 − f`. In the policy, both squares of a
  move are mirrored. The value stays the same.

## 8. Change log

- **v1** (Milestone 3, PR 2): the neural-network encoding `planes-v1` (§7). Game
  records are written with `contract_version` 1, and those with 0 are still read.
- **v0** (Milestone 1, PR 1): coordinates, ICCS, board geometry, transforms
  (including counters and history), FEN grammar with the strict/permissive
  accept/reject table and normalization report, status model with fixed
  result/reason pairings, `house-v1` (repetition, perpetual check,
  no-capture counter, loaded-position status, ply cap and precedence),
  game-record format with `contract_version`, `ply_cap` and validation rules.
  - Clarified in Milestone 1, PR 2b, without a version bump: what counts as an
    integer in a game record, and the largest `ply_cap` (§6). Contract v0 said only
    "integer", and no v0 records or second implementation existed yet.
