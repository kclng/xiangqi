import { useEffect, useReducer, useRef } from 'react';
import { type Move, formatIccsMove } from '@xiangqi/engine';
import { Board } from './Board.js';
import { currentGame, newSession, reduce, targets } from './session.js';
import { colorName, statusText } from './text.js';

export function App() {
  const [session, dispatch] = useReducer(reduce, undefined, () => newSession());
  const game = currentGame(session);
  const toMove = game.position.sideToMove;
  const started = session.states.length > 1;
  const last = game.moves.at(-1);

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
      <Board
        game={game}
        selected={session.selected}
        targets={targets(session)}
        flipped={session.flipped}
        onTap={(square) => dispatch({ type: 'tap', square })}
      />
      <div className="side">
        {/* aria-disabled, not disabled: a button that disables itself loses keyboard focus. */}
        <div className="controls">
          <button type="button" aria-disabled={!started} onClick={() => dispatch({ type: 'undo' })}>
            Undo
          </button>
          <button type="button" onClick={() => dispatch({ type: 'flip' })}>
            Flip
          </button>
          <button type="button" aria-disabled={game.isOver} onClick={resign}>
            Resign
          </button>
          <button type="button" onClick={startOver}>
            New game
          </button>
        </div>
        <MoveList moves={game.moves} />
      </div>
    </main>
  );
}

/** Moves in ICCS notation, one numbered row per pair. */
function MoveList({ moves }: { moves: readonly Move[] }) {
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    // Keep the latest move in view, without scrolling the page.
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [moves.length]);

  if (moves.length === 0) return <p className="hint">Red moves first. Tap a piece to start.</p>;
  const rows = Array.from({ length: Math.ceil(moves.length / 2) }, (_, i) =>
    moves.slice(2 * i, 2 * i + 2).map(formatIccsMove),
  );
  return (
    <ol className="moves" ref={list} aria-label="Moves" tabIndex={0}>
      {rows.map((row, i) => (
        <li key={i}>
          {row.map((text, j) => (
            <span key={j} className={2 * i + j === moves.length - 1 ? 'latest' : undefined}>
              {text}
            </span>
          ))}
        </li>
      ))}
    </ol>
  );
}
