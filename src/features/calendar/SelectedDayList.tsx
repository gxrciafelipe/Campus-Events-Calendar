import { Link } from 'react-router';
import { formatLongDate, formatTimeRange } from '../../lib/dates';
import type { DayKey } from '../../lib/dates';
import type { EventListItem } from '../events';
import { GoingMarker } from './GoingMarker';
import { orgColorClasses } from './orgColors';

interface SelectedDayListProps {
  dayKey: DayKey;
  events: readonly EventListItem[];
  goingIds: ReadonlySet<string>;
  now: Date;
}

/** The selected day's events under the grid on narrow screens. */
export function SelectedDayList({ dayKey, events, goingIds, now }: SelectedDayListProps) {
  return (
    <section aria-labelledby="selected-day-heading" className="mt-6 flex flex-col gap-2">
      <h2 id="selected-day-heading" className="text-section font-semibold">
        {formatLongDate(dayKey)}
      </h2>
      {events.length === 0 ? (
        <p className="text-body text-text-muted">Nothing scheduled for this day</p>
      ) : (
        <ul className="flex flex-col">
          {events.map((event) => {
            const cancelled = event.status === 'cancelled';
            const past = new Date(event.ends_at) < now;
            return (
              <li key={event.id}>
                <Link
                  to={`/event/${event.id}`}
                  className={[
                    'flex min-h-12 items-start gap-3 rounded-control py-2',
                    cancelled || past ? 'text-text-muted' : 'text-text',
                  ].join(' ')}
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <time
                      dateTime={event.starts_at}
                      className="text-secondary tabular-nums text-text-muted"
                    >
                      {formatTimeRange(new Date(event.starts_at), new Date(event.ends_at))}
                    </time>
                    <span
                      className={[
                        'text-body font-semibold text-balance',
                        cancelled ? 'line-through' : '',
                      ].join(' ')}
                    >
                      {event.title}
                    </span>
                    <span className="text-secondary text-text-muted">
                      <span className={orgColorClasses(event.organization.color_key).text}>
                        {event.organization.label}
                      </span>
                      {event.location ? ` · ${event.location}` : ''}
                      {cancelled ? ' · Cancelled' : ''}
                    </span>
                  </span>
                  {goingIds.has(event.id) ? <GoingMarker /> : null}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
