/**
 * Learning mode: follows the game on screen, says who is ahead, and gives hints when asked.
 * Off unless the player turns it on. No React and no DOM here.
 */

import { type GameState, isForced } from '@xiangqi/engine';
import { earlier, leadOf } from './analysis.js';
import { type AnalystId, type ChooseMove, askScore } from './bots.js';
import type { Controller } from './controller.js';
import { botToMove, currentGame } from './session.js';
import type { Store } from './storage.js';
import { type Tip, explain } from './tips.js';

export const LEARNING_KEY = 'xiangqi.learning';

/** The bots that can give hints. Weaker ones would teach mistakes. They play their best here. */
const THINKERS = {
  medium: 'analyst',
  hard: 'analyst-deep',
  veryhard: 'analyst-deepest',
} as const satisfies Record<string, AnalystId>;
export type CoachId = keyof typeof THINKERS;
export const COACH_IDS = Object.keys(THINKERS) as readonly CoachId[];
/** Always the same for the bar, so that it does not jump when the player changes the coach. */
const FOR_THE_BAR: AnalystId = THINKERS.hard;

/** An idea, then the reason, then which piece. */
export const LAST_STEP = 3;

export interface CoachView {
  readonly on: boolean;
  readonly by: CoachId;
  /** How far Red is ahead, as in `Ply`. Null if nothing is known yet. */
  readonly lead: number | null;
  /**
   * Whether `lead` is of an earlier position: the new one is still being looked at, or time
   * ran out before it was seen as deeply as the others.
   */
  readonly old: boolean;
  /** How much of a hint has been asked for, from 0 to `LAST_STEP`. */
  readonly step: number;
  /** Whether to show the move itself. */
  readonly suggesting: boolean;
  /** Null until a hint or the move has been asked for and found. */
  readonly tip: Tip | null;
  readonly failed: boolean;
}

type Answer = Awaited<ReturnType<typeof askScore>>;

const NOTHING_ASKED = { step: 0, suggesting: false, tip: null, failed: false } as const;

export class Coach {
  readonly #controller: Controller;
  readonly #chooseMove: ChooseMove;
  readonly #store: Store | null;
  readonly #listeners = new Set<() => void>();
  #view: CoachView;
  /** The game being looked at, or null when off. */
  #game: GameState | null = null;
  /** Kept, so that undo and redo need no new search. */
  readonly #answers = new WeakMap<GameState, Map<AnalystId, Answer>>();
  #abort = new AbortController();
  #working = false;

