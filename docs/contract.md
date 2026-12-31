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
- **Halfmove:** plies since the last capture, 0–120 (see §4.2).
- **Fullmove:** starts at 1 and increases by one after each Black move.

Initial position:

```text
rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1
```

Serialization always produces this canonical form.

### 2.5 FEN parsing modes

The parser has two modes. Both always serialize back to canonical FEN.

**Strict** rejects any structurally impossible position:

- not exactly one general per side, or a general outside its palace;
- the side **not** to move is in check (this includes the two generals facing
  each other on an open file);
- an advisor or elephant on a point it can never reach;
- a soldier on an impossible square (behind its starting rank, or on files
  `b`, `d`, `f` or `h` before crossing the river);
- more pieces of a type than a side starts with (1 general, 2 advisors, 2
  elephants, 2 horses, 2 chariots, 2 cannons, 5 soldiers);
- a rank that does not sum to 9, an unknown piece letter, or a malformed field;
- a halfmove counter above 120 (see §4.2), or a fullmove number below 1.

**Permissive** is for importing positions from other sources. It:

- accepts these aliases: `E`/`e` for elephants (`B`/`b`), `H`/`h` for horses
  (`N`/`n`), and `r` for Red to move (`w`);
- accepts a board-only FEN (just the first field) and fills in Red to move,
  halfmove 0 and fullmove 1;
- skips the "unrealistic position" checks: piece counts, advisor and elephant
  points, and soldier squares;
- still rejects positions the engine cannot play: not exactly one general per
  side, a general outside its palace, or the side not to move in check
  (including facing generals). So a general can never be captured;
- still rejects malformed text and a halfmove counter above 120;
- reports every normalization it made (each alias replaced, each field filled
  in), so the caller can check or correct it. A caller that knows the real side
  to move for a board-only FEN should pass it explicitly.

Decided by Kevin on 2026-12-31; the permissive rules may be revisited if
dataset import needs it.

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

- The halfmove counter counts plies since the last capture. It resets to 0
  on a capture and **only** on a capture; soldier moves do not reset it (unlike
  pawn moves in Western chess).
- When the counter reaches 120 (60 moves by each side without a capture), the
  game is drawn (`no_capture`), unless the move that reached 120 delivers
  checkmate or stalemate, in which case that result stands.
- If the same move also produces a third occurrence of a position, the
  repetition result (§4.1) applies instead, so that a side cannot escape a
  `perpetual_check` loss through the no-capture draw.
- A FEN with a halfmove counter of exactly 120 is accepted and describes a
  finished game; above 120 is rejected (§2.5).

Decided by Kevin on 2026-12-31.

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

- **v0** (Milestone 1, PR 1): coordinates, ICCS, transforms, FEN layout and
  parsing modes, status model, `house-v1` (repetition, perpetual check,
  no-capture counter and precedence), game-record format.
