import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router';
import { Button, EmptyState, ErrorState, Field, Icon, Skeleton } from '../../components/ui';
import { useSession } from '../auth';
import { useEvent } from '../events';
import { filterAttendees, useEventAttendees } from '../orgs';
import type { Attendee } from '../orgs';
import { AttendanceRequests } from './AttendanceRequests';
import { checkInWindow } from './checkInWindow';
import { useCanCheckIn } from './useCanCheckIn';
import { useVerifyAttendance } from './useVerifyAttendance';

const BACK_LINK =
  'inline-flex min-h-12 items-center self-start text-body text-primary underline underline-offset-2';

/** How often the window is re-read, so the screen opens and closes by itself. */
const CLOCK_MS = 30_000;

function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), CLOCK_MS);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

interface CheckInPageProps {
  /** Rendered when the event is not this organization's or the database refuses the list. Pass the not-found page. */
  notFound: ReactNode;
}

interface RowProps {
  attendee: Attendee;
  isSelf: boolean;
  /** Hosts and admin only, and only while the window is open. */
  controls: boolean;
  /** Marking someone new is off (a cancelled event); undoing is not. */
  canMark: boolean;
  saving: boolean;
  onChange: (attended: boolean) => void;
}

function CheckInRow({ attendee, isSelf, controls, canMark, saving, onChange }: RowProps) {
  const name = attendee.display_name;
  let action: ReactNode = null;

  if (attendee.verified) {
    action = (
      <div className="flex items-center gap-2">
        <span className="inline-flex items-center gap-2 text-body font-semibold text-text">
          <Icon icon={Check} aria-hidden />
          Attended
        </span>
        {controls && !isSelf ? (
          <Button
            variant="quiet"
            disabled={saving}
            aria-label={`Undo attended, ${name}`}
            onClick={() => onChange(false)}
          >
            Undo
          </Button>
        ) : null}
      </div>
    );
  } else if (isSelf) {
    action = <span className="text-secondary text-text-muted">You</span>;
  } else if (controls && canMark) {
    action = (
      <Button
        disabled={saving}
        aria-label={`Mark attended, ${name}`}
        className="px-6"
        onClick={() => onChange(true)}
      >
        Mark attended
      </Button>
    );
  }

  return (
    <li className="flex items-center justify-between gap-4">
      <span className="min-w-0 text-body break-words">{name}</span>
      {action}
    </li>
  );
}

/**
 * `/orgs/:orgId/events/:eventId/check-in`: the door screen. Hosts and admin mark the people going
 * as attended, and decide attendance requests above that list, during the check-in window. Anyone
 * else who can open the page sees the going list with no controls and no requests. The database
 * decides who may write; this screen only hides what would fail.
 */
export function CheckInPage({ notFound }: CheckInPageProps) {
  const { orgId = '', eventId = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const search = searchParams.get('q') ?? '';
  const session = useSession();
  const now = useNow();
  const event = useEvent(eventId);
  const attendees = useEventAttendees(eventId);
  const verify = useVerifyAttendance(eventId);
  const canCheckIn = useCanCheckIn(event.data);
  const visible = useMemo(
    () => (attendees.data ? filterAttendees(attendees.data, search) : []),
    [attendees.data, search],
  );
  const selfId = session.status === 'signed-in' ? session.user.id : null;
  const attendeesPath = `/orgs/${orgId}/events/${eventId}/attendees`;

  const missingEvent =
    (event.isError && event.error.kind === 'not-found') ||
    (event.data !== undefined && event.data.organization_id !== orgId);
  if (missingEvent || (attendees.isError && attendees.error.kind === 'permission')) {
    return <>{notFound}</>;
  }

  function retry() {
    if (event.isError) void event.refetch();
    if (attendees.isError) void attendees.refetch();
  }

  let body: ReactNode;
  let notice: string | null = null;
  if (event.isError || attendees.isError) {
    body = <ErrorState message="Couldn't load who's going." onRetry={retry} />;
  } else if (event.isPending || attendees.isPending) {
    body = (
      <div
        role="status"
        aria-label="Loading check-in"
        aria-busy="true"
        className="flex flex-col gap-4"
      >
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    );
  } else if (attendees.data.length === 0) {
    body = <EmptyState message="Nobody has marked going yet" />;
  } else {
    const window = checkInWindow(event.data, now);
    const cancelled = event.data.status === 'cancelled';
    const open = window === 'open';
    if (window === 'before') notice = 'Check-in opens 30 minutes before the event';
    else if (window === 'closed') notice = 'Check-in is closed. This list is read-only.';
    else if (cancelled && canCheckIn) {
      notice = 'This event is cancelled. You can undo check-ins but not add new ones.';
    }
    const attended = attendees.data.filter((attendee) => attendee.verified).length;

    body = (
      <>
        {/* Pinned, so the search and the count stay in reach while the list scrolls. */}
        <div className="sticky top-0 z-10 flex flex-col gap-2 bg-bg pb-2">
          <Field
            type="search"
            label="Search by name"
            value={search}
            autoComplete="off"
            onChange={(changeEvent) =>
              setSearchParams(
                changeEvent.target.value === '' ? {} : { q: changeEvent.target.value },
                {
                  replace: true,
                },
              )
            }
          />
          <p
            aria-live="polite"
            aria-atomic="true"
            className="m-0 text-secondary text-text-muted tabular-nums"
          >
            {attended} of {attendees.data.length} attended
          </p>
        </div>
        {notice ? (
          <p role="status" className="m-0 text-body text-text-muted text-balance">
            {notice}
          </p>
        ) : null}
        {verify.isError ? (
          <p role="alert" className="m-0 text-secondary text-danger">
            Couldn&apos;t save. Try again.
          </p>
        ) : null}
        {visible.length === 0 ? (
          <EmptyState message="No one going has that name" />
        ) : (
          <ol className="m-0 flex list-none flex-col gap-4 p-0">
            {visible.map((attendee) => (
              <CheckInRow
                key={attendee.user_id}
                attendee={attendee}
                isSelf={attendee.user_id === selfId}
                controls={canCheckIn && open}
                canMark={!cancelled}
                saving={verify.saving.has(attendee.user_id)}
                onChange={(value) => verify.setAttended(attendee.user_id, value)}
              />
            ))}
          </ol>
        )}
      </>
    );
  }

  return (
    <section aria-labelledby="check-in-heading" className="flex max-w-xl flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Link to={attendeesPath} className={BACK_LINK}>
          Back to who&apos;s going
        </Link>
        <h2 id="check-in-heading" className="text-section font-semibold text-balance">
          Check-in
        </h2>
        {event.data ? (
          <p className="m-0 text-body text-text-muted text-balance break-words">
            {event.data.title}
          </p>
        ) : null}
      </div>
      {/* Walk-ins are not in the going list, so their requests show even when nobody is going. */}
      {event.data && canCheckIn && checkInWindow(event.data, now) === 'open' ? (
        <AttendanceRequests
          eventId={eventId}
          selfId={selfId}
          canAccept={event.data.status !== 'cancelled'}
        />
      ) : null}
      {body}
    </section>
  );
}
