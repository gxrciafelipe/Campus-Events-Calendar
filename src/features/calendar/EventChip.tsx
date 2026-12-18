import { Link } from 'react-router';
import { formatTime } from '../../lib/dates';
import type { EventListItem } from '../events';
import { GoingMarker } from './GoingMarker';
import { orgColorClasses } from '../events';

interface EventChipProps {
  event: EventListItem;
  going: boolean;
  past: boolean;
  /** Part of the grid's roving focus: only the chips of the active day are in the tab order. */
  tabbable: boolean;
}

/** One event in a month-grid day on wide screens: org dot, start time, one-line title. */
export function EventChip({ event, going, past, tabbable }: EventChipProps) {
  const cancelled = event.status === 'cancelled';
  const muted = cancelled || past;

  return (
    <Link
      to={`/event/${event.id}`}
      tabIndex={tabbable ? 0 : -1}
      className={[
        'flex min-w-0 items-center gap-1 rounded-control px-1 py-1 text-caption hover:bg-bg-subtle',
        muted ? 'text-text-muted' : 'text-text',
      ].join(' ')}
    >
      <span
        aria-hidden="true"
        className={[
          'size-(--dot-size) shrink-0 rounded-full',
          orgColorClasses(event.organization.color_key).dot,
        ].join(' ')}
      />
      <time dateTime={event.starts_at} className="shrink-0 tabular-nums">
        {formatTime(new Date(event.starts_at))}
      </time>
      <span className={['min-w-0 flex-1 truncate', cancelled ? 'line-through' : ''].join(' ')}>
        {event.title}
      </span>
      <span className="sr-only">
        {`, ${event.organization.label}`}
        {cancelled ? ', Cancelled' : ''}
      </span>
      {going ? <GoingMarker /> : null}
    </Link>
  );
}
