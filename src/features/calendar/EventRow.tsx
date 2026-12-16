import { Link } from 'react-router';
import { formatTimeRange } from '../../lib/dates';
import type { EventListItem } from '../events';
import { GoingMarker } from './GoingMarker';
import { orgColorClasses } from './orgColors';

interface EventRowProps {
  event: EventListItem;
  going: boolean;
  past: boolean;
}

/** One event in an agenda: time range, title, organization label and place, going marker at the right. */
export function EventRow({ event, going, past }: EventRowProps) {
  const cancelled = event.status === 'cancelled';
  const muted = cancelled || past;

  return (
    <Link
      to={`/event/${event.id}`}
      className={[
        'flex min-h-12 items-start gap-3 rounded-control py-2 hover:bg-bg-subtle',
        muted ? 'text-text-muted' : 'text-text',
      ].join(' ')}
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <time dateTime={event.starts_at} className="text-secondary tabular-nums text-text-muted">
          {formatTimeRange(new Date(event.starts_at), new Date(event.ends_at))}
        </time>
        <span
          className={[
            'line-clamp-2 text-body font-semibold text-balance',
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
      {going ? <GoingMarker /> : null}
    </Link>
  );
}
