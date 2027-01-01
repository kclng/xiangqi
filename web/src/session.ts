/** What the app shows, as plain data and a reducer. No React and no DOM here. */

import {
  type Color,
  GameState,
  type Move,
  type Piece,
  type PieceType,
  type Square,
  legalMoves,
  opposite,
} from '@xiangqi/engine';
import type { BotId } from './bots.js';

/** The bot in this game. */
export interface Opponent {
  readonly bot: BotId;
  /** The side it plays. */
  readonly color: Color;
  /** Fixes its random choices, so that they stay the same after a reload or an undo. */
  readonly seed: number;
}

export interface Session {
  /** The bot, or null when people play both sides. */
  readonly opponent: Opponent | null;
  /** Every state of the current game, oldest first; never empty. Undo drops the last. */
  readonly states: readonly GameState[];
  /** What each undo took back, the latest last, until another move is played. Not saved. */
  readonly undone: readonly (readonly GameState[])[];
  /** The selected piece's square. If it cannot be moved now, only to see its moves. */
  readonly selected: Square | null;
  /** True when Black is at the bottom. Display only: coordinates never change. */
  readonly flipped: boolean;
  /** The game record's own notes on where the game came from. Kept, never interpreted. */
  readonly provenance: Readonly<Record<string, unknown>>;
}

export type Action =
  | { readonly type: 'tap'; readonly square: Square }
  /** The bot's answer to the state `to`: the state after its move. */
  | { readonly type: 'reply'; readonly to: GameState; readonly next: GameState }
  | { readonly type: 'undo' }
  | { readonly type: 'redo' }
  | { readonly type: 'resign' }
  | { readonly type: 'new'; readonly opponent: Opponent | null }
  | { readonly type: 'flip' };

export function newSession(game: GameState = GameState.start(), flipped = false): Session {
  return { opponent: null, states: [game], undone: [], selected: null, flipped, provenance: {} };
}

/** A session at the end of `game`, with every earlier state back for undo. */
export function sessionOf(game: GameState, flipped: boolean): Session {
  const states = [GameState.start(game.initialPosition, { plyCap: game.plyCap })];
  for (const move of game.moves) states.push(states.at(-1)!.applyMove(move));
  // A resignation or an agreed draw is one more state, after the last move.
  if (states.at(-1)!.result !== game.result) states.push(game);
  return { ...newSession(game, flipped), states };
}

export function currentGame(session: Session): GameState {
  return session.states[session.states.length - 1]!;
}

/** Whether the bot is to move. */
export function botToMove(session: Session): boolean {
  const { opponent } = session;
  const game = currentGame(session);
  return opponent !== null && !game.isOver && game.position.sideToMove === opponent.color;
}

/** The side that resigns: the player's own against a bot, else the one to move. */
export function resigning(session: Session): Color {
  const { opponent } = session;
  return opponent ? opposite(opponent.color) : currentGame(session).position.sideToMove;
}

/**
 * How many states an undo goes back to, or null if there is nothing to undo. Against a
 * bot, it goes back to the player's last turn: a full round, or only the player's own
 * move while the bot is thinking.
 */
export function undoTo({ states, opponent }: Session): number | null {
  for (let count = states.length - 1; count > 0; count--) {
    if (states[count - 1]!.position.sideToMove !== opponent?.color) return count;
  }
  // Resigned before the player's first turn, while the bot was to start.
  return states.at(-1)!.reason === 'resignation' ? states.length - 1 : null;
}

/** The most valuable first. */
const VALUE: readonly PieceType[] = [
  'chariot',
  'cannon',
  'horse',
  'elephant',
  'advisor',
  'soldier',
];

/** The pieces that `side` has taken since the start of the game. */
export function captured(game: GameState, side: Color): Piece[] {
  const color = opposite(side);
  const count = (position: GameState['position'], type: PieceType): number =>
    position.pieces().filter(({ piece }) => piece.color === color && piece.type === type).length;
  return VALUE.flatMap((type) => {
    const gone = count(game.initialPosition, type) - count(game.position, type);
    return Array.from({ length: gone }, () => ({ color, type }));
  });
}

/** Whether the selected piece only shows its moves, since the player cannot move it now. */
export function isPeek(session: Session): boolean {
  const { position } = currentGame(session);
  const { selected } = session;
  if (selected === null) return false;
  return botToMove(session) || position.pieceAt(selected)?.color !== position.sideToMove;
}

/** Where the selected piece may go, or could if it were its side's turn. */
export function targets(session: Session): Square[] {
  const { selected } = session;
  const game = currentGame(session);
  const piece = selected === null ? null : game.position.pieceAt(selected);
  if (!piece || game.isOver) return [];
  return legalMoves(game.position, piece.color)
    .filter((move) => move.from === selected)
    .map((move) => move.to);
}

export function reduce(session: Session, action: Action): Session {
  const game = currentGame(session);
  switch (action.type) {
    case 'tap':
      return tap(session, action.square);
    case 'reply':
      return game === action.to ? push(session, action.next) : session;
    case 'undo': {
      const count = undoTo(session);
      if (count === null) return session;
      return {
        ...session,
        states: session.states.slice(0, count),
        undone: [...session.undone, session.states.slice(count)],
        selected: null,
      };
    }
    case 'redo': {
      const back = session.undone.at(-1);
      if (!back) return session;
      return {
        ...session,
        states: [...session.states, ...back],
        undone: session.undone.slice(0, -1),
        selected: null,
      };
    }
    case 'resign':
      return game.isOver ? session : push(session, game.resign(resigning(session)));
    case 'new': {
      const { opponent } = action;
      // Against a bot, the player's own side is at the bottom.
      const flipped = opponent ? opponent.color === 'red' : session.flipped;
      return { ...newSession(GameState.start(), flipped), opponent };
    }
    case 'flip':
      return { ...session, flipped: !session.flipped };
  }
}

function tap(session: Session, square: Square): Session {
  const game = currentGame(session);
  if (game.isOver) return session;
  const { selected } = session;
  if (selected !== null && !isPeek(session) && targets(session).includes(square)) {
    const move: Move = { from: selected, to: square };
    return push(session, game.applyMove(move));
  }
  const show = game.position.pieceAt(square) !== null && square !== selected;
  return { ...session, selected: show ? square : null };
}

function push(session: Session, game: GameState): Session {
  return { ...session, states: [...session.states, game], undone: [], selected: null };
}
