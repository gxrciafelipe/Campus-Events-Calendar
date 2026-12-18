import { Link } from 'react-router';
import { useCanCheckIn } from './useCanCheckIn';

interface CheckInLinkProps {
  organizationId: string;
  event: { id: string; hosts: ReadonlyArray<{ user_id: string }> };
}

/** The way into the door screen. Rendered only for hosts and admin. */
export function CheckInLink({ organizationId, event }: CheckInLinkProps) {
  const canCheckIn = useCanCheckIn(event);
  if (!canCheckIn) return null;
  return (
    <Link
      to={`/orgs/${organizationId}/events/${event.id}/check-in`}
      className="inline-flex min-h-12 items-center self-start rounded-control px-4 py-2 text-body font-semibold text-primary hover:bg-bg-subtle active:opacity-80"
    >
      Open check-in
    </Link>
  );
}
