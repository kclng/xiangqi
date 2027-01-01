import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { type Color, type GameState } from '@xiangqi/engine';
import { Review } from './Review.js';
import type { Analyst } from './analysis.js';
import { Board } from './Board.js';
import type { BotPlayer } from './bot-player.js';
import { openAddress, shareLink } from './browser.js';
import type { Controller } from './controller.js';
import { positionLink } from './link.js';
import { Player } from './Players.js';
import { NewGame } from './NewGame.js';
import { type Action, currentGame, isPeek, resigning, targets, undoTo } from './session.js';
import {
  actionText,
  colorName,
  lastMoveText,
  glyph,
  hintText,
  moveRows,
  playerText,
  selectionText,
  statusText,
} from './text.js';

interface Props {
  readonly controller: Controller;
  readonly bots: BotPlayer;
  readonly analyst: Analyst;
}

export function App({ controller, bots, analyst }: Props) {
  const { session, notice, unsaved } = useSyncExternalStore(
    controller.subscribe,
    controller.view,
    controller.view,
  );
  const bot = useSyncExternalStore(bots.subscribe, bots.view, bots.view);
  const analysis = useSyncExternalStore(analyst.subscribe, analyst.view, analyst.view);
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
  const { opponent } = session;
  // A bot may answer at once, so the player's own move stays in sight next to the reply.
  const answered = opponent !== null && game.position.sideToMove !== opponent.color;
  // The first state of the game that the new game dialog was opened on. If another tab
  // changes the game, that is a new object, and the dialog goes away.
  const [choosing, setChoosing] = useState<GameState | null>(null);
  const action = actionText(game, session.states.at(-2), opponent);
  const lastMove = lastMoveText(game, session.states.at(-2));
  const destinations = targets(session);
  const peek = isPeek(session);

  /** The session after a look at storage, so that no question is about an old board. */
  const latest = () => {
    controller.sync();
    return controller.view().session;
  };
  const resign = (): void => {
    const now = latest();
    if (currentGame(now).isOver) return;
    const question = now.opponent ? 'Resign this game?' : `${colorName(resigning(now))} resigns?`;
    if (window.confirm(question)) dispatch({ type: 'resign' });
  };
  const share = async (): Promise<void> => {
    const now = latest();
    const link = positionLink(currentGame(now).position, window.location.href);
    const message = await shareLink(link);
    // Too late to mention if play has gone on in the meantime.
    if (message && controller.view().session === now) controller.notify(message);
  };

  const player = (side: Color) => (
    <Player
      side={side}
      opponent={opponent}
      game={game}
      active={!game.isOver && side === toMove}
      text={playerText(game, side, opponent, bot)}
    />
  );

  return (
    <main className={analysis ? 'reviewing' : undefined}>
      {analysis ? (
        <Review
          analysis={analysis}
          game={game}
          opponent={opponent}
          flipped={session.flipped}
          unsaved={unsaved}
          onFlip={() => dispatch({ type: 'flip' })}
          onRetry={() => analyst.retry()}
          onClose={() => {
            analyst.stop();
            // Once the board is back.
            requestAnimationFrame(focusBoard);
          }}
        />
      ) : (
        <>
          <p className="unseen" role="status">
            {selectionText(game, session.selected, destinations, peek)}
          </p>
          {player(session.flipped ? 'red' : 'black')}
          <Board
            game={game}
            earlier={answered ? game.moves.at(-2) : undefined}
            selected={session.selected}
            targets={destinations}
            peek={peek}
            flipped={session.flipped}
            onTap={(square) => dispatch({ type: 'tap', square })}
          />
          {player(session.flipped ? 'black' : 'red')}
          <div className="side">
            {/* aria-disabled, not disabled: a button that disables itself loses keyboard focus. */}
            <div className="controls">
              <button
                type="button"
                aria-label="Undo"
                aria-disabled={undoTo(session) === null}
                onClick={() => dispatch({ type: 'undo' })}
              >
                <TurnBack />
              </button>
              <button
                type="button"
                aria-label="Redo"
                aria-disabled={session.undone.length === 0}
                onClick={() => dispatch({ type: 'redo' })}
              >
                <TurnBack mirrored />
              </button>
              <button
                type="button"
                aria-pressed={session.flipped}
                onClick={() => dispatch({ type: 'flip' })}
              >
                Flip
              </button>
              {/* Nothing to resign any more, so the same place offers a look back. */}
              {game.isOver && game.moves.length > 0 ? (
                <button type="button" onClick={() => analyst.start()}>
                  Analyze
                </button>
              ) : (
                <button type="button" aria-disabled={game.isOver} onClick={resign}>
                  Resign
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setChoosing(latest().states[0]!);
                }}
              >
                New game
              </button>
              <button type="button" onClick={() => void share()}>
                Share
              </button>
            </div>
            {action && (
              <div className="action" aria-hidden="true">
                {action.piece && (
                  <i className={`disc ${action.piece.color}`} lang="zh-Hans">
                    {glyph(action.piece)}
                  </i>
                )}
                <p>
                  <b>{action.english}</b>
                  <span lang="zh-Hans">{action.chinese}</span>
                </p>
              </div>
            )}
            {/* The same for screen readers, with whose turn it is. Always there. */}
            <p className="status unseen" role="status">
              {lastMove && `${lastMove.english}. `}
              {statusText(game, opponent, bot.state)}
            </p>
            <p className="warning" role="status">
              {mounted && unsaved}
            </p>
            {/* In place of the moves: a small screen has no room for both. */}
            {bot.state === 'failed' ? (
              <button
                type="button"
                className="retry"
                onClick={() => {
                  bots.retry();
                  focusBoard();
                }}
              >
                Try again
              </button>
            ) : game.moves.length > 0 ? (
              <MoveList game={game} />
            ) : (
              !game.isOver && <p className="hint">{hintText(game, opponent)}</p>
            )}
            {/* A new tab: the home-screen app has no back button. */}
            <p className={game.moves.length > 0 ? 'foot playing' : 'foot'}>
              <a href="./licenses.txt" target="_blank" rel="noopener">
                Licenses
              </a>
            </p>
          </div>
          {choosing === session.states[0] && (
            <NewGame
              session={session}
              onStart={(choice) => {
                dispatch({ type: 'new', opponent: choice });
                focusBoard();
              }}
              onClose={() => setChoosing(null)}
            />
          )}
        </>
      )}
      <div className="notices" role="status">
        {mounted && notice && (
          <p className="notice">
            {notice}
            <button
              type="button"
              onClick={() => {
                controller.notify(null);
                focusBoard();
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

/** For buttons that go away when used, or keyboard focus would be lost. */
const focusBoard = (): void => document.querySelector<HTMLElement>('.hits [tabindex="0"]')?.focus();

/** The moves so far, one numbered row per pair. */
function MoveList({ game }: { game: GameState }) {
  const list = useRef<HTMLOListElement>(null);
  const { first, rows } = moveRows(game);
  const count = game.moves.length;
  useEffect(() => {
    // Keep the latest move in view, without scrolling the page.
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [count]);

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

/** An arrow that turns back: undo, or redo when mirrored. */
const TurnBack = ({ mirrored = false }: { mirrored?: boolean }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
    <path
      d="M9 5L4 10l5 5M4 10h10a5.5 5.5 0 0 1 0 11h-3"
      transform={mirrored ? 'matrix(-1 0 0 1 24 0)' : undefined}
    />
  </svg>
);
