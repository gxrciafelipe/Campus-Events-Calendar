import { useRef } from 'react';
import { Button } from '../../components/ui';
import { AdminDialog } from './AdminDialog';
import { useDeleteOrganization, useUpdateOrganization } from './queries';
import type { AdminOrganization } from './types';

interface DeleteOrganizationDialogProps {
  organization: AdminOrganization;
  onClose: () => void;
}

/**
 * The second step of deleting: the row's Delete button only opens this. Cancel has the initial
 * focus, so a stray Enter cannot delete. Archive is offered unless the organization already is.
 */
export function DeleteOrganizationDialog({ organization, onClose }: DeleteOrganizationDialogProps) {
  const remove = useDeleteOrganization();
  const archive = useUpdateOrganization();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const busy = remove.isPending || archive.isPending;

  return (
    <AdminDialog
      role="alertdialog"
      title={`Are you sure you want to delete ${organization.name}?`}
      description="This permanently deletes its events and memberships. You can archive it instead."
      initialFocus={cancelRef}
      onClose={onClose}
    >
      {remove.isError ? (
        <p role="alert" className="text-secondary text-danger">
          Couldn&apos;t delete it. Try again.
        </p>
      ) : null}
      {archive.isError ? (
        <p role="alert" className="text-secondary text-danger">
          Couldn&apos;t archive it. Try again.
        </p>
      ) : null}
      <div className="flex flex-col-reverse gap-2 md:flex-row md:justify-end">
        <Button ref={cancelRef} variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        {organization.is_archived ? null : (
          <Button
            variant="secondary"
            disabled={busy && !archive.isPending}
            loading={archive.isPending}
            onClick={() =>
              archive.mutate(
                { id: organization.id, values: { is_archived: true } },
                { onSuccess: onClose },
              )
            }
          >
            Archive
          </Button>
        )}
        <Button
          variant="danger"
          disabled={busy && !remove.isPending}
          loading={remove.isPending}
          onClick={() => remove.mutate({ id: organization.id }, { onSuccess: onClose })}
        >
          Delete
        </Button>
      </div>
    </AdminDialog>
  );
}
