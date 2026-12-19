import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button, Field, ModalDialog } from '../../components/ui';
import { formatLongDate, formatTime } from '../../lib/dates';
import { useDeleteAccount } from './useDeleteAccount';
import type { DeleteAccountFailure } from './useDeleteAccount';

/** The word typed to confirm. Any case, so a phone's automatic capital letter still counts. */
const CONFIRM_WORD = 'delete';

interface DeleteAccountDialogProps {
  onClose: () => void;
}

function FailureMessage({ failure }: { failure: DeleteAccountFailure }) {
  if (failure.kind === 'only-host') {
    const one = failure.events.length === 1;
    return (
      <div role="alert" className="flex flex-col gap-2">
        <p className="m-0 text-body text-danger text-pretty">
          {one
            ? "You're the only host of an upcoming event. Add another host or cancel it first, then delete your account."
            : `You're the only host of ${failure.events.length} upcoming events. Add another host or cancel them first, then delete your account.`}
        </p>
        <ul className="m-0 flex list-disc flex-col gap-1 pl-6 text-body">
          {failure.events.map((event) => {
            const startsAt = new Date(event.startsAt);
            return (
              <li key={event.id}>
                <Link to={`/event/${event.id}`} className="text-primary underline">
                  {event.title}
                </Link>
                <span className="tabular-nums">
                  {' '}
                  · {formatLongDate(startsAt)}, {formatTime(startsAt)}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    );
  }

  return (
    <p role="alert" className="m-0 text-secondary text-danger text-pretty">
      {failure.kind === 'signed-out'
        ? 'Your sign-in has expired. Sign in again, then delete your account.'
        : "Couldn't delete your account. Nothing was deleted. Try again."}
    </p>
  );
}

/**
 * Deleting one's own account: the Delete button stays off until "delete" is typed. On success the
 * page goes to the calendar and this device signs out.
 */
export function DeleteAccountDialog({ onClose }: DeleteAccountDialogProps) {
  const navigate = useNavigate();
  const remove = useDeleteAccount({
    onDeleted: () => {
      void navigate('/', { replace: true });
    },
  });
  const [typed, setTyped] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const matches = typed.trim().toLowerCase() === CONFIRM_WORD;
  // Closing while the deletion runs would hide whether it worked.
  const close = () => {
    if (!remove.isPending) onClose();
  };

  return (
    <ModalDialog
      role="alertdialog"
      title="Delete your account?"
      description="This deletes your profile, email, going marks, attended events, badges, organization memberships and reminder settings. Events you created stay, without your name. It can't be undone."
      initialFocus={inputRef}
      onClose={close}
    >
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(submitted) => {
          submitted.preventDefault();
          if (matches && !remove.isPending) remove.mutate();
        }}
      >
        <Field
          ref={inputRef}
          label="Type “delete” to confirm"
          value={typed}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          onChange={(change) => setTyped(change.target.value)}
        />
        {remove.error ? <FailureMessage failure={remove.error.failure} /> : null}
        <div className="flex flex-col-reverse gap-2 md:flex-row md:justify-end">
          <Button variant="secondary" disabled={remove.isPending} onClick={close}>
            Keep account
          </Button>
          <Button type="submit" variant="danger" disabled={!matches} loading={remove.isPending}>
            Delete account
          </Button>
        </div>
      </form>
    </ModalDialog>
  );
}
