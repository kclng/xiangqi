/**
 * Looks back at a finished game: scores every position in it, and finds the moves that
 * cost the most. No React and no DOM here.
 */

import { type Color, type GameState, type Move, WIN_SCORE, isForced } from '@xiangqi/engine';
import { type ChooseMove, LIMIT_MS, type MoveResult, type Thinker, nextId } from './bots.js';
import type { Controller } from './controller.js';
import { currentGame, type Session } from './session.js';

/** Leads beyond this, in hundredths of a soldier, all count the same: the game is decided. */
export const DECIDED = 1000;
/** A move that costs at least this much is poor, and from `BLUNDER` on a blunder. */
const POOR = 100;
const BLUNDER = 200;
/** How many mistakes to mark for each side. */
const MARKED = 3;

/** What is known of the position after `i` moves, and of the move that led to it. */
export interface Ply {
  /**
   * How far Red is ahead, in hundredths of a soldier, or a forced win or loss as in
   * `SearchResult`. Null while unknown. A game that is over by the rules has its result.
   */
  readonly lead: number | null;
  /** How good the move was. Null while unknown, or if it cannot be told. */
  readonly rating: Rating | null;
  /** What it gave away, in hundredths of a soldier: 0 or more, and null without a rating. */
  readonly loss: number | null;
  /** For a poor move or a blunder. */
  readonly mistake: Mistake | null;
  /** Whether the move deserves a closer look before it is judged. */
  readonly doubt: boolean;
}

/** Strong is the move the computer would play, or one as good. */
export type Rating = 'strong' | 'standard' | 'poor' | 'blunder';

export interface Mistake {
  /** How much worse the move is than the best one, in hundredths of a soldier. */
  readonly cost: number;
  /** The same, with leads beyond `DECIDED` counted as that. Decides what is a mistake. */
  readonly weight: number;
  readonly better: Move;
  /** It gave up a forced win, allowed one to the other side, or lost on the spot. */
  readonly missedWin: boolean;
  readonly allowedWin: boolean;
  readonly lost: boolean;
  /** One of the worst blunders of its side. */
  readonly marked: boolean;
}

/** The part of the bot's answer that is used here. */
export type Found = Pick<MoveResult, 'move' | 'score' | 'shallow' | 'cut'>;

/** The game after 0, 1, 2, ... moves. Leaves out the resignation, which moves nothing. */
export function positionsOf({ states }: Session): readonly GameState[] {
  return states.slice(0, states.at(-1)!.moves.length + 1);
}

/** How far the side to move is ahead: as far as the search looks, and one move less far. */
interface Scores {
  readonly deep: number;
  readonly shallow: number;
  /** Time ran out, so the search did not see as far as it should. */
  readonly cut: boolean;
}

const clamp = (score: number): number => Math.max(-DECIDED, Math.min(DECIDED, score));

/** The same score, one move earlier and for the other side. */
const before = (score: number): number => (isForced(score) ? Math.sign(score) - score : 0 - score);

/** What is known of `game`, for the side to move, given the same for the position after it. */
function scoresOf(game: GameState, answer: Found | null, after: Scores | null): Scores | null {
  if (game.isOver) {
    const score = resultFor(game, game.position.sideToMove);
    return { deep: score, shallow: score, cut: false };
  }
  // The search does not look far when there is no choice. The next position knows more.
  if (after && game.legalMoves().length === 1) {
    return { ...after, deep: before(after.deep), shallow: before(after.shallow) };
  }
  if (answer?.score === undefined) return null;
  const { score, shallow = score, cut = false } = answer;
  return { deep: score, shallow, cut };
}

/**
 * `found[i]` is what the search says about `positions[i]`, for the side to move there, and
 * `closer[i]` the same from looking one move further, for the moves in doubt.
 */
export function judge(
  positions: readonly GameState[],
  found: readonly (Found | null)[],
  closer: readonly (Found | null)[] = [],
): readonly Ply[] {
  const scores: (Scores | null)[] = [];
  for (let i = positions.length - 1; i >= 0; i--) {
    scores[i] = scoresOf(positions[i]!, found[i] ?? null, scores[i + 1] ?? null);
  }
  const plies = positions.map(({ position }, i): Ply => {
    const deep = scores[i]?.deep ?? null;
    const lead = deep !== null && position.sideToMove === 'black' ? 0 - deep : deep;
    return { lead, ...judgeMove(i) };
  });
  return markWorst(positions, plies);

  /** The move that led to `positions[i]`. */
  function judgeMove(i: number): Omit<Ply, 'lead'> {
    const [best, after, answer] = [scores[i - 1], scores[i], found[i - 1]];
    const played = positions[i]!.moves[i - 1];
    const unknown = { rating: null, loss: null, mistake: null, doubt: false };
    if (!best || !after || !answer || !played) return unknown;
    // Not seen equally far, so any difference proves nothing.
    if (best.cut || after.cut) return unknown;
    const seen = before(after.deep);
    // The search of the best move saw the played one just as far as `shallow` does, so these
    // two compare fairly. If a further look likes the move better, believe that.
    const fair = before(after.shallow);
    const first = rate(played, answer, best.deep, Math.max(seen, fair));
    if (first.rating === 'blunder') return { ...first, doubt: false };
    // The score fell, but only on a further look: was there a better move, or was the harm
    // done before? That takes a search of all moves that sees as far.
    if (clamp(best.deep) - clamp(seen) >= BLUNDER) {
      const second = closer[i - 1];
      if (second?.score === undefined) return { ...unknown, doubt: true };
      if (second.cut) return unknown;
      return { ...rate(played, second, second.score, seen), doubt: false };
    }
    // The only move there was deserves no praise, nor does one that looks good only later.
    const strong =
      positions[i - 1]!.legalMoves().length > 1 &&
      (isSame(played, answer.move) || fair >= best.deep);
    const rating = first.rating === 'strong' && !strong ? 'standard' : first.rating;
    return { ...first, rating, doubt: false };
  }
}

