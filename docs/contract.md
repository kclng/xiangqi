# Rules contract

**Contract version: 0** (Milestone 1, PR 1)

This is the agreement that every implementation of the rules must follow: the
TypeScript engine in `engine/` and, from Milestone 3, the Python training
code. Where this document and an implementation disagree, the implementation
has a bug. A change to this contract lands in the same PR as the code that
implements it, and bumps the version when it changes any observable behavior.

Version 0 freezes coordinates, notation, the status model, the game-record
format and the repetition ruleset. The neural-network encoding is added in
Milestone 3, before any training data is generated.

Items marked **OPEN** are not yet decided. They must be settled, and this
document updated, before the code that depends on them is written.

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

### 2.3 Transforms

- **Mirror:** `file → 8 − file`, rank unchanged. Pieces and side to move are
  unchanged.
- **Color swap:** `rank → 9 − rank`, file unchanged; every piece changes
  color (case) and the side to move flips.

Both are involutions (applying one twice gives back the original). The
initial position is unchanged by mirroring, and becomes the same position with
Black to move under a color swap.

How the transforms act on ICCS moves follows from the square maps above. How
they act on FEN clocks, occurrence counts and policy indices is defined in
Milestone 1, PR 2 (FEN, game state) and Milestone 3 (policy indices).

### 2.4 FEN

The FEN has six space-separated fields:

```text
<board> <side> - - <halfmove> <fullmove>
```

- **Board:** ranks from 9 down to 0, separated by `/`. Within a rank, files
  `a` to `i`; a digit 1–9 stands for that many empty squares. Each rank must
  sum to 9.
- **Side:** `w` for Red, `b` for Black.
- **Fields 3 and 4:** always `-` (Xiangqi has no castling or en passant).
- **Halfmove:** the no-capture counter (see §4.2).
- **Fullmove:** starts at 1 and increases by one after each Black move.

Initial position:

```text
rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1
```

Serialization always produces this canonical form.

The parser has a `strict` mode and a `permissive` mode, specified in
Milestone 1, PR 2. In outline: strict rejects structurally impossible
positions; permissive also accepts documented aliases (`E`/`e` for
elephants, `H`/`h` for horses, `r` for Red to move) and board-only FENs, and
reports every normalization it made.

**OPEN (before PR 2):**

1. Does permissive mode skip the structural checks? If it does, what does the
   engine do with a position in which a general can be captured?
2. For a board-only FEN, what are the defaults for side to move and the two
   counters? (Proposal: Red to move, `0 1`.)

## 3. Game status

A game's status is one of `ongoing`, `red_win`, `black_win` or `draw`.
A finished game also has a `reason`:

| Reason            | Result                                                                                 |
| ----------------- | -------------------------------------------------------------------------------------- |
| `checkmate`       | win for the side that delivered it                                                     |
| `stalemate`       | win for the side that delivered it (in Xiangqi, the side with no legal move **loses**) |
| `perpetual_check` | win for the side that did **not** give perpetual check (§4.1)                          |
| `repetition`      | draw (§4.1)                                                                            |
| `no_capture`      | draw (§4.2)                                                                            |
| `ply_cap`         | draw (§4.3)                                                                            |
| `resignation`     | win for the side that did not resign                                                   |
| `agreement`       | draw                                                                                   |

Whether the side to move is in check is a separate boolean, `in_check`, not a
status.

A side with no legal moves loses: the reason is `checkmate` if it is in
check, otherwise `stalemate`.

Draws for insufficient attacking material are not part of contract v0. They
are deferred to Milestone 3.

## 4. Ruleset `house-v1`

Decided by Kevin on 2026-12-31. The ruleset ID is recorded in every game
record, evaluation result and checkpoint manifest.

### 4.1 Repetition and perpetual check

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

### 4.2 No-capture rule

After 120 consecutive halfmoves (plies) without a capture, the game is drawn
(`no_capture`), unless the move that reached 120 delivers checkmate or
stalemate, in which case that result stands.

**OPEN (before PR 2):**

1. Does the halfmove counter reset only on captures, or also on soldier moves
   (as pawn moves do in Western chess)? (Proposal: captures only, since the
   rule is "no capture".)
2. If a single move produces a third occurrence **and** reaches 120 halfmoves,
   which applies? This matters when the repetition is a perpetual check, which
   is a loss rather than a draw. (Proposal: the repetition result, so that
   perpetual check cannot be escaped through the draw.)
3. How does strict FEN parsing treat a halfmove counter of 120 or more:
   reject it, or accept it as an already-drawn position? (Proposal: reject
   values above 120; accept 120 as a finished game.)

### 4.3 Ply cap (training games only)

Training and evaluation games may also set a ply cap (default 300). Reaching
it is a draw (`ply_cap`), ranked below checkmate, stalemate and repetition.
Games in the web app have no ply cap. Training adjudication must otherwise
match web-app adjudication exactly.

## 5. Game record format

A finished or unfinished game is stored as JSON:

```json
{
  "ruleset": "house-v1",
  "initial_fen": "rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1",
  "moves_iccs": ["h2e2", "h9g7"],
  "result": "ongoing",
  "reason": null,
  "provenance": { "source": "web-app" }
}
```

- `ruleset`: ruleset ID (`house-v1`).
- `initial_fen`: canonical FEN of the starting position.
- `moves_iccs`: the moves played, in order, in ICCS notation.
- `result`: `ongoing`, `red_win`, `black_win` or `draw`.
- `reason`: one of the reasons in §3, or `null` while `ongoing`.
- `provenance`: free-form object saying where the game came from (for
  example the app version, the bot checkpoint IDs, or a dataset source). Its
  fields are defined by whichever milestone first produces such records.

## 6. Change log

- **v0** (Milestone 1, PR 1): coordinates, ICCS, transforms, FEN layout,
  status model, `house-v1`, game-record format.
