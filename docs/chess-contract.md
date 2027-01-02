# Chess rules contract

**Chess contract version: 1** (chess PRs 1 and 2)

This is the agreement that every implementation of the chess rules must follow: today the TypeScript package in `chess/`. Where this
document and an implementation disagree, the implementation has a bug. It is separate from `docs/contract.md`, which is Xiangqi's,
and the two versions count on their own.

**Versioning.** Any change here that changes what can be observed bumps the version, in the same PR as the code. There was one
exception, on purpose: PR 2 added sections 5 to 7 to version 1, as no chess record had been written yet and nothing before them
changed. From then on, version 1 is frozen as it is.

**Scope.** Sides and pieces, squares, moves, the order of legal moves, FEN, which positions may stand, how a game ends (ruleset
`chess-v1`), the game-record format and the names of moves. The package's API is an implementation matter, as in Xiangqi, but it
must behave exactly as written here.

## 1. Sides and pieces

White and Black; White moves first. Six kinds: king, queen, rook, bishop, knight, pawn. In FEN, White's are `KQRBNP` and Black's
`kqrbnp`. The rules are those of FIDE, with the limits of §4.

## 2. Squares and moves

### 2.1 Squares

Files `a` to `h` from White's left, ranks `1` to `8` from White's side. A square is named file then rank, lowercase: `e4`. As a
number, `square = rank × 8 + file`, counted from 0, so `a1` = 0, `h1` = 7, `a8` = 56 and `h8` = 63.

### 2.2 Moves (UCI)

A move is the from square and the to square, with a fifth letter for a promotion: `q`, `r`, `b` or `n`, lowercase. `e2e4`, `e7e8q`.

- Castling is the king's move of two squares: `e1g1`, `e1c1`, `e8g8`, `e8c8`. The rook moves with it.
- En passant is the pawn's move to the empty square: `e5d6`. The pawn taken stands beside it, on `d5`.
- A pawn reaching the last rank always names its piece. `e7e8` is not a legal move, and `e2e4q` is not one either.

Text that is not of this form is refused. Whether a move of this form is legal is a question of the position.

## 3. The order of legal moves

Legal moves are listed by the from square, then the to square, each by its name as text (file, then rank: `a1`, `a2` … `a8`, `b1`
…), then by promotion: queen, rook, bishop, knight. So the first moves of the game are `a2a3`, `a2a4`, `b1a3`, `b1c3`.

The bots choose by this order, and links number the moves by it, so it never changes. It is the order of the UCI texts, except for
promotions, which are not in alphabetical order.

## 4. FEN

### 4.1 The form

There is one form, and nothing is filled in. Six fields, separated by single spaces, with no space before or after:

1. **The board,** from rank 8 to rank 1, each rank from `a` to `h`: piece letters, and digits `1` to `8` for empty squares. Two digits
   may not stand next to each other, and each rank has exactly 8 files.
2. **The side to move:** `w` or `b`.
3. **Castling rights:** some of `KQkq`, in that order, or `-`. `K` is White's short castling, `Q` White's long, `k` and `q` Black's.
4. **En passant:** the square a pawn has just passed over, or `-`. It is written only if a capture there is legal (§4.2). With two
   pawns that could take, one is enough.
5. **The halfmove counter:** plies since the last capture or pawn move, 0 to 100, with no leading zeros.
6. **The move number:** 1 to 999,999, with no leading zeros. It goes up after each Black move.

The initial position is `rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1`.

A position written out is always in this form, so reading a FEN and writing it again gives the same text.

### 4.2 Positions that may stand

A FEN is refused, even in the right form, if:

- a side has not exactly one king, or the side that is not to move is in check;
- a pawn is on rank 1 or 8, a side has more than 8 pawns, or more extra queens, rooks, bishops and knights (beyond 1, 2, 2 and 2)
  than it has pawns missing;
- it has a castling right without that side's king on `e1` or `e8` and that rook on its corner;
- it has an en passant square that is not on rank 6 (White to move) or rank 3 (Black to move), or that is not empty, or with the
  square the pawn came from not empty, or without the pawn of the side that just moved on the square beyond, or with a counter other
  than 0, or where no capture en passant is legal, for example because it would leave the king in check.

**This list is complete.** Every other FEN in the form of §4.1 is accepted, also when no game could reach it, as in Xiangqi
(`docs/contract.md` §3.2). For example: a king in check three times, or twice by two knights; two bishops on squares of one color with
all 8 pawns; a counter higher than the plies played so far. Whether a game can reach a position is a question with no simple rules,
and the rules of play are defined for all of these. `chess/test/cases/fen.json` has such positions among those accepted.

### 4.3 Moves and limits

- Castling needs the right, the squares between king and rook empty, and a king that is not in check, does not pass an attacked
  square and does not end on one. The square `b1` or `b8` must be empty for long castling, but may be attacked.
- A right is lost when the king moves, or when the rook moves or is taken on its corner.
- At a counter of 100 the game is over, by the first rule of §5.2 that holds: usually a draw by fifty moves, but mate if the side
  to move is mated. No move may be played there, but the legal moves are still those of the board, so that mate and stalemate can be
  seen. No move may be played that would need move number 1,000,000.
- The moves of the side that is not to move, where they are shown, are those it would have if it were its turn, without en passant
  and castling, which depend on whose turn it is. They never take the king.

