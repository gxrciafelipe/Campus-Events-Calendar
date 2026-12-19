import * as Dialog from '@radix-ui/react-dialog';
import { CalendarDays, MapPin, Tag, UserRound, X } from 'lucide-react';
import { Fragment, useState } from 'react';
import { Link } from 'react-router';
import type { ReactNode } from 'react';
import { Button, ErrorState, Icon } from '../../components/ui';
import { formatLongDate, formatTimeRange } from '../../lib/dates';
import { RequestAttendance } from '../attendance';
import { useSession } from '../auth';
import type { EventDetail } from './types';
import { AttendeeCount } from './AttendeeCount';
import { EventDialogSkeleton } from './EventDialogSkeleton';
import { eventErrorMessage } from './eventErrorMessage';
import { AddToCalendar } from './export/AddToCalendar';
import { Flyer } from './Flyer';
import { GoingButton } from './GoingButton';
import { OrgLabel } from './OrgLabel';
import { useCanManageEvent, useEvent, useFlyerUrl } from './queries';
import { ReportEvent } from './ReportEvent';

interface EventDialogProps {
  id: string;
  /** Called on Esc, a click on the backdrop or the close button. Back is the router's business. */
  onClose: () => void;
}

const OVERLAY = 'fixed inset-0 bg-bg/80 animate-fade-in';

// A bottom sheet below 768px (top corners only), a centered modal from there up.
const CONTENT = [
  'fixed inset-x-0 bottom-0 flex max-h-[90dvh] w-full flex-col overflow-hidden',
  'rounded-t-dialog bg-bg text-text shadow-dialog dark:bg-bg-subtle',
  'pb-[env(safe-area-inset-bottom)] animate-sheet-in',
  'md:inset-x-auto md:bottom-auto md:left-1/2 md:top-1/2 md:max-h-[85dvh] md:max-w-xl',
  'md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-dialog md:pb-0 md:animate-dialog-in',
].join(' ');

// Inset 8px into the dialog's 16px corner, so its radius is 16 − 8 (nested radius).
const CLOSE_BUTTON =
  'absolute right-2 top-2 z-10 inline-flex min-h-12 min-w-12 items-center justify-center rounded-[calc(var(--corner-dialog)-var(--space-2))] bg-bg text-text select-none hover:bg-bg-subtle active:opacity-80 dark:bg-bg-subtle dark:hover:bg-bg';

// Below 768px the Going button stays pinned to the sheet's bottom edge until it scrolls into place.
const GOING_SLOT =
  'sticky bottom-0 -mx-4 flex flex-col gap-2 bg-bg px-4 py-2 dark:bg-bg-subtle md:static md:mx-0 md:bg-transparent md:p-0 md:dark:bg-transparent';

