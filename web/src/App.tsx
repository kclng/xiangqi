import { useEffect, useReducer, useRef } from 'react';
import { type GameState, formatIccsMove } from '@xiangqi/engine';
import { Board } from './Board.js';
import { currentGame, newSession, reduce, targets } from './session.js';
import { colorName, moveRows, selectionText, statusText } from './text.js';

export function App() {
  const [session, dispatch] = useReducer(reduce, undefined, () => newSession());
  const game = currentGame(session);
  const toMove = game.position.sideToMove;
  const started = session.states.length > 1;
  const last = game.moves.at(-1);
  const destinations = targets(session);

  const resign = (): void => {
    if (game.isOver) return;
    if (window.confirm(`${colorName(toMove)} resigns?`))
      dispatch({ type: 'resign', color: toMove });
  };
  const startOver = (): void => {
    const losesGame = started && !game.isOver;
    if (!losesGame || window.confirm('Leave this game and start a new one?')) {
      dispatch({ type: 'new' });
    }
  };

  return (
    <main>
      <p className={`status ${game.isOver ? 'over' : toMove}`} role="status">
        {last && <span className="unseen">Last move {formatIccsMove(last)}. </span>}
        {statusText(game)}
      </p>
      <p className="unseen" role="status">
        {selectionText(game, session.selected, destinations)}
      </p>
      <Board
        game={game}
        selected={session.selected}
        targets={destinations}
        flipped={session.flipped}
        onTap={(square) => dispatch({ type: 'tap', square })}
      />
      <div className="side">
        {/* aria-disabled, not disabled: a button that disables itself loses keyboard focus. */}
        <div className="controls">
          <button type="button" aria-disabled={!started} onClick={() => dispatch({ type: 'undo' })}>
            Undo
          </button>
          <button
            type="button"
            aria-pressed={session.flipped}
            onClick={() => dispatch({ type: 'flip' })}
          >
            Flip
          </button>
          <button type="button" aria-disabled={game.isOver} onClick={resign}>
            Resign
          </button>
          <button type="button" onClick={startOver}>
            New game
          </button>
        </div>
        <MoveList game={game} />
      </div>
    </main>
  );
}

/** The moves so far, one numbered row per pair. */
function MoveList({ game }: { game: GameState }) {
  const list = useRef<HTMLOListElement>(null);
  const { first, rows } = moveRows(game);
  const count = game.moves.length;
  useEffect(() => {
    // Keep the latest move in view, without scrolling the page.
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [count]);

  if (count === 0) {
    const side = colorName(game.position.sideToMove);
    return <p className="hint">{side} moves first. Tap a piece to start.</p>;
  }
  return (
    <ol className="moves" ref={list} start={first} aria-label="Moves" tabIndex={0}>
      {rows.map((row, i) => (
        <li key={i}>
          {row.map((text, j) => {
            const latest = i === rows.length - 1 && j === row.length - 1;
            return (
              <span key={j} className={latest ? 'latest' : undefined}>
                {text ?? '…'}
              </span>
            );
          })}
        </li>
      ))}
    </ol>
  );
}
