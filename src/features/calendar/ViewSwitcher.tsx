import { CALENDAR_VIEWS, VIEW_LABELS } from './useCalendarRoute';
import type { CalendarView } from './useCalendarRoute';

interface ViewSwitcherProps {
  view: CalendarView;
  onChange: (view: CalendarView) => void;
}

const BASE = 'min-h-12 min-w-16 rounded-control px-4 text-body font-medium select-none';

export function ViewSwitcher({ view, onChange }: ViewSwitcherProps) {
  return (
    <div role="group" aria-label="Calendar view" className="flex gap-1">
      {CALENDAR_VIEWS.map((option) => {
        const active = option === view;
        return (
          <button
            key={option}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option)}
            className={[
              BASE,
              active
                ? 'bg-primary font-semibold text-on-primary'
                : 'bg-bg-subtle text-text hover:opacity-80',
            ].join(' ')}
          >
            {VIEW_LABELS[option]}
          </button>
        );
      })}
    </div>
  );
}
