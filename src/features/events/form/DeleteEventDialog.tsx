import { useRef, useState } from 'react';
import { Button, Field, ModalDialog } from '../../../components/ui';
import { useDeleteEvent } from './useSaveEvent';

interface DeleteEventDialogProps {
  event: { id: string; title: string };
  /** Called after the event was deleted. */
  onDeleted: () => void;
  onClose: () => void;
}

/**
 * The second step of deleting for good: the Delete button stays off until the event's title is
 * typed out. The description points to cancelling as the gentler choice.
 */
export function DeleteEventDialog({ event, onDeleted, onClose }: DeleteEventDialogProps) {
  const remove = useDeleteEvent();
  const [typed, setTyped] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const matches = typed.trim() === event.title;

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
            remove.mutate({ id: event.id }, { onSuccess: onDeleted });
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
