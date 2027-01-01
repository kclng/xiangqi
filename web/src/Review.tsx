import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { Color, GameState, Move } from '@xiangqi/engine';
import { type AnalysisView, DECIDED, type Ply } from './analysis.js';
import { type Badge, Board } from './Board.js';
import { Player } from './Players.js';
import { leadText, lossText, mistakeText, moveText, playerText, statusText } from './text.js';
import type { BotView } from './bot-player.js';
import type { Opponent } from './session.js';

interface Props {
  readonly analysis: AnalysisView;
  /** The game as it ended, with a resignation. */
  readonly game: GameState;
  readonly opponent: Opponent | null;
  readonly flipped: boolean;
  /** Why the game is not being saved, or null. */
  readonly unsaved: string | null;
  readonly onFlip: () => void;
  readonly onRetry: () => void;
  readonly onClose: () => void;
}

const IDLE: BotView = { state: 'waiting', tookMs: null };

/** A finished game, move by move, with what the computer thinks of each position. */
export function Review(props: Props) {
  const { analysis, game, opponent, flipped, unsaved, onFlip, onRetry, onClose } = props;
  const { positions, plies, state, seen } = analysis;
  const last = positions.length - 1;
  const [at, setAt] = useState(last);
  /** Whether the board shows the better move in place of the one played. */
  const [better, setBetter] = useState(false);
  const ply = plies[at]!;
  const { mistake, lead, rating } = ply;
  const instead = better && mistake ? mistake.better : null;
  const go = (to: number): void => {
    setAt(Math.max(0, Math.min(last, to)));
    setBetter(false);
  };
  const verdict = [
    // After a resignation the players' bars say who won, and the position still has a score.
    at === last && positions[last]!.isOver
      ? statusText(game, opponent)
      : lead !== null && leadText(lead),
    mistakeText(ply),
  ]
    .filter(Boolean)
    .join('. ');

  const shown = instead ? positions[at - 1]!.applyMove(instead) : positions[at]!;
  // For the last move of each side, like the arrows.
  const badges: Badge[] = [];
  const [earlier, latest] = [shown.moves.at(-2), shown.moves.at(-1)];
  const rated = (move: Move | undefined, ply: Ply | undefined): void => {
    if (!move || !ply?.rating) return;
    badges.push({ square: move.to, rating: ply.rating, text: lossText(ply) });
  };
  if (earlier?.to !== latest?.to) rated(earlier, plies[at - 1]);
  if (instead) badges.push({ square: instead.to, rating: 'strong', text: '0' });
  else rated(latest, plies[at]);

  // Whose turn it was matters less here than what was just played, so nobody is lit up.
  const player = (side: Color) => (
    <Player
      side={side}
      opponent={opponent}
      game={shown}
      active={false}
      text={at === last && !instead ? playerText(game, side, opponent, IDLE) : ''}
    />
  );

  return (
    <>
      {player(flipped ? 'red' : 'black')}
      <Board
        game={shown}
        earlier={shown.moves.at(-2)}
        badges={badges}
        selected={null}
        targets={[]}
        flipped={flipped}
        onTap={() => undefined}
      />
      {player(flipped ? 'black' : 'red')}
      <div className="side">
        <div className="controls">
          <button
            type="button"
            aria-label="Previous move"
            aria-disabled={at === 0}
            onClick={() => go(at - 1)}
          >
            ◀
          </button>
          <button
            type="button"
            aria-label="Next move"
            aria-disabled={at === last}
            onClick={() => go(at + 1)}
          >
            ▶
          </button>
          <button
            type="button"
            className="toggle"
            aria-pressed={instead !== null}
            aria-disabled={!mistake}
            onClick={() => setBetter(mistake !== null && !better)}
          >
            Better move
          </button>
          <button type="button" aria-pressed={flipped} onClick={onFlip}>
            Flip
          </button>
          <button type="button" onClick={onClose}>
            Done
          </button>
        </div>
        {/* In place of the graph: a small screen has no room for both. */}
        {state === 'failed' ? (
          <Retry onRetry={onRetry} />
        ) : (
          <Graph
            plies={plies}
            at={at}
            onGo={go}
            text={(ply) => moveText(positions, ply)}
            // Once every move has been judged. The deeper look may still move them.
            marked={state !== 'working'}
          >
            {(state === 'working' || state === 'deepening') && (
              <span className="progress">
                {state === 'working' ? 'Analyzing' : 'Looking deeper'}:{' '}
                {seen < plies.length
                  ? `${seen} of ${plies.length} positions`
                  : 'a closer look at some moves'}
              </span>
            )}
          </Graph>
        )}
        <p className="unseen" role="status">
          {
            {
              working: 'Analyzing.',
              deepening: 'First results are in. Looking deeper.',
              done: 'The analysis is done.',
              failed: '',
            }[state]
          }
        </p>
        <p className="warning" role="status">
          {unsaved}
        </p>
        <p className="verdict" role="status">
          <b className="which">
            {moveText(positions, at, instead)}
            {!instead && rating && `, ${rating}`}
          </b>
          {verdict && ` · ${verdict}`}
        </p>
      </div>
    </>
  );
}

