import { BOTS } from './bots.js';
import { COACH_IDS, type Coach, type CoachView, LAST_STEP, shareOf } from './coach.js';
import { leadText } from './text.js';

interface LeadBarProps extends Pick<CoachView, 'lead' | 'old'> {
  readonly flipped: boolean;
}

/** Who is ahead: Red's share grows from Red's end of the board. */
export function LeadBar({ lead, old, flipped }: LeadBarProps) {
  const label = lead === null ? 'Who is ahead is not known yet' : leadText(lead);
  return (
    <div
      className={`lead-bar${flipped ? ' flipped' : ''}${old || lead === null ? ' old' : ''}`}
      role="img"
      aria-label={old ? `${label}, in an earlier position` : label}
    >
      <span style={{ height: `${(shareOf(lead) * 100).toFixed(1)}%` }} />
    </div>
  );
}

interface Props {
  readonly coach: Coach;
  readonly view: CoachView;
  /** Whether it is the player's turn. */
  readonly enabled: boolean;
}

/** The buttons of learning mode. What they bring up is shown in the box above and on the board. */
export function Lessons({ coach, view, enabled }: Props) {
  const more = view.tip === null || view.step < LAST_STEP;
  return (
    <div className="controls lessons">
      <button type="button" aria-disabled={!enabled || !more} onClick={() => coach.hint()}>
        Hint
      </button>
      <button
        type="button"
        className="toggle"
        aria-pressed={view.suggesting}
        aria-disabled={!enabled}
        onClick={() => coach.suggest()}
      >
        Suggest a move
      </button>
      <select
        aria-label="Who gives the hints"
        value={view.by}
        onChange={({ target }) =>
          coach.choose(COACH_IDS.find((id) => id === target.value) ?? view.by)
        }
      >
        {COACH_IDS.map((id) => (
          <option key={id} value={id}>
            {BOTS[id].name}
          </option>
        ))}
      </select>
    </div>
  );
}

export function LearningButton({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="learning-button" aria-pressed={on} onClick={onToggle}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M9 18h6M10 21h4M9 15c0-2-3-3.2-3-6.8a6 6 0 0 1 12 0c0 3.6-3 4.8-3 6.800z" />
      </svg>
      Learn
    </button>
  );
}
