import { useRef } from 'react';
import { Button, ModalDialog } from '../../../components/ui';
import { useCancelEvent } from './useSaveEvent';

interface CancelEventDialogProps {
  event: { id: string; title: string };
  /** Replaces the usual wording when the database refuses the cancel as a permission error. */
  permissionMessage?: string;
  /** Called after the event was cancelled. */
  onCancelled: () => void;
  onClose: () => void;
}

/** Confirms cancelling. The event stays on the calendar, marked cancelled. "Keep event" has the focus. */
export function CancelEventDialog({
  event,
  permissionMessage,
  onCancelled,
  onClose,
}: CancelEventDialogProps) {
  const cancel = useCancelEvent();
  const keepRef = useRef<HTMLButtonElement>(null);

  return (
    <ModalDialog
      role="alertdialog"
      title={`Cancel ${event.title}?`}
      description="It stays on the calendar, marked as cancelled, so people who planned to go can see it."
      initialFocus={keepRef}
      onClose={onClose}
    >
      {cancel.isError ? (
        <p role="alert" className="text-secondary text-danger">
          {cancel.error.kind === 'permission' && permissionMessage
            ? permissionMessage
            : "Couldn't cancel the event. Try again."}
        </p>
      ) : null}
      <div className="flex flex-col-reverse gap-2 md:flex-row md:justify-end">
        <Button ref={keepRef} variant="secondary" onClick={onClose}>
          Keep event
        </Button>
        <Button
          variant="danger"
          loading={cancel.isPending}
          onClick={() => cancel.mutate({ id: event.id }, { onSuccess: onCancelled })}
        >
          Cancel event
        </Button>
      </div>
    </ModalDialog>
  );
}
