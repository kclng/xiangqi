import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { type GameState, formatIccsMove } from '@xiangqi/engine';
import { Board } from './Board.js';
import { openAddress, shareLink } from './browser.js';
import type { Controller } from './controller.js';
import { positionLink } from './link.js';
import { type Action, currentGame, targets } from './session.js';
import { colorName, moveRows, selectionText, statusText } from './text.js';

export function App({ controller }: { controller: Controller }) {
  const { session, notice } = useSyncExternalStore(
    controller.subscribe,
    controller.view,
    controller.view,
  );
  const dispatch = (action: Action): void => controller.dispatch(action);

  // Show notices only after the first render: screen readers announce changes only.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    // Another tab saved. A phone freezes background tabs, so look again on coming back.
    const sync = (): void => void controller.sync();
    // A position link opened while the app is already showing.
    const open = (): void => openAddress(controller);
    window.addEventListener('storage', sync);
    window.addEventListener('pageshow', sync);
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('hashchange', open);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('pageshow', sync);
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('hashchange', open);
    };
  }, [controller]);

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

  const share = async (): Promise<void> => {
    const message = await shareLink(positionLink(game.position, window.location.href));
    // Too late to mention if play has gone on in the meantime.
    if (message && controller.view().session === session) controller.notify(message);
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
          <button type="button" onClick={() => void share()}>
            Share
          </button>
        </div>
        <MoveList game={game} />
        {/* A new tab: the home-screen app has no back button. */}
        <a
          className={game.moves.length > 0 ? 'licenses playing' : 'licenses'}
          href="./licenses.txt"
          target="_blank"
          rel="noopener"
        >
          Licenses
        </a>
      </div>
      <div className="notices" role="status">
        {mounted && notice && (
          <p className="notice">
            {notice}
            <button
              type="button"
              onClick={() => {
                controller.notify(null);
                // This button goes away, so give keyboard focus back to the board.
                document.querySelector<HTMLElement>('.hits [tabindex="0"]')?.focus();
              }}
            >
              OK
            </button>
          </p>
        )}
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
    if (game.isOver) return null;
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