const isSame = (a: Move, b: Move): boolean => a.from === b.from && a.to === b.to;

/** Compares the score of the best move with the one after the move played. */
function rate(
  played: Move,
  { move }: Found,
  best: number,
  after: number,
): { readonly rating: Rating; readonly loss: number; readonly mistake: Mistake | null } {
  const weight = clamp(best) - clamp(after);
  if (isSame(played, move) || best <= after) return { rating: 'strong', loss: 0, mistake: null };
  if (weight < POOR) return { rating: 'standard', loss: weight, mistake: null };
  const mistake = {
    cost: best - after,
    weight,
    better: move,
    missedWin: isForced(best) && best > 0,
    allowedWin: isForced(after) && after < 0,
    lost: after === before(WIN_SCORE),
    marked: false,
  };
  return { rating: weight < BLUNDER ? 'poor' : 'blunder', loss: mistake.cost, mistake };
}

function resultFor({ result }: GameState, side: Color): number {
  if (result === 'draw') return 0;
  return (result === 'red_win') === (side === 'red') ? WIN_SCORE : -WIN_SCORE;
}

function markWorst(positions: readonly GameState[], plies: readonly Ply[]): readonly Ply[] {
  const marked = new Set<Ply>();
  for (const side of ['red', 'black'] as const) {
    plies
      .filter(
        (ply, i) => ply.rating === 'blunder' && positions[i - 1]!.position.sideToMove === side,
      )
      .sort((a, b) => b.mistake!.weight - a.mistake!.weight)
      .slice(0, MARKED)
      .forEach((ply) => marked.add(ply));
  }
  return plies.map((ply) =>
    ply.mistake && marked.has(ply) ? { ...ply, mistake: { ...ply.mistake, marked: true } } : ply,
  );
}

export interface AnalysisView {
  readonly state: 'working' | 'done' | 'failed';
  readonly positions: readonly GameState[];
  readonly plies: readonly Ply[];
}

/** Runs an analysis on request, and drops it as soon as another game is on screen. */
export class Analyst {
  readonly #controller: Controller;
  readonly #chooseMove: ChooseMove;
  readonly #listeners = new Set<() => void>();
  #view: AnalysisView | null = null;
  #game: GameState | null = null;
  #found: (Found | null)[] = [];
  #closer: (Found | null)[] = [];
  #abort = new AbortController();

  constructor(controller: Controller, chooseMove: ChooseMove) {
    this.#controller = controller;
    this.#chooseMove = chooseMove;
    controller.subscribe(() => {
      if (this.#game && this.#game !== currentGame(controller.view().session)) this.stop();
    });
  }

  /** Null when there is no analysis on screen. */
  readonly view = (): AnalysisView | null => this.#view;
  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Only for a game that is over: during a game it would be a hint. */
  start(): void {
    const { session } = this.#controller.view();
    const game = currentGame(session);
    if (!game.isOver || game.moves.length === 0 || this.#view) return;
    const positions = positionsOf(session);
    // Coming back to the same game, keep what is known.
    if (game !== this.#game) {
      this.#found = positions.map(() => null);
      this.#closer = positions.map(() => null);
    }
    this.#game = game;
    void this.#work(positions);
  }

  /** Go on after a failure. */
  retry(): void {
    if (this.#view?.state === 'failed') void this.#work(this.#view.positions);
  }

  stop(): void {
    this.#abort.abort();
    if (!this.#view) return;
    this.#view = null;
    this.#tell();
  }

  async #work(positions: readonly GameState[]): Promise<void> {
    this.#abort = new AbortController();
    const { signal } = this.#abort;
    const ask = async (bot: Thinker, i: number, into: (Found | null)[]): Promise<void> => {
      const request = { id: nextId(), bot, game: positions[i]!, seed: 0, limitMs: LIMIT_MS };
      const answer = await this.#chooseMove(request, signal);
      signal.throwIfAborted();
      // The move played when time runs out comes without a score.
      if (answer.score === undefined) throw new Error('no score');
      into[i] = answer;
      this.#show('working', positions);
    };
    const found = this.#found;
    this.#show('working', positions);
    try {
      // From the end, where the player is looking. Each move is judged by what came after.
      for (let i = positions.length - 1; i >= 0; i--) {
        const game = positions[i]!;
        if (found[i] || game.isOver) continue;
        // With only one move, the score is that of the next position.
        if (i < positions.length - 1 && game.legalMoves().length === 1) continue;
        await ask('analyst', i, found);
      }
      for (let i = positions.length - 1; i > 0; i--) {
        if (this.#view?.plies[i]!.doubt) await ask('analyst-closer', i - 1, this.#closer);
      }
      this.#show('done', positions);
    } catch {
      if (!signal.aborted) this.#show('failed', positions);
    }
  }

  #show(state: AnalysisView['state'], positions: readonly GameState[]): void {
    this.#view = { state, positions, plies: judge(positions, this.#found, this.#closer) };
    this.#tell();
  }

  #tell(): void {
    for (const listener of this.#listeners) listener();
  }
}
