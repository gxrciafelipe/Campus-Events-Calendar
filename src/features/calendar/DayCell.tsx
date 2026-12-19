import type { KeyboardEvent, MouseEvent, Ref } from 'react';
import { Link } from 'react-router';
import { dayOfMonth, formatDayLabel } from '../../lib/dates';
import type { DayKey } from '../../lib/dates';
import type { EventListItem } from '../events';
import { DayDots } from './DayDots';
import { EventChip } from './EventChip';

const MAX_CHIPS = 3;

interface DayCellProps {
  dayKey: DayKey;
  inMonth: boolean;
  today: boolean;
  selected: boolean;
  /** Tinted: the selected day, or today when no day is selected. */
  highlighted: boolean;
  /** Narrow screens: dots instead of chips, and no links inside the cell. */
  compact: boolean;
  events: readonly EventListItem[];
  goingIds: ReadonlySet<string>;
  now: Date;
  /** The one cell in the grid's tab order (roving focus). */
  active: boolean;
  cellRef: Ref<HTMLDivElement>;
  onSelect: (dayKey: DayKey) => void;
  onFocusCell: (dayKey: DayKey) => void;
  onCellKeyDown: (event: KeyboardEvent<HTMLDivElement>, dayKey: DayKey) => void;
}

function countText(count: number): string {
  if (count === 0) return 'no events';
  return count === 1 ? '1 event' : `${count} events`;
}

export function DayCell({
  dayKey,
  inMonth,
  today,
  selected,
  highlighted,
  compact,
  events,
  goingIds,
  now,
  active,
  cellRef,
  onSelect,
  onFocusCell,
  onCellKeyDown,
}: DayCellProps) {
  const extra = events.length - MAX_CHIPS;

  function handleClick(event: MouseEvent<HTMLDivElement>) {
    // Links inside the cell navigate on their own.
    if (event.target instanceof Element && event.target.closest('a')) return;
    onSelect(dayKey);
  }

  return (
    <div
      ref={cellRef}
      role="gridcell"
      data-day={dayKey}
      aria-label={`${formatDayLabel(dayKey)}, ${countText(events.length)}`}
      aria-current={today ? 'date' : undefined}
      aria-selected={selected}
      tabIndex={active ? 0 : -1}
      onClick={handleClick}
      onKeyDown={(event) => {
        // Keys pressed on a link inside the cell belong to the link.
        if (event.target === event.currentTarget) onCellKeyDown(event, dayKey);
      }}
      onFocus={(event) => {
        if (event.target === event.currentTarget) onFocusCell(dayKey);
      }}
      className={[
        'flex min-h-12 min-w-0 flex-col gap-1 border-e border-line p-1 -outline-offset-2 md:p-2',
        highlighted ? 'bg-tint' : '',
      ].join(' ')}
    >
      <span
        aria-hidden="true"
        className={[
          'inline-flex h-6 w-6 items-center justify-center self-center rounded-full text-secondary tabular-nums md:self-start',
          today
            ? 'bg-primary font-medium text-on-primary'
            : inMonth
              ? 'text-text'
              : 'text-text-muted',
        ].join(' ')}
      >
        {dayOfMonth(dayKey)}
      </span>
      {compact ? (
        <DayDots events={events} />
      ) : (
        <>
          {events.slice(0, MAX_CHIPS).map((event) => (
            <EventChip
              key={event.id}
              event={event}
              going={goingIds.has(event.id)}
              past={new Date(event.ends_at) < now}
              tabbable={active}
            />
          ))}
          {extra > 0 ? (
            <Link
              to={`/day/${dayKey}`}
              tabIndex={active ? 0 : -1}
              aria-label={`${extra} more ${extra === 1 ? 'event' : 'events'} on ${formatDayLabel(dayKey)}`}
              className="rounded-control px-1 py-1 text-caption tabular-nums text-text-muted hover:bg-bg-subtle"
            >
              {`+${extra}`}
            </Link>
          ) : null}
        </>
      )}
    </div>
  );
}
