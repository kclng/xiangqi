import { describe, expect, it, vi } from 'vitest';
import {
  GameState,
  INITIAL_FEN,
  RULESET,
  type Move,
  formatFen,
  formatIccsMove,
  initialPosition,
  parseFen,
  parseIccsMove,
  parseSquare,
  randomFor,
  randomMove,
} from '@xiangqi/engine';
import { BOT_IDS } from '../src/bots.js';
import { linkTo, openLink, positionLink, readGameLink, readPositionLink } from '../src/link.js';
import { type Session, currentGame, newSession, reduce, sessionOf } from '../src/session.js';
import { sameGame } from '../src/storage.js';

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

/** A game of random moves, at most so many. */
function played(moves: number, seed = 1, start = INITIAL_FEN): GameState {
  let game = GameState.start(parseFen(start).position);
  while (!game.isOver && game.moves.length < moves) {
    game = game.applyMove(randomMove(game, randomFor(game, seed)));
  }
  return game;
}

const hashOf = (session: Session): string => new URL(linkTo(session, PAGE).url).hash;
const OPPONENT = { bot: 'veryhard', color: 'red', seed: 0xffff_ffff } as const;

describe('links to a game', () => {
  const moves = ['h2e2', 'h9g7', 'h0g2', 'i9h9', 'e2e6'];
  const few = moves.reduce(
    (game, move) => game.applyMove(parseIccsMove(move)),
    GameState.start(initialPosition()),
  );
  const against = { ...sessionOf(few, false), opponent: { bot: 'easy', color: 'black', seed: 7 } };
  const LINK = '#game=1.easy~black~7.-.0u1509150p.-.26qsm';

  it('stay the same for ever, as people keep them', () => {
    // If this fails, version 1 would mean something else: see `VERSION`.
    expect(RULESET).toBe('house-v1');
    expect(['a0', 'b0', 'a1', 'i9'].map(parseSquare)).toEqual([0, 1, 9, 89]);
    // They are in links too. New ones can come, but these never go or change.
    const ids = ['random', 'greedy', 'beginner', 'easy', 'medium', 'hard', 'veryhard', 'net-first'];
    expect(BOT_IDS).toEqual(expect.arrayContaining(ids));
    expect(linkTo(against as Session, `${PAGE}?x=1#fen=old`)).toEqual({
      url: PAGE + LINK,
      to: 'game',
    });
    const read = readGameLink(LINK)!;
    expect(currentGame(read).moves.map(formatIccsMove)).toEqual(moves);
    expect(read.opponent).toEqual(against.opponent);
  });

  it('bring back every move, the bot and the end', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const game = played(seed * 50, seed, seed % 3 === 0 ? FEN : INITIAL_FEN);
      for (const opponent of [null, OPPONENT]) {
        const session = { ...sessionOf(game, opponent !== null), opponent };
        const back = readGameLink(hashOf(session), false)!;
        expect(back).toEqual(session);
        if (game.isOver) continue;
        const resigned = reduce(session, { type: 'resign' });
        expect(readGameLink(hashOf(resigned), false)).toEqual(resigned);
      }
    }
  });

  it('can end in a draw that the players agreed on', () => {
    const session = sessionOf(few.agreeDraw(), false);
    expect(linkTo(session, PAGE).to).toBe('game');
    expect(readGameLink(hashOf(session))).toEqual(session);
  });

  it('are not for a game that they could not hold, as only another app could save it', () => {
    const from = (fen: string, plyCap: number | null = null): Session => {
      const { position } = parseFen(fen, { mode: 'permissive' });
      const start = GameState.start(position, { plyCap });
      return sessionOf(start.applyMove(start.legalMoves()[0]!), false);
    };
    expect(linkTo(from(FEN), PAGE).to).toBe('game');
    for (const session of [from(FEN, 300), from(FEN.replace('31', '10000'))]) {
      const { url, to } = linkTo(session, PAGE);
      expect(to).toBe('position');
      expect(readPositionLink(new URL(url).hash)).not.toBe(null);
    }
  });

  it('are two characters for each move', () => {
    const length = (count: number) => hashOf(newSessionOf(played(count, 3))).length;
    expect(length(100) - length(50)).toBeLessThanOrEqual(2 * 50 + 1);
    expect(length(200)).toBeLessThan(450);
  });

  it('have no characters that other apps change, and survive being escaped', () => {
    const hash = hashOf({ ...sessionOf(played(60, 2, FEN), true), opponent: OPPONENT });
    expect(hash).toMatch(/^#game=[\w./~-]+\w$/);
    const escaped = `#game=${encodeURIComponent(hash.slice(6)).replaceAll('_', '%5F')}`;
    expect(readGameLink(escaped)).toEqual(readGameLink(hash));
  });

  it('are refused if anything is missing or different', () => {
    for (let i = '#game='.length; i < LINK.length; i++) {
      expect(() => readGameLink(LINK.slice(0, i))).toThrow();
      const other = LINK[i] === '1' ? '2' : '1';
      expect(() => readGameLink(LINK.slice(0, i) + other + LINK.slice(i + 1))).toThrow();
    }
  });

  it('are refused if the rules do not allow it, even with the right checksum', () => {
    // As in the app, which has it for itself.
    const sign = (fields: string): string => {
      let hash = 0x811c9dc5;
      for (const c of fields) hash = Math.imul(hash ^ c.charCodeAt(0), 0x01000193) >>> 0;
      return `#game=${fields}.${hash.toString(36)}`;
    };
    expect(currentGame(readGameLink(sign('1.-.-.00.-'))!).moves).toHaveLength(1);
    const mate = 'R3k4/1R7/9/9/9/9/9/9/9/3K5_b_-_-_0_60';
    for (const fields of [
      '2.-.-.00.-', // a later version
      '1.-.-.zz.-', // no such move
      '1.-.-.0.-', // half a move
      '1.-.-..-', // no moves, not even `-`
      '1.-.-.00.both',
      '1.easy~red~07.-.00.-', // the same seed, written in another way
      `1.-.${INITIAL_FEN.replaceAll(' ', '_')}.00.-`,
      '1.-.-.00',
      '1.-.nonsense.00.-',
      `1.-.${mate}.00.-`, // after the end
      `1.-.${mate}.-.red`,
      '1.nobody~red~1.-.00.-',
      '1.easy~green~1.-.00.-',
      `1.easy~red~${(2 ** 32).toString(36)}.-.00.-`,
      '1.easy~red.-.00.-',
      `1.-.-.${'00'.repeat(1001)}.-`,
    ]) {
      // Refused on purpose, and not by a TypeError along the way.
      const refusal = (() => {
        try {
          readGameLink(sign(fields));
        } catch (error) {
          return error;
        }
      })();
      expect(refusal, fields).toBeInstanceOf(Error);
      expect(refusal, fields).not.toBeInstanceOf(TypeError);
    }
  });

  it('are not for a position without moves, nor for a game far too long', () => {
    expect(linkTo(newSession(), PAGE)).toEqual({
      url: positionLink(initialPosition(), PAGE),
      to: 'position',
    });
    const long = new Array<Move>(1001).fill(few.moves[0]!);
    vi.spyOn(GameState.prototype, 'moves', 'get').mockReturnValue(long);
    expect(linkTo(newSession(), PAGE).to).toBe('position');
    vi.restoreAllMocks();
  });
});

const newSessionOf = (game: GameState): Session => sessionOf(game, false);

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

  it('opens a whole game, from the side of the one who played it', () => {
    const shared = { ...sessionOf(played(30), true), opponent: OPPONENT };
    const { session } = openLink(hashOf(shared), newSession(), never);
    expect(sameGame(session, shared)).toBe(true);
    expect(session.flipped).toBe(true);
    expect(session.states).toHaveLength(31);
  });

  it('does not ask when it is the same game', () => {
    expect(openLink(hashOf(playing), playing, never)).toEqual({ session: playing, notice: null });
  });

  it('does not ask when the game is over', () => {
    const over = reduce(playing, { type: 'resign' });
    expect(openLink(HASH, over, never).session.states).toHaveLength(1);
  });

  it('keeps the current game when there is no link or it is broken', () => {
    expect(openLink('', playing, never)).toEqual({ session: playing, notice: null });
    const broken = openLink('#fen=nonsense', playing, never);
    expect(broken.session).toBe(playing);
    expect(broken.notice).toContain('does not work');
  });
});
