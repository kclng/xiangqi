import { describe, expect, it } from 'vitest';
import {
  GameState,
  INITIAL_FEN,
  formatFen,
  initialPosition,
  parseFen,
  parseSquare,
} from '@xiangqi/engine';
import { openLink, positionLink, readPositionLink } from '../src/link.js';
import { type Session, currentGame, newSession, reduce } from '../src/session.js';

const PAGE = 'https://example.org/xiangqi/';
const FEN = '5k3/9/9/9/9/9/9/9/9/3K4R b - - 7 31';
/** Red soldier on a square it can never reach: playable, but not strictly valid. */
const UNREACHABLE = '#fen=5k3/9/9/9/9/9/9/P8/9/RRR1K4_w_-_-_0_1';
const HASH = '#fen=5k3/9/9/9/9/9/9/9/9/3K4R_b_-_-_7_31';

const read = (hash: string): string | null => {
  const position = readPositionLink(hash);
  return position && formatFen(position);
};

describe('position links', () => {
  it('put the FEN after the page address, without spaces', () => {
    expect(positionLink(parseFen(FEN).position, PAGE)).toBe(PAGE + HASH);
    expect(positionLink(parseFen(FEN).position, `${PAGE}?x=1#fen=old`)).toBe(PAGE + HASH);
  });

  it('read back as the same position', () => {
    for (const fen of [FEN, INITIAL_FEN]) {
      const link = positionLink(parseFen(fen).position, PAGE);
      expect(read(new URL(link).hash)).toBe(fen);
    }
  });

  it('survive the ways other apps escape them', () => {
    expect(read(`#fen=${encodeURIComponent(FEN)}`)).toBe(FEN);
    expect(read(`#fen=${FEN.replaceAll(' ', '+')}`)).toBe(FEN);
    expect(read(HASH.replaceAll('/', '%2F').replaceAll('_', '%5F'))).toBe(FEN);
  });

  it('are told apart from other hashes', () => {
    expect(read('')).toBe(null);
    expect(read('#')).toBe(null);
    expect(read('#top')).toBe(null);
  });

  it.each(['#fen=', '#fen=nonsense', '#fen=%E0%A4%A', `${HASH.slice(0, -2)}10000`, UNREACHABLE])(
    'throw when broken: %s',
    (hash) => {
      expect(() => readPositionLink(hash)).toThrow();
    },
  );
});

it('a very long link is refused at once', () => {
  const start = performance.now();
  expect(() => readPositionLink(`#fen=x${'_'.repeat(200_000)}x`)).toThrow('too long');
  expect(performance.now() - start).toBeLessThan(1000);
});

describe('openLink', () => {
  const never = (): boolean => {
    throw new Error('should not ask');
  };
  const playing = ['h2', 'e2'].reduce<Session>(
    (s, name) => reduce(s, { type: 'tap', square: parseSquare(name) }),
    newSession(GameState.start(initialPosition()), true),
  );

  it('opens the position as a new game, keeping the side at the bottom', () => {
    const { session, notice } = openLink(HASH, newSession(undefined, true), never);
    expect(formatFen(currentGame(session).position)).toBe(FEN);
    expect(session.states).toHaveLength(1);
    expect(session.flipped).toBe(true);
    expect(notice).toBe(null);
  });

  it('asks before replacing a game in progress', () => {
    const asked: string[] = [];
    const answer = (value: boolean) => (question: string) => {
      asked.push(question);
      return value;
    };
    expect(openLink(HASH, playing, answer(false))).toEqual({
      session: playing,
      notice: 'Kept your game. The link was not opened.',
    });
    const { session } = openLink(HASH, playing, answer(true));
    expect(formatFen(currentGame(session).position)).toBe(FEN);
    expect(asked).toHaveLength(2);
  });

  it('does not ask when the game is over', () => {
    const over = reduce(playing, { type: 'resign', color: 'red' });
    expect(openLink(HASH, over, never).session.states).toHaveLength(1);
  });

  it('keeps the current game when there is no link or it is broken', () => {
    expect(openLink('', playing, never)).toEqual({ session: playing, notice: null });
    const broken = openLink('#fen=nonsense', playing, never);
    expect(broken.session).toBe(playing);
    expect(broken.notice).toContain('valid position');
  });
});
