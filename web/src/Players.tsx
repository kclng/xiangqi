import type { ReactNode } from 'react';
import type { Color, GameState, Piece } from '@xiangqi/engine';
import type { BotId } from './bots.js';
import { type Opponent, captured } from './session.js';
import { capturedText, colorName, glyph, playerName } from './text.js';

interface Props {
  readonly side: Color;
  readonly opponent: Opponent | null;
  /** The game on the board: the pieces this side has captured in it are shown. */
  readonly game: GameState;
  /** Whether this side is to move. */
  readonly active: boolean;
  /** What this side is doing, or how the game ended for it. */
  readonly text: string;
}

/** One player, above or below the board: picture, name, turn, and the pieces taken. */
export function Player({ side, opponent, game, active, text }: Props) {
  const bot = opponent?.color === side ? opponent.bot : null;
  const pieces = captured(game, side);
  return (
    <div className={active ? 'player active' : 'player'}>
      <span className={`disc picture ${side}`} aria-hidden="true">
        <svg viewBox="0 0 24 24">{PICTURES[bot ?? 'user']}</svg>
      </span>
      <span className="name">
        <b>{playerName(side, opponent)}</b>
        <small>{[opponent && colorName(side), text].filter(Boolean).join(' · ')}</small>
      </span>
      <span className="captured" aria-hidden="true">
        {pieces.map((piece, i) => (
          <Taken key={i} piece={piece} last={pieces[i + 1]?.type !== piece.type} />
        ))}
      </span>
      {pieces.length > 0 && <span className="unseen">{capturedText(pieces)}</span>}
    </div>
  );
}

/** Pieces of a kind overlap. `last` is the one on top. */
const Taken = ({ piece, last }: { piece: Piece; last: boolean }) => (
  <span className={last ? 'last' : undefined}>
    <i className={`disc ${piece.color}`} lang="zh-Hans">
      {glyph(piece)}
    </i>
  </span>
);

const Robot = ({ children }: { children: ReactNode }) => (
  <>
    <path d="M12 8V5" />
    <circle className="solid" cx="12" cy="4" r="1.4" />
    <rect x="4.5" y="8" width="15" height="12" rx="3" />
    {children}
  </>
);

/** Drawn for this app. */
const PICTURES: Readonly<Record<BotId | 'user', ReactNode>> = {
  user: (
    <>
      <circle className="solid" cx="12" cy="8.5" r="4" />
      <path className="solid" d="M4.5 20c0-4.2 3.4-6 7.5-6s7.5 1.8 7.5 6z" />
    </>
  ),
  // A die.
  random: (
    <>
      <rect x="4.5" y="4.5" width="15" height="15" rx="3" />
      {[
        [8.5, 8.5],
        [15.5, 8.5],
        [12, 12],
        [8.5, 15.5],
        [15.5, 15.5],
      ].map(([x, y]) => (
        <circle key={`${x} ${y}`} className="solid" cx={x} cy={y} r="1.4" />
      ))}
    </>
  ),
  // A stack of coins.
  greedy: (
    <>
      <ellipse cx="12" cy="6.5" rx="6.5" ry="2.5" />
      {[6.5, 10.5, 14.5].map((y) => (
        <path key={y} d={`M5.5 ${y}v4c0 1.4 2.9 2.5 6.5 2.5s6.5-1.1 6.5-2.5v-4`} />
      ))}
    </>
  ),
  // The same robot, less and less friendly. The beginner is surprised by everything.
  beginner: (
    <Robot>
      <circle cx="9" cy="12.3" r="1.6" />
      <circle cx="15" cy="12.3" r="1.6" />
      <circle className="solid" cx="12" cy="16.8" r="1.3" />
    </Robot>
  ),
  easy: (
    <Robot>
      <circle className="solid" cx="9" cy="12.5" r="1.4" />
      <circle className="solid" cx="15" cy="12.5" r="1.4" />
      <path d="M8.5 15.8q3.5 2.6 7 0" />
    </Robot>
  ),
  medium: (
    <Robot>
      <circle className="solid" cx="9" cy="12.7" r="1.4" />
      <circle className="solid" cx="15" cy="12.7" r="1.4" />
      <path d="M8.5 16.6h7" />
    </Robot>
  ),
  hard: (
    <Robot>
      <path d="M7 11l3.6 1.8M17 11l-3.6 1.8" />
      <circle className="solid" cx="9" cy="13.7" r="1.2" />
      <circle className="solid" cx="15" cy="13.7" r="1.2" />
      <path d="M8.5 17.4q3.5-1.8 7 0" />
    </Robot>
  ),
  // A small network, three layers of nodes.
  'net-first': (
    <>
      <path d="M6 6.5l6 5.5-6 5.5M6 6.5l6-1.5M6 17.5l6 1.5M12 5l6 7-6 7M12 12h6M6 6.5L12 19M6 17.5L12 5" />
      {[
        [6, 6.5],
        [6, 17.5],
        [12, 5],
        [12, 12],
        [12, 19],
        [18, 12],
      ].map(([x, y]) => (
        <circle key={`${x} ${y}`} className="solid" cx={x} cy={y} r="1.9" />
      ))}
    </>
  ),
  veryhard: (
    <Robot>
      <path d="M4.5 9L3 4.5l4 3.5M19.5 9L21 4.5l-4 3.5" />
      <path d="M7 11l3.6 1.8M17 11l-3.6 1.8" />
      <circle className="solid" cx="9" cy="13.6" r="1.2" />
      <circle className="solid" cx="15" cy="13.6" r="1.2" />
      <path d="M7.8 17.6l1.4-1.4 1.4 1.4 1.4-1.4 1.4 1.4 1.4-1.4 1.4 1.4" />
    </Robot>
  ),
};
