# Rules contract

**Contract version: 0** (Milestone 1, PR 1)

This is the agreement that every implementation of the rules must follow: the
TypeScript engine in `engine/` and, from Milestone 3, the Python training
code. Where this document and an implementation disagree, the implementation
has a bug.

**Versioning.** Version 0 is frozen when Milestone 1, PR 1 merges. After that,
any change to this document that changes observable behavior bumps the version,
and lands in the same PR as the code that implements it. The version is recorded
in every game record (§6) and checkpoint manifest. The neural-network encoding
(input planes, policy indices and how the transforms act on them) is expected to
arrive as version 1 in Milestone 3, before any training data is generated.

**Scope of v0.** Coordinates, notation, board geometry, transforms, FEN, the
status model, ruleset `house-v1` and the game-record format. The engine's API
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
- **Policy indices:** defined with the neural-network encoding (version 1).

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

| Input                                                            | Strict | Permissive                                                     |
| ---------------------------------------------------------------- | ------ | -------------------------------------------------------------- |
| Canonical FEN, realistic position                                | accept | accept                                                         |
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

Permissive parsing returns, with the position, a list of normalizations in the
order they were applied. Each entry has a `kind` from the table above
(`whitespace`, `filled_side`, `filled_counters`, `alias_piece`, `alias_side`,
`merged_digits`) and a human-readable `detail`. Strict parsing, and permissive
parsing of canonical input, return an empty list. A caller that knows the real
side to move for a board-only FEN should supply it rather than accept the
filled-in `w`.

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
| `ply_cap`         | `draw`                   | (§5.3)                                                          |
| `agreement`       | `draw`                   |                                                                 |

`ongoing` always has `reason: null`; a finished game never does. Any other
pairing is invalid.

Whether the side to move is in check is a separate boolean, `in_check`, not a
status.

A side with no legal moves loses: the reason is `checkmate` if it is in
check, otherwise `stalemate`.

Draws for insufficient attacking material are not part of contract v0. They
are deferred to Milestone 3.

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

### 5.3 Ply cap (training and evaluation games only)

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
  "contract_version": 0,
  "ruleset": "house-v1",
  "initial_fen": "rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1",
  "moves_iccs": ["h2e2", "h9g7"],
  "ply_cap": null,
  "result": "ongoing",
  "reason": null,
  "provenance": { "source": "web-app" }
}
```

- `contract_version`: the version of this contract the record follows (`0`).
- `ruleset`: ruleset ID (`house-v1`).
- `initial_fen`: canonical FEN of the starting position.
- `moves_iccs`: the moves played, in order, in ICCS notation.
- `ply_cap`: the ply cap in force (§5.3), or `null` for none.
- `result` and `reason`: one of the valid pairings in §4.
- `provenance`: free-form object saying where the game came from (for
  example the app version, the bot checkpoint IDs, or a dataset source). Its
  fields are defined by whichever milestone first produces such records.

This JSON form is for interchange and web storage. Bulk training data may use a
more compact form, provided it converts losslessly to and from this one.

## 7. Change log

- **v0** (Milestone 1, PR 1): coordinates, ICCS, board geometry, transforms
  (including counters and history), FEN grammar with the strict/permissive
  accept/reject table and normalization report, status model with fixed
  result/reason pairings, `house-v1` (repetition, perpetual check,
  no-capture counter, ply cap and precedence), game-record format with
  `contract_version` and `ply_cap`.
