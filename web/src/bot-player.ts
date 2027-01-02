/**
 * Plays the bot's side: watches the game on screen, asks the bot whenever it is to move,
 * and stops it as soon as its answer is no longer wanted. No React and no DOM here.
 */

import type { GameState } from '@xiangqi/engine';
import { type ChooseMove, LIMIT_MS, OfflineError, nextId } from './bots.js';
import type { Controller } from './controller.js';
import { botToMove, currentGame } from './session.js';

export interface BotView {
  /**
   * `loading`: it has to download something first. `offline`: that download failed, and
   * `failed` is any other problem. After both, the player can try again.
   */
  readonly state: 'waiting' | 'loading' | 'thinking' | 'failed' | 'offline';
  /** How long the bot thought about its last move, if that is still on the board. */
  readonly tookMs: number | null;
}

/** Whether it stopped, and waits for the player to try again. */
export const stopped = (state: BotView['state']): boolean =>
  state === 'failed' || state === 'offline';

/** At least this long between two moves, or the bot's would be hard to see. */
const PAUSE_MS = 400;

export class BotPlayer {
  readonly #controller: Controller;
  readonly #chooseMove: ChooseMove;
  readonly #listeners = new Set<() => void>();
  #view: BotView = { state: 'waiting', tookMs: null };
  /** The game the bot is to move in, or null. */
  #game: GameState | null = null;
  /** The state after the bot's last move. */
  #reply: GameState | null = null;
  #abort = new AbortController();

  constructor(controller: Controller, chooseMove: ChooseMove) {
    this.#controller = controller;
    this.#chooseMove = chooseMove;
    controller.subscribe(() => this.#look());
    this.#look();
  }

  readonly view = (): BotView => this.#view;
  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Ask again after a failure. */
  retry(): void {
    if (stopped(this.#view.state) && this.#game) void this.#play(this.#game);
  }

  #look(): void {
    const { session } = this.#controller.view();
    const game = botToMove(session) ? currentGame(session) : null;
    const tookMs = session.states.some((state) => state === this.#reply) ? this.#view.tookMs : null;
    if (game === this.#game) {
      if (tookMs !== this.#view.tookMs) this.#show(this.#view.state, tookMs);
      return;
    }
    this.#abort.abort();
    this.#game = game;
    if (game) void this.#play(game);
    else this.#show('waiting', tookMs);
  }

  async #play(game: GameState): Promise<void> {
    const { opponent } = this.#controller.view().session;
    if (!opponent) return;
    this.#abort = new AbortController();
    const { signal } = this.#abort;
    this.#show('thinking', null);
    try {
      const { bot, seed } = opponent;
      const pause = new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
      const onLoading = (): void => {
        if (!signal.aborted) this.#show('loading', null);
      };
      const request = { id: nextId(), bot, game, seed, limitMs: LIMIT_MS, onLoading };
      const { move, tookMs = null } = await this.#chooseMove(request, signal);
      await pause;
      if (signal.aborted) return;
      const next = game.applyMove(move); // throws if the move is illegal
      this.#reply = next;
      this.#view = { state: 'waiting', tookMs }; // shown together with the move
      this.#controller.dispatch({ type: 'reply', to: game, next });
    } catch (error) {
      if (!signal.aborted) this.#show(error instanceof OfflineError ? 'offline' : 'failed', null);
    }
  }

  #show(state: BotView['state'], tookMs: number | null): void {
    this.#view = { state, tookMs };
    for (const listener of this.#listeners) listener();
  }
}
