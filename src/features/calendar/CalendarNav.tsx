import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useNavigate } from 'react-router';
import { Icon } from '../../components/ui';
import { usePrefetchRange } from '../events';
import { ViewSwitcher } from './ViewSwitcher';
import {
  calendarPath,
  calendarTitle,
  neighborRanges,
  step,
  stepLabel,
  switchView,
  today,
  useCalendarRoute,
} from './useCalendarRoute';
import type { CalendarLocation, CalendarView, Direction } from './useCalendarRoute';

const ICON_BUTTON =
  'inline-flex min-h-12 min-w-12 items-center justify-center rounded-control text-text select-none hover:bg-bg-subtle active:opacity-80';

interface CalendarNavProps {
  location: CalendarLocation;
}

/** Title, view switcher and previous / next / Today. Each control only changes the URL. */
export function CalendarNav({ location }: CalendarNavProps) {
  const navigate = useNavigate();
  const { selectedDay } = useCalendarRoute();

  usePrefetchRange(neighborRanges(location));

  function go(target: CalendarLocation) {
    void navigate(calendarPath(target));
  }

  function renderStep(direction: Direction) {
    return (
      <button
        type="button"
        aria-label={stepLabel(location.view, direction)}
        onClick={() => go(step(location, direction))}
        className={ICON_BUTTON}
      >
        <Icon icon={direction === 'next' ? ChevronRight : ChevronLeft} size={24} aria-hidden />
      </button>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <h1 aria-live="polite" className="text-section font-semibold text-balance md:text-month">
        {calendarTitle(location)}
      </h1>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <ViewSwitcher
          view={location.view}
          onChange={(view: CalendarView) => go(switchView(location, view, selectedDay, new Date()))}
        />
        <div className="flex items-center gap-1">
          {renderStep('previous')}
          {renderStep('next')}
          <button
            type="button"
            onClick={() => go(today(location.view, new Date()))}
            className="min-h-12 rounded-control px-4 text-body font-medium text-primary select-none hover:bg-bg-subtle active:opacity-80"
          >
            Today
          </button>
        </div>
      </div>
    </div>
  );
}
