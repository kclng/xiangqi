/**
 * What learning mode can say about a position: why a move is good, and what stands in the
 * way of a cannon or a horse. It says only what it has checked on the board. No React and no
 * DOM here, and no words: those are in `text.ts`.
 */

import {
  type Color,
  FILES,
  type GameState,
  type Move,
  type Piece,
  type PieceType,
  Position,
  RANKS,
  type Square,
  WIN_SCORE,
  fileOf,
  isForced,
  isInCheck,
  legalMoves,
  makeSquare,
  opposite,
  playMove,
  rankOf,
} from '@xiangqi/engine';

export interface Placed {
  readonly piece: Piece;
  readonly square: Square;
}

/** Why the move is good: the first of these that is true. */
export type Reason =
  | { readonly kind: 'only' }
  /** It wins by force, perhaps starting with a check. */
  | { readonly kind: 'win'; readonly check: boolean }
  /** The other side wins by force, and this takes the longest. */
  | { readonly kind: 'lost' }
  /** It gets out of check. */
  | { readonly kind: 'escape'; readonly how: 'general' | 'capture' | 'other' }
  /** It stops a mate on the next move, by this piece. */
  | { readonly kind: 'threat'; readonly by: Placed }
  /** It takes a piece that cannot be taken back. */
  | { readonly kind: 'hanging'; readonly target: Placed }
  /** It takes a piece, and can be taken back. */
  | { readonly kind: 'trade' | 'even' | 'sacrifice'; readonly target: Placed }
  /** It saves this piece from being taken. */
  | { readonly kind: 'protect'; readonly piece: Placed; readonly by: Placed }
  | { readonly kind: 'check' }
  /** It attacks this piece, which is unprotected or worth more. */
  | { readonly kind: 'attack'; readonly target: Placed }
  /** It brings this piece out from where it started. */
  | { readonly kind: 'develop' }
  | { readonly kind: 'soldier'; readonly crosses: boolean }
  | { readonly kind: 'guard' }
  | { readonly kind: 'improve' };

/** A suggested move, with the piece that makes it. */
export interface Tip {
  readonly move: Move;
  readonly piece: Piece;
  readonly reason: Reason;
}

/** Common rough values, in soldiers. Only for the words: the search has its own. */
const VALUE: Readonly<Record<PieceType, number>> = {
  general: 100,
  chariot: 9,
  cannon: 4.5,
  horse: 4,
  elephant: 2,
  advisor: 2,
  soldier: 1,
};
/** Pieces this close in value make an even trade: a horse and a cannon do. */
const EVEN = 0.5;

const hasCrossed = (square: Square, color: Color): boolean =>
  color === 'red' ? rankOf(square) >= 5 : rankOf(square) <= 4;
const valueOf = ({ piece, square }: Placed): number =>
  VALUE[piece.type] + (piece.type === 'soldier' && hasCrossed(square, piece.color) ? 1 : 0);

const placed = (position: Position, square: Square): Placed => ({
  piece: position.pieceAt(square)!,
  square,
});

/** The same board with `color` to move. The other side must not be in check. */
const turnTo = (position: Position, color: Color): Position =>
  Position.fromPieces(position.pieces(), color);

const canRetake = (position: Position, move: Move): boolean =>
  legalMoves(playMove(position, move)).some(({ to }) => to === move.to);

interface Capture {
  readonly move: Move;
  readonly target: Placed;
  readonly by: Placed;
}

/** What the side to move could take for nothing, or for a piece worth less; the best first. */
function threats(position: Position): Capture[] {
  return legalMoves(position)
    .filter(({ to }) => position.pieceAt(to))
    .map((move) => ({
      move,
      target: placed(position, move.to),
      by: placed(position, move.from),
    }))
    .filter(
      ({ move, target, by }) => valueOf(target) > valueOf(by) + EVEN || !canRetake(position, move),
    )
    .sort((a, b) => valueOf(b.target) - valueOf(a.target));
}

/** A move that wins at once for the side to move, if there is one. */
const winningMove = (position: Position): Move | undefined =>
  legalMoves(position).find((move) => legalMoves(playMove(position, move)).length === 0);

/** Early on, with most of the 32 pieces left: a game can also start from any position. */
const isOpening = ({ position }: GameState): boolean =>
  position.fullmove <= 12 && position.pieces().length >= 26;

/** Whether a chariot, horse or cannon is where it stands at the start of a game. */
function isAtHome({ piece, square }: Placed): boolean {
  const file = Math.min(fileOf(square), FILES - 1 - fileOf(square));
  const rank = piece.color === 'red' ? rankOf(square) : RANKS - 1 - rankOf(square);
  if (piece.type === 'chariot') return file === 0 && rank === 0;
  if (piece.type === 'horse') return file === 1 && rank === 0;
  return piece.type === 'cannon' && file === 1 && rank === 2;
}

