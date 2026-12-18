import { useRef } from 'react';
import { Button } from '../../components/ui';
import { FLYER_CLEANUP_MESSAGE } from '../../lib/flyers';
import { AdminDialog } from './AdminDialog';
import {
  useDeleteOrganization,
  useRemoveOrganizationFlyers,
  useUpdateOrganization,
} from './queries';
import type { AdminOrganization } from './types';

interface DeleteOrganizationDialogProps {
  organization: AdminOrganization;
  onClose: () => void;
}

/**
 * The second step of deleting: the row's Delete button only opens this. Cancel has the initial
 * focus, so a stray Enter cannot delete. Archive is offered unless the organization already is.
 *
 * If the organization is deleted but its flyer files cannot be removed, the dialog stays open to
 * say so and offer another try.
 */
export function DeleteOrganizationDialog({ organization, onClose }: DeleteOrganizationDialogProps) {
  const remove = useDeleteOrganization();
  const archive = useUpdateOrganization();
  const retry = useRemoveOrganizationFlyers();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const tryAgainRef = useRef<HTMLButtonElement>(null);
  const busy = remove.isPending || archive.isPending;

  if (remove.data?.flyersRemoved === false) {
    return (
      <AdminDialog
        key="deleted"
        role="alertdialog"
        title={`${organization.name} was deleted`}
        initialFocus={tryAgainRef}
        onClose={onClose}
      >
        <p role="alert" className="m-0 text-body text-danger text-pretty">
          {FLYER_CLEANUP_MESSAGE}
        </p>
        <div className="flex flex-col-reverse gap-2 md:flex-row md:justify-end">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button
            ref={tryAgainRef}
            loading={retry.isPending}
            onClick={() => retry.mutate({ id: organization.id }, { onSuccess: onClose })}
          >
            Try again
          </Button>
        </div>
      </AdminDialog>
    );
  }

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
          onClick={() =>
            remove.mutate(
              { id: organization.id },
              {
                onSuccess: ({ flyersRemoved }) => {
                  if (flyersRemoved) onClose();
                },
              },
            )
          }
        >
          Delete
        </Button>
      </div>
    </AdminDialog>
  );
}
