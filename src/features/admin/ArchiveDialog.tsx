import { useRef } from 'react';
import { Button } from '../../components/ui';
import { AdminDialog } from './AdminDialog';
import { useUpdateOrganization } from './queries';
import type { AdminOrganization } from './types';

interface ArchiveDialogProps {
  organization: AdminOrganization;
  onClose: () => void;
}

/** Confirms archiving, or unarchiving when the organization is already archived. Cancel has the focus. */
export function ArchiveDialog({ organization, onClose }: ArchiveDialogProps) {
  const update = useUpdateOrganization();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const archiving = !organization.is_archived;

  return (
    <AdminDialog
      role="alertdialog"
      title={archiving ? `Archive ${organization.name}?` : `Unarchive ${organization.name}?`}
      description={
        archiving
          ? "Its past events stay on the calendar, but it can't get new ones. You can unarchive it later."
          : 'It will be offered in the event form again.'
      }
      initialFocus={cancelRef}
      onClose={onClose}
    >
      {update.isError ? (
        <p role="alert" className="text-secondary text-danger">
          {archiving ? "Couldn't archive it. Try again." : "Couldn't unarchive it. Try again."}
        </p>
      ) : null}
      <div className="flex flex-col-reverse gap-2 md:flex-row md:justify-end">
        <Button ref={cancelRef} variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button
          loading={update.isPending}
          onClick={() =>
            update.mutate(
              { id: organization.id, values: { is_archived: archiving } },
              { onSuccess: onClose },
            )
          }
        >
          {archiving ? 'Archive' : 'Unarchive'}
        </Button>
      </div>
    </AdminDialog>
  );
}