/** Why `move` is good for the side to move, given what the search says it leads to. */
export function explain(game: GameState, move: Move, score: number): Tip {
  // Without the move counters, which could forbid looking further.
  const position = turnTo(game.position, game.position.sideToMove);
  return {
    move,
    piece: position.pieceAt(move.from)!,
    reason: reasonFor(game, position, move, score),
  };
}

function reasonFor(game: GameState, position: Position, move: Move, score: number): Reason {
  const me = position.sideToMove;
  const mover = placed(position, move.from);
  const taken = position.pieceAt(move.to);
  const after = playMove(position, move);
  const check = isInCheck(after);

  if (legalMoves(position).length === 1) return { kind: 'only' };
  if (isForced(score)) {
    return score > 0 ? { kind: 'win', check: check && score < WIN_SCORE } : { kind: 'lost' };
  }
  if (isInCheck(position)) {
    const how = mover.piece.type === 'general' ? 'general' : taken ? 'capture' : 'other';
    return { kind: 'escape', how };
  }

  const theirs = turnTo(position, opposite(me));
  const mate = winningMove(theirs);
  if (mate && !winningMove(after)) return { kind: 'threat', by: placed(position, mate.from) };

  if (taken) {
    const target = placed(position, move.to);
    if (!canRetake(position, move)) return { kind: 'hanging', target };
    const gain = valueOf(target) - valueOf(mover);
    return { kind: gain > EVEN ? 'trade' : gain < -EVEN ? 'sacrifice' : 'even', target };
  }

  // What they could take before the move, and no longer can.
  const left = threats(after);
  const saved = threats(theirs).find(
    ({ target }) =>
      valueOf(target) > 1 &&
      !left.some((one) => one.target.square === target.square) &&
      !(target.square === move.from && left.some((one) => one.target.square === move.to)),
  );
  if (saved) return { kind: 'protect', piece: saved.target, by: saved.by };
  if (check) return { kind: 'check' };

  const attacked = threats(turnTo(after, me)).find(
    ({ move: next, target }) => next.from === move.to && valueOf(target) > 1,
  );
  if (attacked) return { kind: 'attack', target: attacked.target };

  const { type } = mover.piece;
  if (isOpening(game) && isAtHome(mover)) return { kind: 'develop' };
  if (type === 'soldier') {
    return { kind: 'soldier', crosses: !hasCrossed(move.from, me) && hasCrossed(move.to, me) };
  }
  if (type === 'general' || type === 'advisor' || type === 'elephant') return { kind: 'guard' };
  return { kind: 'improve' };
}

/** What decides where a cannon can take, or a horse can go. */
export type Sight =
  /** In each direction, the piece it can jump over, and the next one behind it. */
  | { readonly kind: 'cannon'; readonly lines: readonly { screen: Square; target: Square }[] }
  /** The points next to a horse. A piece there blocks the two moves past it. */
  | { readonly kind: 'horse'; readonly legs: readonly { square: Square; blocked: boolean }[] };

const DIRECTIONS = [
  [0, 1],
  [1, 0],
  [0, -1],
  [-1, 0],
] as const;

export function sightOf(position: Position, square: Square): Sight | null {
  const type = position.pieceAt(square)?.type;
  const on = (file: number, rank: number): boolean =>
    file >= 0 && file < FILES && rank >= 0 && rank < RANKS;
  const [file, rank] = [fileOf(square), rankOf(square)];
  if (type === 'horse') {
    const legs = DIRECTIONS.flatMap(([dx, dy]) => {
      // Near the edge, a leg with nowhere to go past it does not matter.
      const past = [1, -1].some((side) => on(file + 2 * dx + side * dy, rank + 2 * dy + side * dx));
      if (!past) return [];
      const leg = makeSquare(file + dx, rank + dy);
      return [{ square: leg, blocked: position.pieceAt(leg) !== null }];
    });
    return { kind: 'horse', legs };
  }
  if (type !== 'cannon') return null;
  const lines = DIRECTIONS.flatMap(([dx, dy]) => {
    const met: Square[] = [];
    for (let n = 1; met.length < 2 && on(file + n * dx, rank + n * dy); n++) {
      const next = makeSquare(file + n * dx, rank + n * dy);
      if (position.pieceAt(next)) met.push(next);
    }
    const [screen, target] = met;
    return screen === undefined || target === undefined ? [] : [{ screen, target }];
  });
  return { kind: 'cannon', lines };
}
