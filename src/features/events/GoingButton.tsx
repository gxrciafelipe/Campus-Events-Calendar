import { Check } from 'lucide-react';
import { Link, useLocation } from 'react-router';
import { Button, Icon } from '../../components/ui';
import { useSession } from '../auth';
import type { EventDetail } from './types';
import { useIsGoing } from './queries';
import { useToggleGoing } from './useToggleGoing';

interface GoingButtonProps {
  event: Pick<EventDetail, 'id' | 'status' | 'ends_at'>;
}

// 120ms ease-out; the global reduced-motion rule zeroes the duration.
const BASE =
  'inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-control border px-6 py-2 text-body font-semibold select-none transition-colors duration-[120ms] ease-out disabled:cursor-not-allowed disabled:opacity-50 md:w-auto md:self-start';
const NOT_GOING =
  'border-transparent bg-primary text-on-primary enabled:hover:opacity-90 enabled:active:opacity-80';
const GOING =
  'border-accent-edge bg-accent text-on-accent enabled:hover:opacity-90 enabled:active:opacity-80';

/** The primary action of the dialog: mark yourself going, or take it back. */
export function GoingButton({ event }: GoingButtonProps) {
  const session = useSession();
  const location = useLocation();
  const going = useIsGoing(event.id);
  const toggle = useToggleGoing(event.id);

  const cancelled = event.status === 'cancelled';
  const ended = new Date(event.ends_at) <= new Date();
  const closed = cancelled || ended;

  if (session.status === 'signed-out' && !closed) {
    const here = `${location.pathname}${location.search}${location.hash}`;
    return (
      <Link
        to="/sign-in"
        state={{ from: here }}
        className={`${BASE} ${NOT_GOING} hover:opacity-90`}
      >
        Sign in to mark going
      </Link>
    );
  }

  const isGoing = going.data === true;
  const ready = session.status === 'signed-in' && going.data !== undefined;

  if (going.isError && !closed) {
    return (
      <div role="alert" className="flex flex-col items-start gap-2">
        <p className="m-0 text-secondary text-danger">Couldn&apos;t check your RSVP.</p>
        <Button
          variant="secondary"
          onClick={() => {
            void going.refetch();
          }}
        >
          Retry
        </Button>
      </div>
    );
  }

  // Someone who is going keeps seeing it after the event ends or is cancelled.
  const label = isGoing ? 'Going' : cancelled ? 'Cancelled' : ended ? 'Event ended' : "I'm going";

  return (
    <>
      <button
        type="button"
        disabled={closed || !ready}
        onClick={() => toggle.setGoing(!isGoing)}
        className={`${BASE} ${isGoing ? GOING : NOT_GOING}`}
      >
        {isGoing ? <Icon icon={Check} aria-hidden /> : null}
        {label}
      </button>
      {toggle.isError ? (
        <p role="alert" className="m-0 text-secondary text-danger">
          Couldn&apos;t save. Try again.
        </p>
      ) : null}
    </>
  );
}
