import { CalendarPlus, Download } from 'lucide-react';
import { Button, Icon } from '../../../components/ui';
import { googleCalendarUrl } from './googleCalendarUrl';
import { buildIcs, icsFileName } from './ics';
import type { CalendarEvent } from './ics';

interface AddToCalendarProps {
  event: CalendarEvent;
}

const QUIET_LINK =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-control bg-transparent px-4 py-2 text-body font-medium text-primary select-none hover:bg-bg-subtle active:opacity-80';

function eventUrl(id: string): string {
  return `${window.location.origin}/event/${id}`;
}

function downloadIcs(event: CalendarEvent) {
  const file = new Blob([buildIcs(event, { url: eventUrl(event.id) })], {
    type: 'text/calendar;charset=utf-8',
  });
  const href = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = href;
  link.download = icsFileName(event.title);
  document.body.append(link);
  link.click();
  link.remove();
  // The browser has started the download by now; the URL is no longer needed.
  window.setTimeout(() => {
    URL.revokeObjectURL(href);
  }, 0);
}

/** Two quiet actions: Google Calendar in a new tab, and an `.ics` file Apple Calendar opens. */
export function AddToCalendar({ event }: AddToCalendarProps) {
  return (
    <div className="flex flex-wrap gap-2">
      <a
        href={googleCalendarUrl(event, eventUrl(event.id))}
        target="_blank"
        rel="noopener noreferrer"
        className={QUIET_LINK}
      >
        <Icon icon={CalendarPlus} aria-hidden />
        Google Calendar
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
      <Button
        variant="quiet"
        icon={Download}
        onClick={() => {
          downloadIcs(event);
        }}
      >
        Apple Calendar (.ics)
      </Button>
    </div>
  );
}
