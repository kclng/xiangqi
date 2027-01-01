import { type FormEvent, useEffect, useRef, useState } from 'react';
import { type Color, opposite } from '@xiangqi/engine';
import { BOTS, BOT_IDS, type BotId } from './bots.js';
import { type Opponent, type Session, currentGame } from './session.js';
import { colorName, ratingText } from './text.js';

const PERSON = {
  name: 'Person',
  about: 'The two of you take turns on this device.',
  quip: 'Unpredictable. May need snacks.',
};

interface Props {
  /** The game this one would replace. Its settings are chosen to begin with. */
  readonly session: Session;
  readonly onStart: (opponent: Opponent | null) => void;
  readonly onClose: () => void;
}

/** Asks who to play against. Also the question before leaving a game in progress. */
export function NewGame({ session, onStart, onClose }: Props) {
  const { opponent } = session;
  const played = session.states.length > 1;
  // Suggest a bot, unless two people have just been playing.
  const [bot, setBot] = useState<BotId | null>(opponent?.bot ?? (played ? null : 'medium'));
  const [color, setColor] = useState<Color>(opponent ? opposite(opponent.color) : 'red');
  const chosen = bot ? BOTS[bot] : PERSON;
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    // It would focus the first bot rather than the chosen one.
    dialog.current?.querySelector<HTMLElement>('input:checked')?.focus();
  }, []);

  const start = (event: FormEvent): void => {
    // Close first, as starting removes this dialog.
    event.preventDefault();
    dialog.current?.close();
    if (bot === null) return onStart(null);
    const [seed] = crypto.getRandomValues(new Uint32Array(1));
    onStart({ bot, color: opposite(color), seed: seed! });
  };

  return (
    // Closing goes through the dialog's own close(), which gives the focus back.
    <dialog className="new" ref={dialog} onClose={onClose} aria-labelledby="new-title">
      <form onSubmit={start}>
        <h2 id="new-title">New game</h2>
        {played && !currentGame(session).isOver && <p>This ends the game you are playing.</p>}
        <fieldset>
          <legend>
            Play against <i className="rating">(rating)</i>
          </legend>
          <div className="bots">
            {[null, ...BOT_IDS].map((id) => (
              <label key={id}>
                <input type="radio" name="bot" checked={bot === id} onChange={() => setBot(id)} />
                <span>
                  {(id ? BOTS[id] : PERSON).name}
                  {id && BOTS[id].rating !== null && (
                    <i className="rating"> ({ratingText(BOTS[id].rating)})</i>
                  )}
                </span>
              </label>
            ))}
          </div>
          {/* All of them in one place, one visible: nothing moves when the choice changes. */}
          <div className="abouts" aria-hidden="true">
            {[PERSON, ...BOT_IDS.map((id) => BOTS[id])].map((one) => (
              <div key={one.name} className={one === chosen ? 'about chosen' : 'about'}>
                <p>{one.about}</p>
                <p>
                  <em>{one.quip}</em>
                </p>
              </div>
            ))}
          </div>
          <p className="unseen" role="status">
            {chosen.name}: {chosen.about} {chosen.quip}
          </p>
        </fieldset>
        <fieldset className="colors" disabled={bot === null}>
          <legend>You play</legend>
          {(['red', 'black'] as const).map((side) => (
            <label key={side}>
              <input
                type="radio"
                name="color"
                checked={color === side}
                onChange={() => setColor(side)}
              />
              <span>{colorName(side)}</span>
              {side === 'red' && <small>first</small>}
            </label>
          ))}
        </fieldset>
        <div className="answers">
          <button type="button" onClick={() => dialog.current?.close()}>
            Cancel
          </button>
          <button type="submit" className="go">
            Start
          </button>
        </div>
      </form>
    </dialog>
  );
}
