import { useRef, useState } from 'react';
import { Button, Field, ModalDialog } from '../../../components/ui';
import { FLYER_CLEANUP_MESSAGE } from '../../../lib/flyers';
import { useDeleteEvent, useRefreshEvents, useRemoveEventFlyers } from './useSaveEvent';

interface DeleteEventDialogProps {
  event: { id: string; title: string; organization_id: string };
  /** Called once the event is deleted and the person is done with this dialog. */
  onDeleted: () => void;
  onClose: () => void;
}

/**
 * The second step of deleting for good: the Delete button stays off until the event's title is
 * typed out. The description points to cancelling as the gentler choice.
 *
 * If the event is deleted but its flyer files cannot be removed, the dialog stays open to say so
 * and offer another try.
 */
export function DeleteEventDialog({ event, onDeleted, onClose }: DeleteEventDialogProps) {
  const remove = useDeleteEvent();
  const retry = useRemoveEventFlyers();
  const refresh = useRefreshEvents();
  const [typed, setTyped] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const tryAgainRef = useRef<HTMLButtonElement>(null);
  const matches = typed.trim() === event.title;
  const flyers = { id: event.id, organizationId: event.organization_id };

  if (remove.data?.flyersRemoved === false) {
    // The event is gone already, so leaving by any route finishes the job.
    const finish = () => {
      onDeleted();
      void refresh();
    };
    return (
      <ModalDialog
        key="deleted"
        role="alertdialog"
        title={`${event.title} was deleted`}
        initialFocus={tryAgainRef}
        onClose={finish}
      >
        <p role="alert" className="m-0 text-body text-danger text-pretty">
          {FLYER_CLEANUP_MESSAGE}
        </p>
        <div className="flex flex-col-reverse gap-2 md:flex-row md:justify-end">
          <Button variant="secondary" onClick={finish}>
            Close
          </Button>
          <Button
            ref={tryAgainRef}
            loading={retry.isPending}
            onClick={() => retry.mutate(flyers, { onSuccess: finish })}
          >
            Try again
          </Button>
        </div>
      </ModalDialog>
    );
  }

  return (
    <ModalDialog
      role="alertdialog"
      title={`Delete ${event.title} permanently?`}
      description="This deletes the event, its hosts and everyone's going marks. It can't be undone. To keep it visible as cancelled instead, cancel the event."
      initialFocus={inputRef}
      onClose={onClose}
    >
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(submitted) => {
          submitted.preventDefault();
          if (matches && !remove.isPending)
            remove.mutate(flyers, {
              onSuccess: ({ flyersRemoved }) => {
                if (flyersRemoved) onDeleted();
              },
            });
        }}
      >
        <Field
          ref={inputRef}
          label="Type the event title to confirm"
          value={typed}
          autoComplete="off"
          onChange={(change) => setTyped(change.target.value)}
        />
        {remove.isError ? (
          <p role="alert" className="text-secondary text-danger">
            Couldn&apos;t delete the event. Try again.
          </p>
        ) : null}
        <div className="flex flex-col-reverse gap-2 md:flex-row md:justify-end">
          <Button variant="secondary" onClick={onClose}>
            Keep event
          </Button>
          <Button type="submit" variant="danger" disabled={!matches} loading={remove.isPending}>
            Delete permanently
          </Button>
        </div>
      </form>
    </ModalDialog>
  );
}
