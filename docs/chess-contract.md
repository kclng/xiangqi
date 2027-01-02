# Chess rules contract

**Chess contract version: 1** (chess PR 1)

This is the agreement that every implementation of the chess rules must follow: today the TypeScript package in `chess/`. Where this
document and an implementation disagree, the implementation has a bug. It is separate from `docs/contract.md`, which is Xiangqi's,
and the two versions count on their own.

**Versioning.** Version 1 is frozen when chess PR 1 merges. After that, any change here that changes what can be observed bumps the
version, in the same PR as the code. PR 2 adds the game state and records as new sections, without changing what is here.

**Scope.** Sides and pieces, squares, moves, the order of legal moves, FEN, and which positions may stand. The package's API is an
implementation matter, as in Xiangqi, but it must behave exactly as written here.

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
- At a counter of 100 the game is drawn: no move may be played, but the legal moves are still those of the board, so that mate
  and stalemate can be seen. No move may be played that would need move number 1,000,000.
- The moves of the side that is not to move, where they are shown, are those it would have if it were its turn, without en passant
  and castling, which depend on whose turn it is. They never take the king.

### 4.4 The same position

For repetition, two positions are the same when the first four fields of their FEN are: the board, the side to move, the castling
rights, and the en passant square where a capture is legal. The counters do not count.

## 5. Change log

- **Version 1** (chess PR 1): squares, moves, the order of legal moves, FEN and which positions may stand.