/** The event popup. Mounted means open: the route decides when it is shown. */
export function EventDialog({ id, onClose }: EventDialogProps) {
  const query = useEvent(id);
  // Radix returns focus to a trigger, and this dialog has none: the route opens it from a link.
  const [opener] = useState<Element | null>(() => document.activeElement);

  function handleOpenChange(open: boolean) {
    if (!open) onClose();
  }

  return (
    <Dialog.Root open onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className={OVERLAY} />
        <Dialog.Content
          aria-describedby={undefined}
          className={CONTENT}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
          }}
        >
          <Dialog.Close className={CLOSE_BUTTON} aria-label="Close">
            <Icon icon={X} size={24} aria-hidden />
          </Dialog.Close>
          <div className="flex-1 overflow-y-auto">
            {query.data ? (
              <EventDetails event={query.data} />
            ) : query.isError && query.error.kind === 'not-found' ? (
              <Message title="Event not found">
                <p className="text-body text-pretty">This event doesn't exist or was removed</p>
                <Button variant="secondary" onClick={onClose}>
                  Back to calendar
                </Button>
              </Message>
            ) : query.isError ? (
              <Message title="Couldn't load event">
                <ErrorState
                  message={eventErrorMessage(query.error)}
                  onRetry={() => {
                    void query.refetch();
                  }}
                />
              </Message>
            ) : (
              <>
                <Dialog.Title className="sr-only">Loading event</Dialog.Title>
                <EventDialogSkeleton />
              </>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Message({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-4 p-6 pt-12 text-center">
      <Dialog.Title className="sr-only">{title}</Dialog.Title>
      {children}
    </div>
  );
}

interface DetailRowProps {
  icon: typeof CalendarDays;
  label: string;
  children: ReactNode;
}

function DetailRow({ icon, label, children }: DetailRowProps) {
  return (
    <div className="flex items-start gap-3">
      {/* As tall as one 24px body line, so the 20px icon centers on the first line of text. */}
      <span aria-hidden="true" className="flex h-6 shrink-0 items-center text-text-muted">
        <Icon icon={icon} size={20} />
      </span>
      <dt className="sr-only">{label}</dt>
      <dd className="m-0 min-w-0 text-body text-pretty">{children}</dd>
    </div>
  );
}

function EventDetails({ event }: { event: EventDetail }) {
  const flyerUrl = useFlyerUrl(event.flyer_path);
  const cancelled = event.status === 'cancelled';
  const start = new Date(event.starts_at);
  const end = new Date(event.ends_at);
  const { flyer_width: flyerWidth, flyer_height: flyerHeight } = event;
  const hasFlyer = flyerUrl !== null && flyerWidth !== null && flyerHeight !== null;
  const canManage = useCanManageEvent(event.id);
  // Profiles open only for signed-in people, so visitors get the names as plain text.
  const signedIn = useSession().status === 'signed-in';

  return (
    <article className="flex flex-col">
      {cancelled ? (
        <p className="bg-bg-subtle py-3 pl-4 pr-12 text-body font-medium dark:bg-bg">
          This event was cancelled
        </p>
      ) : null}
      {hasFlyer ? (
        <Flyer title={event.title} src={flyerUrl} width={flyerWidth} height={flyerHeight} />
      ) : null}
      <div className="flex flex-col gap-4 p-4 md:p-6">
        <div className="flex flex-col gap-2">
          <Dialog.Title
            className={[
              'text-title font-semibold text-balance',
              cancelled ? 'line-through' : '',
              hasFlyer || cancelled ? '' : 'pr-12',
            ].join(' ')}
          >
            {event.title}
          </Dialog.Title>
          <div>
            <OrgLabel organization={event.organization} />
          </div>
        </div>
        <div data-slot="going" className={GOING_SLOT}>
          <GoingButton event={event} />
          <AttendeeCount count={event.going_count} />
        </div>
        {/* After the Going button and quieter, so it never outranks it. Keyed, so a request
            started on one event never shows on another. */}
        <RequestAttendance key={event.id} event={event} />
        {canManage ? (
          <Link
            to={`/orgs/${event.organization.id}/events/${event.id}/attendees`}
            className="inline-flex min-h-12 items-center self-start text-body text-primary underline underline-offset-2"
          >
            See who's going
          </Link>
        ) : null}
        <dl className="m-0 flex flex-col gap-3">
          <DetailRow icon={CalendarDays} label="When">
            <time dateTime={event.starts_at}>{formatLongDate(start)}</time>
            <br />
            <span className="text-text-muted tabular-nums">{formatTimeRange(start, end)}</span>
          </DetailRow>
          {event.location !== '' ? (
            <DetailRow icon={MapPin} label="Place">
              {event.location}
            </DetailRow>
          ) : null}
          {event.hosts.length > 0 ? (
            <DetailRow icon={UserRound} label="Hosts">
              {event.hosts.map((host, index) => (
                <Fragment key={host.user_id}>
                  {index > 0 ? ', ' : null}
                  {signedIn ? (
                    <Link
                      to={`/people/${host.user_id}`}
                      className="text-primary underline underline-offset-2"
                    >
                      {host.display_name}
                    </Link>
                  ) : (
                    host.display_name
                  )}
                </Fragment>
              ))}
            </DetailRow>
          ) : null}
          <DetailRow icon={Tag} label="Category">
            {event.category.name}
          </DetailRow>
        </dl>
        {event.description !== '' ? (
          <p className="m-0 whitespace-pre-wrap break-words text-body text-pretty">
            {event.description}
          </p>
        ) : null}
        <div data-slot="export">
          <AddToCalendar event={event} />
        </div>
        {/* Keyed by event, so a half-written report never carries over to another event. */}
        <ReportEvent key={event.id} eventId={event.id} />
      </div>
    </article>
  );
}
