/** What the app shows, as plain data and a reducer. No React and no DOM here. */

import { type Color, GameState, type Move, type Square } from '@xiangqi/engine';

export interface Session {
  /** Every state of the current game, oldest first; never empty. Undo drops the last. */
  readonly states: readonly GameState[];
  /** The selected piece's square. Always a piece of the side to move. */
  readonly selected: Square | null;
  /** True when Black is at the bottom. Display only: coordinates never change. */
  readonly flipped: boolean;
  /** The game record's own notes on where the game came from. Kept, never interpreted. */
  readonly provenance: Readonly<Record<string, unknown>>;
}

export type Action =
  | { readonly type: 'tap'; readonly square: Square }
  | { readonly type: 'undo' }
  | { readonly type: 'resign'; readonly color: Color }
  | { readonly type: 'new' }
  | { readonly type: 'flip' };

export function newSession(game: GameState = GameState.start(), flipped = false): Session {
  return { states: [game], selected: null, flipped, provenance: {} };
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

/** Where the selected piece may go. */
export function targets(session: Session): Square[] {
  const { selected } = session;
  if (selected === null) return [];
  return currentGame(session)
    .legalMoves()
    .filter((move) => move.from === selected)
    .map((move) => move.to);
}

export function reduce(session: Session, action: Action): Session {
  const game = currentGame(session);
  switch (action.type) {
    case 'tap':
      return tap(session, action.square);
    case 'undo':
      if (session.states.length === 1) return session;
      return { ...session, states: session.states.slice(0, -1), selected: null };
    case 'resign':
      return game.isOver ? session : push(session, game.resign(action.color));
    case 'new':
      return newSession(GameState.start(), session.flipped);
    case 'flip':
      return { ...session, flipped: !session.flipped };
  }
}

function tap(session: Session, square: Square): Session {
  const game = currentGame(session);
  if (game.isOver) return session;
  const { selected } = session;
  if (selected !== null && targets(session).includes(square)) {
    const move: Move = { from: selected, to: square };
    return push(session, game.applyMove(move));
  }
  const own = game.position.pieceAt(square)?.color === game.position.sideToMove;
  return { ...session, selected: own && square !== selected ? square : null };
}

function push(session: Session, game: GameState): Session {
  return { ...session, states: [...session.states, game], selected: null };
}
