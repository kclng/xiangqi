import { type KeyboardEvent, type ReactNode, memo, useRef, useState } from 'react';
import {
  type Move,
  FILES,
  type GameState,
  type Piece,
  RANKS,
  type Square,
  fileOf,
  makeSquare,
  rankOf,
  squareName,
} from '@xiangqi/engine';
import type { Rating } from './analysis.js';
import type { Sight } from './tips.js';
import { glyph, pieceName } from './text.js';

/** Drawing units per board step. Intersections sit at the middle of each cell. */
const CELL = 100;
/** Room for the coordinates, left of the board and below it. style.css has the same number. */
const EDGE = 36;

interface Point {
  readonly x: number;
  readonly y: number;
}

/** Display column and row (0-based from the top left), and its inverse. */
const toCell = (square: Square, flipped: boolean): [number, number] =>
  flipped
    ? [FILES - 1 - fileOf(square), rankOf(square)]
    : [fileOf(square), RANKS - 1 - rankOf(square)];
const fromCell = (col: number, row: number, flipped: boolean): Square =>
  flipped ? makeSquare(FILES - 1 - col, row) : makeSquare(col, RANKS - 1 - row);

const center = (square: Square, flipped: boolean): Point => {
  const [col, row] = toCell(square, flipped);
  return { x: (col + 0.5) * CELL, y: (row + 0.5) * CELL };
};

export interface Badge {
  readonly square: Square;
  readonly rating: Rating;
  readonly text: string;
}

export interface BoardProps {
  readonly game: GameState;
  /** A move before the last one, to show as well, more faintly. */
  readonly earlier?: Move | undefined;
  /** How good the moves to these squares were. */
  readonly badges?: readonly Badge[];
  readonly selected: Square | null;
  readonly targets: readonly Square[];
  /** The selected piece cannot be moved now: its moves look different. */
  readonly peek?: boolean;
  /** What decides where the selected piece can go, to learn from. */
  readonly sight?: Sight | null;
  /** A move to suggest. */
  readonly suggested?: Move | null;
  /** A piece to point out. */
  readonly pointed?: Square | null;
  readonly flipped: boolean;
  readonly onTap: (square: Square) => void;
  /** Shown next to the board, in `style.css`. */
  readonly children?: ReactNode;
}

/**
 * The board: one drawing, and on top of it a grid of 90 invisible buttons, each
 * a full cell in size, which take all input.
 */
export function Board({
  game,
  earlier,
  badges = [],
  selected,
  targets,
  peek = false,
  sight = null,
  suggested = null,
  pointed = null,
  flipped,
  onTap,
  children,
}: BoardProps) {
  const { position } = game;
  const last = game.moves.at(-1);
  const checked = game.inCheck ? position.generalSquare(position.sideToMove) : null;

  return (
    <div className="board">
      <svg
        className={peek ? 'peek' : undefined}
        viewBox={`${-EDGE} 0 ${FILES * CELL + EDGE} ${RANKS * CELL + EDGE}`}
        aria-hidden="true"
      >
        <Lines />
        <Coordinates flipped={flipped} />
        {earlier && <Arrow move={earlier} flipped={flipped} kind="faint" />}
        {last && <Arrow move={last} flipped={flipped} />}
        {last && <Corners at={center(last.from, flipped)} />}
        {suggested && <Arrow move={suggested} flipped={flipped} kind="suggested" />}
        {position.pieces().map(({ square, piece }) => (
          <Disc key={square} piece={piece} at={center(square, flipped)} />
        ))}
        {last && <Corners at={center(last.to, flipped)} />}
        {checked !== null && <Ring at={center(checked, flipped)} kind="check" />}
        {selected !== null && (
          // Inside the check ring when both are on the general.
          <Ring at={center(selected, flipped)} kind="selected" r={selected === checked ? 35 : 45} />
        )}
        {targets.map((square) => {
          const at = center(square, flipped);
          return position.pieceAt(square) ? (
            <Ring key={square} at={at} kind="capture" />
          ) : (
            <circle key={square} className="target" cx={at.x} cy={at.y} r={15} />
          );
        })}
        {pointed !== null && <Ring at={center(pointed, flipped)} kind="pointed" />}
        {sight && <SightMarks sight={sight} from={selected!} flipped={flipped} />}
        {badges.map((badge) => (
          <BadgeMark key={badge.square} {...badge} at={center(badge.square, flipped)} />
        ))}
      </svg>
      <Hits
        flipped={flipped}
        onTap={onTap}
        label={(square) => {
          const piece = position.pieceAt(square);
          const parts = [squareName(square)];
          parts.push(piece ? pieceName(piece) : 'empty');
          if (square === selected) parts.push(peek ? 'showing its moves' : 'selected');
          if (square === checked) parts.push('in check');
          if (sight?.kind === 'cannon' && sight.lines.some(({ screen }) => screen === square)) {
            parts.push('screen for the cannon');
          }
          if (
            sight?.kind === 'horse' &&
            sight.legs.some((leg) => leg.square === square && leg.blocked)
          ) {
            parts.push('blocks the horse');
          }
          if (targets.includes(square)) {
            if (peek) parts.push(piece ? 'could be captured' : 'could go here');
            else parts.push(piece ? 'can be captured' : 'legal move');
          }
          return parts.join(', ');
        }}
      />
      {children}
    </div>
  );
}

