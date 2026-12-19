import { useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import {
  addDays,
  formatMonthTitle,
  formatWeekdayShort,
  isTodayKey,
  startOfWeekKey,
} from '../../lib/dates';
import type { DayKey, MonthGrid as MonthGridData } from '../../lib/dates';
import type { EventListItem } from '../events';
import { DayCell } from './DayCell';
import { isHighlighted } from './highlight';

interface MonthGridProps {
  grid: MonthGridData;
  eventsByDay: ReadonlyMap<DayKey, EventListItem[]>;
  goingIds: ReadonlySet<string>;
  now: Date;
  selectedKey: DayKey | null;
  compact: boolean;
  onSelect: (dayKey: DayKey) => void;
}

const NO_EVENTS: readonly EventListItem[] = [];

function clamp(key: DayKey, first: DayKey, last: DayKey): DayKey {
  return key < first ? first : key > last ? last : key;
}

/** Seven columns, Sunday first. Arrow keys move between days; Enter or Space selects. */
export function MonthGrid({
  grid,
  eventsByDay,
  goingIds,
  now,
  selectedKey,
  compact,
  onSelect,
}: MonthGridProps) {
  const cells = useRef(new Map<DayKey, HTMLDivElement>());
  const days = grid.weeks.flat();
  const firstKey = days[0]?.key ?? `${grid.monthKey}-01`;
  const lastKey = days[days.length - 1]?.key ?? firstKey;
  const fallbackKey =
    days.find((day) => isTodayKey(day.key, now) && day.inMonth)?.key ?? `${grid.monthKey}-01`;

  // Focus position is kept only while it is still in this month's grid.
  const [focusKey, setFocusKey] = useState<DayKey | null>(null);
  const activeKey =
    focusKey !== null && focusKey >= firstKey && focusKey <= lastKey
      ? focusKey
      : (selectedKey ?? fallbackKey);

  function moveTo(key: DayKey) {
    const next = clamp(key, firstKey, lastKey);
    setFocusKey(next);
    cells.current.get(next)?.focus();
  }

  function handleCellKeyDown(event: KeyboardEvent<HTMLDivElement>, key: DayKey) {
    switch (event.key) {
      case 'ArrowLeft':
        moveTo(addDays(key, -1));
        break;
      case 'ArrowRight':
        moveTo(addDays(key, 1));
        break;
      case 'ArrowUp':
        moveTo(addDays(key, -7));
        break;
      case 'ArrowDown':
        moveTo(addDays(key, 7));
        break;
      case 'Home':
        moveTo(startOfWeekKey(key));
        break;
      case 'End':
        moveTo(addDays(startOfWeekKey(key), 6));
        break;
      case 'Enter':
      case ' ':
        onSelect(key);
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  const headerDays = grid.weeks[0] ?? [];

  return (
    <div role="grid" aria-label={formatMonthTitle(grid.monthKey)} className="min-w-0">
      <div role="row" className="grid grid-cols-7">
        {headerDays.map((day) => (
          <div
            key={day.key}
            role="columnheader"
            className="py-2 text-center text-caption text-text-muted"
          >
            {formatWeekdayShort(day.key)}
          </div>
        ))}
      </div>
      {grid.weeks.map((week) => (
        <div
          key={week[0]?.key}
          role="row"
          className="grid grid-cols-7 border-s border-t border-line last:border-b"
        >
          {week.map((day) => (
            <DayCell
              key={day.key}
              dayKey={day.key}
              inMonth={day.inMonth}
              today={isTodayKey(day.key, now)}
              selected={selectedKey === day.key}
              highlighted={isHighlighted(day.key, selectedKey, now)}
              compact={compact}
              events={eventsByDay.get(day.key) ?? NO_EVENTS}
              goingIds={goingIds}
              now={now}
              active={activeKey === day.key}
              cellRef={(element) => {
                if (element) cells.current.set(day.key, element);
                else cells.current.delete(day.key);
              }}
              onSelect={onSelect}
              onCellKeyDown={handleCellKeyDown}
              onFocusCell={setFocusKey}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
