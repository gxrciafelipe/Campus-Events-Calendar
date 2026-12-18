import type { EventListItem } from '../events';
import { orgColorClasses } from '../events';

const MAX_DOTS = 3;

interface DayDotsProps {
  events: readonly EventListItem[];
}

/** Up to three organization dots, then "+n", for a month-grid day on narrow screens. Decorative: the cell's name carries the count. */
export function DayDots({ events }: DayDotsProps) {
  if (events.length === 0) return null;
  const extra = events.length - MAX_DOTS;

  return (
    <span aria-hidden="true" className="flex items-center justify-center gap-1">
      {events.slice(0, MAX_DOTS).map((event) => (
        <span
          key={event.id}
          className={[
            'size-(--dot-size) rounded-full',
            orgColorClasses(event.organization.color_key).dot,
          ].join(' ')}
        />
      ))}
      {extra > 0 ? (
        <span className="text-caption tabular-nums text-text-muted">{`+${extra}`}</span>
      ) : null}
    </span>
  );
}
