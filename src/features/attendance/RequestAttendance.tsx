import { useEffect, useRef } from 'react';
import { Check } from 'lucide-react';
import { Button, Icon } from '../../components/ui';
import { useSession } from '../auth';
import type { EventDetail } from '../events';
import { checkInWindow } from './checkInWindow';
import { useMyAttendance } from './queries';
import { useRequestAttendance } from './useRequestAttendance';

interface RequestAttendanceProps {
  event: Pick<EventDetail, 'id' | 'status' | 'starts_at' | 'ends_at' | 'hosts'>;
}

const STATUS_TEXT =
  'm-0 inline-flex items-center gap-2 text-secondary text-text-muted outline-none';

/**
 * The quiet "I was there" action in the event dialog, for signed-in people who do not host the
 * event, during the verification window. It asks the hosts to confirm the person attended, then
 * shows where that request stands. Placed after the Going button and styled below it, so it
 * never outranks it. The database decides who may ask; this only hides what would fail.
 */
export function RequestAttendance({ event }: RequestAttendanceProps) {
  const session = useSession();
  const userId = session.status === 'signed-in' ? session.user.id : null;
  const isHost = userId !== null && event.hosts.some((host) => host.user_id === userId);
  const eligible =
    userId !== null &&
    !isHost &&
    event.status === 'published' &&
    checkInWindow(event, new Date()) === 'open';
  const mine = useMyAttendance(event.id, eligible);
  const request = useRequestAttendance(event.id);
  const statusRef = useRef<HTMLParagraphElement>(null);
  // Focus moves to the new status only after the person asked, never on first render.
  const asked = useRef(false);
  const state = mine.data
    ? mine.data.verified
      ? 'confirmed'
      : (mine.data.request ?? 'none')
    : 'unknown';

  useEffect(() => {
    if (asked.current && state !== 'none') statusRef.current?.focus();
  }, [state]);

  if (!eligible) return null;

  if (mine.isError) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2">
        <p className="m-0 text-secondary text-danger">Couldn&apos;t check your attendance.</p>
        <Button variant="quiet" onClick={() => void mine.refetch()}>
          Retry
        </Button>
      </div>
    );
  }

  // Loading: the action appears once its state is known, rather than offer a request already sent.
  if (state === 'unknown') return null;

  if (state === 'none') {
    return (
      <div className="flex flex-col items-start gap-2">
        <Button
          variant="quiet"
          loading={request.isPending}
          onClick={() => {
            asked.current = true;
            request.mutate();
          }}
        >
          I was there
        </Button>
        {request.isError ? (
          <p role="alert" className="m-0 text-secondary text-danger">
            Couldn&apos;t send the request. Try again.
          </p>
        ) : null}
      </div>
    );
  }

  // An accepted request whose verification a host later undid says nothing: neither is true now.
  if (state === 'accepted') return null;

  return (
    <p ref={statusRef} tabIndex={-1} role="status" className={STATUS_TEXT}>
      {state === 'confirmed' ? (
        <>
          <Icon icon={Check} size={16} aria-hidden />
          Attendance confirmed
        </>
      ) : state === 'pending' ? (
        'Request sent. Waiting for a host.'
      ) : (
        'Request declined'
      )}
    </p>
  );
}
