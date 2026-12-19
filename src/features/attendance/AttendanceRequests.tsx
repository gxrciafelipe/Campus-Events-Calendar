import { Button } from '../../components/ui';
import { useEventAttendanceRequests } from './queries';
import { useDecideAttendanceRequest } from './useDecideAttendanceRequest';

interface AttendanceRequestsProps {
  eventId: string;
  /** The signed-in user, whose own request (an admin's) is not theirs to decide. */
  selfId: string | null;
  /** Accepting is off at a cancelled event; declining is not. */
  canAccept: boolean;
}

/**
 * The pending attendance requests at the top of the check-in screen, each with Accept and
 * Decline. Render it only for hosts and the admin while the window is open. With no pending
 * request there is no section at all.
 */
export function AttendanceRequests({ eventId, selfId, canAccept }: AttendanceRequestsProps) {
  const requests = useEventAttendanceRequests(eventId, true);
  const decide = useDecideAttendanceRequest(eventId);

  if (requests.isError) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2">
        <p className="m-0 text-secondary text-danger">Couldn&apos;t load attendance requests.</p>
        <Button variant="quiet" onClick={() => void requests.refetch()}>
          Retry
        </Button>
      </div>
    );
  }

  const pending = requests.data?.filter((request) => request.status === 'pending') ?? [];
  if (pending.length === 0) return null;

  return (
    <section aria-labelledby="attendance-requests-heading" className="flex flex-col gap-4">
      <h3
        id="attendance-requests-heading"
        className="m-0 text-body font-semibold text-balance tabular-nums"
      >
        Requests ({pending.length})
      </h3>
      {decide.isError ? (
        <p role="alert" className="m-0 text-secondary text-danger">
          Couldn&apos;t save. Try again.
        </p>
      ) : null}
      <ul className="m-0 flex list-none flex-col gap-4 p-0">
        {pending.map((request) => {
          const name = request.display_name;
          return (
            <li
              key={request.user_id}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2"
            >
              <span className="min-w-0 text-body break-words">{name}</span>
              {request.user_id === selfId ? (
                <span className="text-secondary text-text-muted">You</span>
              ) : (
                <div className="flex shrink-0 gap-2">
                  {canAccept ? (
                    <Button
                      variant="secondary"
                      aria-label={`Accept, ${name}`}
                      onClick={() => decide.decide(request.user_id, 'accepted')}
                    >
                      Accept
                    </Button>
                  ) : null}
                  <Button
                    variant="quiet"
                    aria-label={`Decline, ${name}`}
                    onClick={() => decide.decide(request.user_id, 'declined')}
                  >
                    Decline
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