### 4.4 The same position

For repetition, two positions are the same when the first four fields of their FEN are: the board, the side to move, the castling
rights, and the en passant square where a capture is legal. The counters do not count.

## 5. How a game ends: ruleset `chess-v1`

### 5.1 Results and reasons

A game's `result` is one of `ongoing`, `white_win`, `black_win` or `draw`. A finished game also has a `reason`, and the pairings are
fixed:

| Reason                  | Allowed result             | When                                                        |
| ----------------------- | -------------------------- | ----------------------------------------------------------- |
| `checkmate`             | `white_win` or `black_win` | the side to move is in check and has no legal move; it lost |
| `resignation`           | `white_win` or `black_win` | the side that did not resign wins                           |
| `stalemate`             | `draw`                     | the side to move is not in check and has no legal move      |
| `insufficient_material` | `draw`                     | too few pieces (§5.2)                                       |
| `repetition`            | `draw`                     | the third occurrence of a position (§4.4)                   |
| `fifty_moves`           | `draw`                     | the halfmove counter reaches 100                            |
| `ply_cap`               | `draw`                     | the ply cap is reached (§5.3)                               |
| `agreement`             | `draw`                     | both sides agree                                            |

`ongoing` always has `reason: null`; a finished game never does. Any other pairing is invalid, such as a win by `stalemate`, which
Xiangqi has. Whether the side to move is in check is a separate boolean, not a status.

### 5.2 The rules, in order

After every move, and for the starting position of a game, the first of these that holds ends the game:

1. **Checkmate** or **stalemate:** the side to move has no legal move.
2. **Too few pieces:** no pawns, rooks or queens, and at most one knight or bishop on the board; or only bishops besides the kings,
   all on squares of one color. Two knights play on. A blocked wall of pawns is not noticed, a deliberate difference to the FIDE
   rules.
3. **Repetition:** the position (§4.4) occurs for the third time. The starting position of a game is its first occurrence, also
   when it was loaded from a FEN. Perpetual check is an ordinary repetition.
4. **Fifty moves:** the halfmove counter is 100. So a move that reaches 100 and gives mate is mate.
5. **The ply cap** (§5.3).

Draws are automatic; nobody needs to claim them. Too few pieces and repetition never apply together, as a game with too few pieces
ends when they first occur.

### 5.3 The ply cap (training and evaluation games only)

A game may have a ply cap: a number of plies, moves of both sides together, counted from the starting position of this game and
not from the FEN's move number. When the count reaches the cap, the game is a draw by `ply_cap`, unless a rule of §5.2 that comes
first ends it. Games in the app have none.

## 6. Game records

A finished or unfinished game is stored as JSON, with exactly these nine fields:

```json
{
  "game": "chess",
  "contract_version": 1,
  "ruleset": "chess-v1",
  "initial_fen": "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
  "moves_uci": ["e2e4", "e7e5"],
  "ply_cap": null,
  "result": "ongoing",
  "reason": null,
  "provenance": { "source": "web-app" }
}
```

- `game`: always `"chess"`, so that no record is read as a game of Xiangqi, or the other way.
- `contract_version`: this contract's version, `1`.
- `ruleset`: `"chess-v1"`.
- `initial_fen`: the starting position, in the form of §4.1, also for the usual start.
- `moves_uci`: the moves, in the form of §2.2. Every move must be legal where it is played, and no move may follow the end of the
  game. A promotion always names its piece: `e7e8` is refused, and no queen is filled in. `e2e4q` and castling as `e1h1` are
  refused too.
- `ply_cap`: `null`, or an integer of at least 1 and at most 2^53 − 1 (§5.3). A JSON number with an integral value is an integer
  however it is written: `300`, `300.0` and `3e2` are the same. `true`, `false`, strings and other numbers are invalid.
- `result` and `reason`: a pairing of §5.1. For the reasons the rules decide, playing the moves again must give exactly this result
  and reason. `resignation` and `agreement` may only appear where that gives `ongoing`, and `ongoing` must match a game that is
  still going.
- `provenance`: an object saying where the game came from. Required, but may be `{}`, and free-form.

A record with a missing field or any other field is invalid; adding a field means a new contract version.

## 7. Names of moves

Names such as `Nf3` are only shown, never stored or read: records keep UCI moves (§6). A name needs the position before the move.

- A piece's letter, `K`, `Q`, `R`, `B` or `N`, then `x` if it takes, then the target square: `Nf3`, `Bxe5`. Pawns have no letter:
  `e4`, and when they take, always their file: `exd5`. En passant is written the same way.
- If another piece of the same kind and color could also legally go to the same square, the file it comes from is added; if that
  is not enough, the rank; if neither is, both: `Nbd2`, `R1a3`, `Qh4e1`. A pinned piece, which may not go there, does not count.
- A promotion adds `=` and the new piece: `e8=Q`, `exd8=N`. Castling is `O-O` or `O-O-O`.
- At the end, `#` for mate, else `+` for check, by the board alone. A draw adds nothing and takes nothing away: a move that gives
  stalemate has no sign, and a move that gives check and also draws, by repetition say, keeps its `+`.

## 8. Change log

- **Version 1** (chess PRs 1 and 2): squares, moves, the order of legal moves, FEN and which positions may stand (PR 1); how a game
  ends, records and the names of moves (PR 2), added before any record was written, with nothing of PR 1 changed.
