import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { Color, GameState } from '@xiangqi/engine';
import { type AnalysisView, DECIDED, type Ply } from './analysis.js';
import { Board } from './Board.js';
import { Player } from './Players.js';
import { leadText, mistakeText, moveText, statusText } from './text.js';
import type { Opponent } from './session.js';

interface Props {
  readonly analysis: AnalysisView;
  /** The game as it ended, with a resignation. */
  readonly game: GameState;
  readonly opponent: Opponent | null;
  readonly flipped: boolean;
  readonly onFlip: () => void;
  readonly onRetry: () => void;
  readonly onClose: () => void;
}

/** A finished game, move by move, with what the computer thinks of each position. */
export function Review(props: Props) {
  const { analysis, game, opponent, flipped, onFlip, onRetry, onClose } = props;
  const { positions, plies, state } = analysis;
  const last = positions.length - 1;
  const [at, setAt] = useState(last);
  /** Whether the board shows the better move in place of the one played. */
  const [better, setBetter] = useState(false);
  const { mistake, lead } = plies[at]!;
  const instead = better && mistake ? mistake.better : null;
  const go = (to: number): void => {
    setAt(Math.max(0, Math.min(last, to)));
    setBetter(false);
  };
  const scored = plies.filter((ply) => ply.lead !== null).length;
  const verdict = [
    at === last && statusText(game, opponent),
    lead !== null && !(at === last && positions[last]!.isOver) && leadText(lead),
    mistake && mistakeText(mistake),
  ]
    .filter(Boolean)
    .join('. ');

  const shown = instead ? positions[at - 1]!.applyMove(instead) : positions[at]!;
  // Whose turn it was matters less here than what was just played, so nobody is lit up.
  const player = (side: Color) => (
    <Player side={side} opponent={opponent} game={shown} active={false} text="" />
  );

  return (
    <>
      {player(flipped ? 'red' : 'black')}
      <Board game={shown} selected={null} targets={[]} flipped={flipped} onTap={() => undefined} />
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
        <Graph plies={plies} at={at} onGo={go} text={moveText(positions, at)}>
          {state === 'working' && (
            <span className="progress">
              {scored < plies.length
                ? `Analyzing: ${scored} of ${plies.length} positions`
                : 'Analyzing: a closer look at some moves'}
            </span>
          )}
        </Graph>
        <p className="verdict" role="status">
          <b className="which">{moveText(positions, at, instead)}</b>
          {verdict && ` · ${verdict}`}
        </p>
        {state === 'failed' && (
          <button type="button" className="retry" onClick={onRetry}>
            The analysis stopped. Try again
          </button>
        )}
      </div>
    </>
  );
}

interface GraphProps {
  readonly plies: readonly Ply[];
  readonly at: number;
  readonly onGo: (ply: number) => void;
  readonly text: string;
  readonly children: ReactNode;
}

/** Drawing units: 100 for each move, and 100 from even to decided. */
const HEIGHT = 100;
/** How close, in pixels, a tap has to be to a marked mistake to mean it. */
const NEAR = 14;

/** Who was ahead over the whole game: Red above the middle, Black below. A slider. */
function Graph({ plies, at, onGo, text, children }: GraphProps) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), []);
  const last = plies.length - 1;
  const y = (lead: number): number =>
    (-Math.max(-DECIDED, Math.min(DECIDED, lead)) / DECIDED) * HEIGHT;
  // The known positions are always the last ones.
  const first = plies.findIndex((ply) => ply.lead !== null);
  const known = first < 0 ? [] : plies.slice(first);
  const line = known.map((ply, i) => `${(first + i) * 100},${y(ply.lead ?? 0)}`).join(' ');

  const point = (event: PointerEvent, snap: boolean): void => {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - left;
    const to = Math.round((x / width) * last);
    const distance = (ply: number): number => Math.abs((ply / last) * width - x);
    const marks = plies.flatMap((ply, i) => (ply.mistake?.marked ? [i] : []));
    const [mark] = marks.sort((a, b) => distance(a) - distance(b));
    onGo(snap && mark !== undefined && distance(mark) <= NEAR ? mark : to);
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
      ref={box}
      className="graph"
      role="slider"
      tabIndex={0}
      aria-label="Move"
      aria-valuemin={0}
      aria-valuemax={last}
      aria-valuenow={at}
      aria-valuetext={text}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        point(event, true);
      }}
      onPointerMove={(event) => {
        // A finger that only taps still moves a little.
        const far = Math.abs(event.movementX) + Math.abs(event.movementY) > 1;
        if (event.buttons > 0 && far) point(event, false);
      }}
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
      {children}
      {plies.map(
        (ply, i) =>
          ply.mistake?.marked && (
            <i
              key={i}
              className="mark"
              style={{
                left: `${(i / last) * 100}%`,
                top: `${((y(ply.lead ?? 0) + HEIGHT) / (2 * HEIGHT)) * 100}%`,
              }}
            />
          ),
      )}
    </div>
  );
}