  constructor(controller: Controller, chooseMove: ChooseMove, store: Store | null) {
    this.#controller = controller;
    this.#chooseMove = chooseMove;
    this.#store = store;
    this.#view = { ...readChoice(store), lead: null, old: false, ...NOTHING_ASKED };
    controller.subscribe(() => this.#look());
    this.#look();
  }

  readonly view = (): CoachView => this.#view;
  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  toggle(): void {
    this.#choose({ on: !this.#view.on });
  }

  /** Who gives the hints. Starts again with the first one. */
  choose(by: CoachId): void {
    this.#choose({ by });
  }

  /** The next part of the hint. */
  hint(): void {
    const { step, tip } = this.#view;
    if (!this.#mayAsk() || (step > 0 && !tip && !this.#view.failed)) return;
    this.#show({ step: tip ? Math.min(step + 1, LAST_STEP) : 1, suggesting: false, failed: false });
    void this.#work();
  }

  /** Show the move, or hide it again. */
  suggest(): void {
    if (!this.#mayAsk()) return;
    this.#show({ suggesting: this.#view.failed || !this.#view.suggesting, failed: false });
    void this.#work();
  }

  /** Only for the player's own turn. */
  #mayAsk(): boolean {
    return this.#game !== null && !this.#game.isOver && !botToMove(this.#controller.view().session);
  }

  #choose(choice: Partial<Pick<CoachView, 'on' | 'by'>>): void {
    const { on, by } = { ...this.#view, ...choice };
    try {
      this.#store?.setItem(LEARNING_KEY, JSON.stringify({ on, by }));
    } catch {
      // Then it is only for as long as the page is open.
    }
    this.#view = { ...this.#view, on, by, ...NOTHING_ASKED };
    this.#game = null;
    this.#abort.abort();
    this.#tell();
    this.#look();
  }

  #look(): void {
    const game = this.#view.on ? currentGame(this.#controller.view().session) : null;
    if (game === this.#game) return;
    this.#game = game;
    this.#abort.abort();
    this.#show(NOTHING_ASKED);
    if (game) void this.#work();
  }

  /** Answers what is open, one question after the other, until there is none. */
  async #work(): Promise<void> {
    const game = this.#game;
    if (!game || (this.#working && !this.#abort.signal.aborted)) return;
    this.#working = true;
    this.#abort = new AbortController();
    const { signal } = this.#abort;
    try {
      for (;;) {
        this.#show(this.#known(game));
        const [about, bot] = this.#next(game);
        if (!bot) break;
        const answer = await askScore(this.#chooseMove, bot, about, signal);
        const answers = this.#answers.get(about) ?? new Map<AnalystId, Answer>();
        this.#answers.set(about, answers.set(bot, answer));
      }
    } catch {
      if (!signal.aborted) this.#show({ failed: true });
    }
    if (!signal.aborted) this.#working = false;
  }

  /** What to ask next: first who is ahead, then for the hint, if the player wants one. */
  #next(game: GameState): readonly [GameState, AnalystId | null] {
    const ahead = afterOnlyMoves(game);
    if (!ahead.isOver && !this.#answers.get(ahead)?.has(FOR_THE_BAR)) return [ahead, FOR_THE_BAR];
    const wanted = this.#view.step > 0 || this.#view.suggesting;
    return [game, wanted && !this.#view.tip ? THINKERS[this.#view.by] : null];
  }

  #known(game: GameState): Partial<CoachView> {
    const ahead = afterOnlyMoves(game);
    const found = this.#answers.get(ahead)?.get(FOR_THE_BAR);
    // Less deep, it could say something else than the bar did a move ago.
    const lead = leadOf(ahead, found?.cut ? null : found?.score);
    const { step, suggesting, by, tip } = this.#view;
    const answer = this.#answers.get(game)?.get(THINKERS[by]);
    const wanted = step > 0 || suggesting;
    return {
      ...(lead === null
        ? { old: this.#view.lead !== null }
        : { lead: earlier(lead, ahead.moves.length - game.moves.length), old: false }),
      tip: tip ?? (wanted && answer ? explain(game, answer.move, answer.score, answer.cut) : null),
    };
  }

  #show(change: Partial<CoachView>): void {
    const old = this.#view;
    const view = { ...old, ...change };
    if ((Object.keys(view) as (keyof CoachView)[]).every((key) => view[key] === old[key])) return;
    this.#view = view;
    this.#tell();
  }

  #tell(): void {
    for (const listener of this.#listeners) listener();
  }
}

/** With only one legal move, the search does not look far, so look at what comes after it. */
function afterOnlyMoves(game: GameState): GameState {
  const known = ahead.get(game);
  if (known) return known;
  const moves = game.legalMoves();
  const found = moves.length === 1 ? afterOnlyMoves(game.applyMove(moves[0]!)) : game;
  ahead.set(game, found);
  return found;
}
/** So that the same game always leads to the same object, whose score is remembered. */
const ahead = new WeakMap<GameState, GameState>();

/** Red's share of the bar, from 0 to 1. Close games take up most of it. */
export function shareOf(lead: number | null): number {
  if (lead === null) return 0.5;
  // Short of full, so that only a win for certain fills the bar.
  if (!isForced(lead)) return 0.03 + 0.94 / (1 + Math.exp(-lead / 400));
  return lead > 0 ? 1 : 0;
}

function readChoice(store: Store | null): Pick<CoachView, 'on' | 'by'> {
  try {
    const saved = JSON.parse(store?.getItem(LEARNING_KEY) ?? '{}') as Partial<
      Record<'on' | 'by', unknown>
    >;
    return { on: saved.on === true, by: COACH_IDS.find((id) => id === saved.by) ?? 'hard' };
  } catch {
    return { on: false, by: 'hard' };
  }
}
