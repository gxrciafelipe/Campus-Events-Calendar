import { useOutletContext, useParams } from 'react-router';
import { EventDialog } from '../events';
import type { CalendarOutletContext } from './CalendarLayout';

/** `/event/:id`: the event dialog over the calendar the layout keeps behind it. */
export function EventDialogRoute() {
  const { id } = useParams();
  const { closeEvent } = useOutletContext<CalendarOutletContext>();

  if (id === undefined) return null;
  return <EventDialog key={id} id={id} onClose={closeEvent} />;
}