function Retry({ onRetry }: { onRetry: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // The graph may just have gone, and the focus with it.
    if (document.activeElement === document.body) button.current?.focus();
  }, []);
  return (
    <button ref={button} type="button" className="retry" onClick={onRetry}>
      The analysis stopped. Try again
    </button>
  );
}

interface GraphProps {
  readonly plies: readonly Ply[];
  readonly at: number;
  readonly onGo: (ply: number) => void;
  readonly text: (ply: number) => string;
  /** Whether to mark the worst blunders. */
  readonly marked: boolean;
  readonly children: ReactNode;
}

/** Drawing units: 100 for each move, and 100 from even to decided. */
const HEIGHT = 100;
/** How close, in pixels, a tap has to be to a marked blunder to mean it. */
const NEAR = 14;
/** How far, in pixels, a finger has to go to drag. One that only taps moves a little too. */
const DRAG = 4;

/**
 * Who was ahead over the whole game: Red above the middle, Black below. A slider, with a
 * button for each marked blunder. Taps and drags work anywhere on it.
 */
function Graph({ plies, at, onGo, text, marked, children }: GraphProps) {
  const slider = useRef<HTMLDivElement>(null);
  useEffect(() => slider.current?.focus(), []);
  /** The finger or mouse button that is down, and where it went down. */
  const pointer = useRef<{ id: number; x: number; dragging: boolean } | null>(null);
  const last = plies.length - 1;
  const y = (lead: number): number =>
    (-Math.max(-DECIDED, Math.min(DECIDED, lead)) / DECIDED) * HEIGHT;
  // The known positions are always the last ones.
  const first = plies.findIndex((ply) => ply.lead !== null);
  const known = first < 0 ? [] : plies.slice(first);
  const line = known.map((ply, i) => `${(first + i) * 100},${y(ply.lead ?? 0)}`).join(' ');
  const marks = marked ? plies.flatMap((ply, i) => (ply.mistake?.marked ? [i] : [])) : [];

  const point = (event: PointerEvent, snap: boolean): void => {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - left;
    const distance = (ply: number): number => Math.abs((ply / last) * width - x);
    const [mark] = [...marks].sort((a, b) => distance(a) - distance(b));
    const near = snap && mark !== undefined && distance(mark) <= NEAR;
    onGo(near ? mark : Math.round((x / width) * last));
  };
  const onPointerDown = (event: PointerEvent): void => {
    if (pointer.current || event.button !== 0) return;
    pointer.current = { id: event.pointerId, x: event.clientX, dragging: false };
    event.currentTarget.setPointerCapture(event.pointerId);
    point(event, true);
  };
  const onPointerMove = (event: PointerEvent): void => {
    const down = pointer.current;
    if (down?.id !== event.pointerId) return;
    // From where it went down, not from the last event: a slow drag has many tiny steps.
    down.dragging ||= Math.abs(event.clientX - down.x) >= DRAG;
    if (down.dragging) point(event, false);
  };
  const onPointerEnd = (event: PointerEvent): void => {
    if (pointer.current?.id === event.pointerId) pointer.current = null;
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const to = {
      ArrowLeft: at - 1,
      ArrowDown: at - 1,
      ArrowRight: at + 1,
      ArrowUp: at + 1,
      PageDown: at - 10,
      PageUp: at + 10,
      Home: 0,
      End: last,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    onGo(to);
  };

  return (
    <div
      className="graph"
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onLostPointerCapture={onPointerEnd}
    >
      <div
        ref={slider}
        className="slider"
        role="slider"
        tabIndex={0}
        aria-label="Move"
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={at}
        aria-valuetext={text(at)}
      >
        <svg
          viewBox={`0 ${-HEIGHT} ${last * 100} ${2 * HEIGHT}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {known.length > 0 && (
            <polygon className="area" points={`${first * 100},0 ${line} ${last * 100},0`} />
          )}
          <line className="even" x1={0} x2={last * 100} y1={0} y2={0} />
          <polyline className="lead" points={line} />
          <line className="now" x1={at * 100} x2={at * 100} y1={-HEIGHT} y2={HEIGHT} />
        </svg>
        <span className="who">Red</span>
        <span className="who below">Black</span>
      </div>
      {children}
      {marks.map((ply) => (
        <button
          key={ply}
          type="button"
          className="mark"
          aria-label={`Blunder: ${text(ply)}`}
          onClick={() => onGo(ply)}
          style={{
            left: `${(ply / last) * 100}%`,
            top: `${((y(plies[ply]!.lead ?? 0) + HEIGHT) / (2 * HEIGHT)) * 100}%`,
          }}
        />
      ))}
    </div>
  );
}
