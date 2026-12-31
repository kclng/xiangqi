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

  it('stop counting moves at the limit, so the app never refuses its own links', () => {
    const at = (n: number) => parseFen(FEN.replace('31', String(n))).position;
    for (const n of [9999, 10_000, 999_999]) {
      expect(read(new URL(positionLink(at(n), PAGE)).hash)).toBe(FEN.replace('31', '9999'));
    }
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

  it.each([
    ['nothing', '#fen='],
    ['nonsense', '#fen=nonsense'],
    ['a broken escape', '#fen=%E0%A4%A'],
    ['a move number over the limit', `${HASH.slice(0, -2)}10000`],
    ['a soldier where none can be', UNREACHABLE],
    ['the board only, as in a link cut short', HASH.slice(0, HASH.indexOf('_'))],
    ['no move numbers', HASH.slice(0, HASH.indexOf('_') + 2)],
    ['another name for the side', HASH.replace('_b_', '_r_')],
    ['doubled spaces', HASH.replace('_b_', '__b_')],
  ])('throw when broken: %s', (_, hash) => {
    expect(() => readPositionLink(hash)).toThrow();
  });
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

  it('opens a position that is already checkmate as a finished game', () => {
    const { session } = openLink('#fen=R3k4/1R7/9/9/9/9/9/9/9/3K5_b_-_-_0_60', playing, () => true);
    expect(currentGame(session).status).toEqual({ result: 'red_win', reason: 'checkmate' });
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
