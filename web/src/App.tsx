import { useEffect, useReducer, useRef, useState } from 'react';
import { type GameState, formatIccsMove } from '@xiangqi/engine';
import { Board } from './Board.js';
import { clearHash, shareLink } from './browser.js';
import { openLink, positionLink } from './link.js';
import { type Action, type Session, currentGame, reduce, targets } from './session.js';
import { type Store, loadChange, saveSession } from './storage.js';
import { colorName, moveRows, selectionText, statusText } from './text.js';

export interface AppProps {
  readonly initial: Session;
  readonly initialNotice?: string | null;
  /** Where to save the game after every change; null when the browser has no storage. */
  readonly store?: Store | null;
}

export function App({ initial, initialNotice = null, store = null }: AppProps) {
  const [session, update] = useReducer(reduce, initial);
  const [notice, setNotice] = useState<string | null>(null);
  // After the first render, because screen readers announce changes only.
  useEffect(() => setNotice(initialNotice), [initialNotice]);
  const dispatch = (action: Action): void => {
    setNotice(null);
    update(action);
  };

  // Save after every change to the game, but not after selecting a piece.
  const { states, flipped } = session;
  const lastSaved = useRef<string | null>(null);
  useEffect(() => {
    lastSaved.current = saveSession(store, { states, flipped, selected: null });
  }, [store, states, flipped]);

  // All tabs share one saved game. Pick up another tab's moves, or this tab would
  // overwrite them. A phone freezes background tabs, so look again on coming back.
  useEffect(() => {
    const sync = (): void => {
      const changed = loadChange(store, lastSaved.current);
      if (changed) update({ type: 'load', session: changed });
    };
    window.addEventListener('storage', sync);
    window.addEventListener('pageshow', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('pageshow', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [store]);

  // A position link opened while the app is already showing.
  useEffect(() => {
    const open = (): void => {
      const opened = openLink(window.location.hash, session, (text) => window.confirm(text));
      clearHash();
      if (opened.session !== session) update({ type: 'load', session: opened.session });
      setNotice(opened.notice);
    };
    window.addEventListener('hashchange', open);
    return () => window.removeEventListener('hashchange', open);
  }, [session]);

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
          <button
            type="button"
            onClick={() => {
              void shareLink(positionLink(game.position, window.location.href)).then(setNotice);
            }}
          >
            Share
          </button>
        </div>
        <MoveList game={game} />
      </div>
      <div className="notices" role="status">
        {notice && (
          <p className="notice">
            {notice}
            <button
              type="button"
              onClick={() => {
                setNotice(null);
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
    return (
      <div className="hint">
        {!game.isOver && (
          <p>{colorName(game.position.sideToMove)} moves first. Tap a piece to start.</p>
        )}
        {/* A new tab: the home-screen app has no back button. */}
        <a href="./licenses.txt" target="_blank">
          Licenses
        </a>
      </div>
    );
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