interface HitsProps {
  readonly flipped: boolean;
  readonly onTap: (square: Square) => void;
  readonly label: (square: Square) => string;
}

const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** The buttons. The board is a single tab stop; arrow keys move within it. */
function Hits({ flipped, onTap, label }: HitsProps) {
  const [current, setCurrent] = useState<Square>(() => makeSquare(4, 0));
  const buttons = useRef(new Map<Square, HTMLButtonElement>());

  const onKeyDown = (event: KeyboardEvent): void => {
    const step = ARROWS[event.key];
    // With a modifier, arrows are browser shortcuts (Alt+Left goes back).
    if (!step || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const [col, row] = toCell(current, flipped);
    const clamp = (value: number, size: number): number => Math.min(size - 1, Math.max(0, value));
    const next = fromCell(clamp(col + step[0], FILES), clamp(row + step[1], RANKS), flipped);
    buttons.current.get(next)?.focus(); // onFocus updates `current`
  };

  const squares = Array.from({ length: FILES * RANKS }, (_, i) =>
    fromCell(i % FILES, Math.floor(i / FILES), flipped),
  );
  return (
    <div
      className="hits"
      role="group"
      aria-label="Board. Arrow keys move between squares."
      onKeyDown={onKeyDown}
    >
      {squares.map((square) => (
        <button
          key={square}
          type="button"
          ref={(element) => {
            if (element) buttons.current.set(square, element);
            else buttons.current.delete(square);
          }}
          tabIndex={square === current ? 0 : -1}
          aria-label={label(square)}
          onFocus={() => setCurrent(square)}
          onClick={() => onTap(square)}
        />
      ))}
    </div>
  );
}

/**
 * Grid, palaces, river and the marks at cannon and soldier points. The lines are
 * symmetric, and the river text stays the right way up, so none of it flips.
 */
const Lines = memo(function Lines() {
  const at = (n: number): number => (n + 0.5) * CELL;
  const right = at(FILES - 1);
  const bottom = at(RANKS - 1);
  let path = '';
  for (let row = 0; row < RANKS; row++) path += `M${at(0)} ${at(row)}H${right}`;
  for (let col = 0; col < FILES; col++) {
    const edge = col === 0 || col === FILES - 1;
    path += edge
      ? `M${at(col)} ${at(0)}V${bottom}`
      : `M${at(col)} ${at(0)}V${at(4)}M${at(col)} ${at(5)}V${bottom}`;
  }
  for (const top of [0, 7]) {
    path += `M${at(3)} ${at(top)}L${at(5)} ${at(top + 2)}M${at(5)} ${at(top)}L${at(3)} ${at(top + 2)}`;
  }

  let marks = '';
  const points = [2, 7].flatMap((row) => [1, 7].map((col) => [col, row] as const));
  points.push(...[3, 6].flatMap((row) => [0, 2, 4, 6, 8].map((col) => [col, row] as const)));
  for (const [col, row] of points) {
    for (const dx of [-1, 1]) {
      if (col + dx < 0 || col + dx >= FILES) continue;
      for (const dy of [-1, 1]) {
        marks += `M${at(col) + dx * 9} ${at(row) + dy * 25}v${-dy * 16}h${dx * 16}`;
      }
    }
  }
  return (
    <g>
      <path className="lines" d={path} />
      <path className="marks" d={marks} />
      <g className="river" lang="zh-Hans">
        <text x={at(1.5)} y={at(4.5)} dy="0.36em">
          楚河
        </text>
        <text x={at(6.5)} y={at(4.5)} dy="0.36em">
          汉界
        </text>
      </g>
    </g>
  );
});

/** File letters below the board and rank digits to its left, as in the move list. */
const Coordinates = memo(function Coordinates({ flipped }: { flipped: boolean }) {
  return (
    <g className="coordinates">
      {Array.from({ length: FILES }, (_, file) => {
        const square = makeSquare(file, 0);
        return (
          <text key={file} x={center(square, flipped).x} y={RANKS * CELL + 13} dy="0.36em">
            {squareName(square)[0]}
          </text>
        );
      })}
      {Array.from({ length: RANKS }, (_, rank) => {
        const square = makeSquare(0, rank);
        return (
          <text key={rank} x={-12} y={center(square, flipped).y} dy="0.36em">
            {squareName(square)[1]}
          </text>
        );
      })}
    </g>
  );
});

/** A piece. Red is a light disc, Black a dark one, so the sides differ without color. */
const Disc = ({ piece, at }: { piece: Piece; at: Point }) => (
  <g className={`piece ${piece.color}`} transform={`translate(${at.x} ${at.y})`} lang="zh-Hans">
    <circle className="disc" r={45} />
    <circle className="rim" r={38} />
    <text dy="0.36em">{glyph(piece)}</text>
  </g>
);

/** The light band under the ring keeps it visible around a dark piece. */
interface RingProps {
  readonly at: Point;
  readonly kind: 'selected' | 'capture' | 'check' | 'pointed';
  readonly r?: number;
}

const Ring = ({ at, kind, r = 45 }: RingProps) => (
  <g transform={`translate(${at.x} ${at.y})`}>
    <circle className="ring band" r={r} />
    <circle className={`ring ${kind}`} r={r} />
  </g>
);

interface SightProps {
  readonly sight: Sight;
  readonly from: Square;
  readonly flipped: boolean;
}

/** Over the pieces, since it is about what stands in the way. */
const SightMarks = ({ sight, from, flipped }: SightProps) => {
  const start = center(from, flipped);
  if (sight.kind === 'horse') {
    return sight.legs.map(({ square, blocked }) => {
      const { x, y } = center(square, flipped);
      // A free leg is marked halfway, so that it does not look like a place to go to.
      const half = `M${start.x + (x - start.x) * 0.5} ${start.y + (y - start.y) * 0.5}L${x} ${y}`;
      const cross = `M${x - 24} ${y - 24}l48 48m0 -48l-48 48`;
      return (
        <g key={square} className={blocked ? 'sight blocked' : 'sight leg'}>
          <path className="band" d={blocked ? cross : half} />
          <path d={blocked ? cross : half} />
        </g>
      );
    });
  }
  return sight.lines.map(({ screen, target }) => {
    const [over, end] = [center(screen, flipped), center(target, flipped)];
    const [dx, dy] = [Math.sign(end.x - start.x), Math.sign(end.y - start.y)];
    /** From the edge of one piece to the edge of the next. Nothing if they touch. */
    const between = (a: Point, b: Point): string =>
      `M${a.x + dx * 50} ${a.y + dy * 50}L${b.x - dx * 50} ${b.y - dy * 50}`;
    const line = between(start, over) + between(over, end);
    return (
      <g key={screen} className="sight line">
        <path className="band" d={line} />
        <path d={line} />
        <circle className="band" cx={over.x} cy={over.y} r={45} />
        <circle cx={over.x} cy={over.y} r={45} />
      </g>
    );
  });
};

/** At the upper right of the piece, and always inside the board. */
const BadgeMark = ({ at, rating, text }: Badge & { at: Point }) => {
  const width = Math.max(44, 18 * text.length + 14);
  const x = Math.min(at.x + 34, FILES * CELL - width / 2 - 2);
  const y = Math.max(at.y - 34, 24);
  return (
    <g className={`badge ${rating}`} transform={`translate(${x} ${y})`}>
      <rect x={-width / 2} y={-22} width={width} height={44} rx={22} />
      <text y={11}>{text}</text>
    </g>
  );
};

interface ArrowProps {
  readonly move: Move;
  readonly flipped: boolean;
  readonly kind?: 'faint' | 'suggested';
}

/** The way a move went. See-through, and under the pieces. */
const Arrow = ({ move, flipped, kind }: ArrowProps) => {
  const [from, to] = [center(move.from, flipped), center(move.to, flipped)];
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const angle = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
  const tip = length - 47; // at the edge of the piece
  const neck = tip - 34;
  return (
    <path
      className={kind ? `arrow ${kind}` : 'arrow'}
      d={`M0 -9H${neck}V-26L${tip} 0L${neck} 26V9H0A9 9 0 0 1 0 -9Z`}
      transform={`translate(${from.x} ${from.y}) rotate(${angle})`}
    />
  );
};

/** Corner brackets marking both ends of the last move. */
const Corners = ({ at }: { at: Point }) => {
  const path = [-1, 1]
    .flatMap((dx) => [-1, 1].map((dy) => `M${dx * 47} ${dy * 28}V${dy * 47}H${dx * 28}`))
    .join('');
  return <path className="corners" d={path} transform={`translate(${at.x} ${at.y})`} />;
};
