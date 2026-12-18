import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button, EmptyState, ErrorState, Skeleton } from '../../components/ui';
import { OrgLabel } from '../events';
import { ArchiveDialog } from './ArchiveDialog';
import { DeleteOrganizationDialog } from './DeleteOrganizationDialog';
import { OrganizationForm } from './OrganizationForm';
import { useOrganizations } from './queries';
import type { AdminOrganization } from './types';

type OpenDialog =
  | { kind: 'create' }
  | { kind: 'edit'; organization: AdminOrganization }
  | { kind: 'archive'; organization: AdminOrganization }
  | { kind: 'delete'; organization: AdminOrganization };

function memberCount(count: number): string {
  return count === 1 ? '1 member' : `${count} members`;
}

export function OrganizationsPage() {
  const query = useOrganizations();
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const close = () => setDialog(null);

  return (
    <section aria-labelledby="organizations-heading" className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 id="organizations-heading" className="text-section font-semibold">
          Organizations
        </h2>
        <Button icon={Plus} onClick={() => setDialog({ kind: 'create' })}>
          New organization
        </Button>
      </div>

      {query.isPending ? (
        <div
          role="status"
          aria-label="Loading organizations"
          aria-busy="true"
          className="flex flex-col gap-4"
        >
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : query.isError ? (
        <ErrorState
          message="Couldn't load organizations."
          onRetry={() => {
            void query.refetch();
          }}
        />
      ) : query.data.length === 0 ? (
        <EmptyState message="No organizations yet. Create the first one." />
      ) : (
        <ul className="m-0 flex list-none flex-col gap-4 p-0">
          {query.data.map((organization) => (
            <OrganizationRow
              key={organization.id}
              organization={organization}
              onEdit={() => setDialog({ kind: 'edit', organization })}
              onArchive={() => setDialog({ kind: 'archive', organization })}
              onDelete={() => setDialog({ kind: 'delete', organization })}
            />
          ))}
        </ul>
      )}

      {dialog?.kind === 'create' ? <OrganizationForm onClose={close} /> : null}
      {dialog?.kind === 'edit' ? (
        <OrganizationForm organization={dialog.organization} onClose={close} />
      ) : null}
      {dialog?.kind === 'archive' ? (
        <ArchiveDialog organization={dialog.organization} onClose={close} />
      ) : null}
      {dialog?.kind === 'delete' ? (
        <DeleteOrganizationDialog organization={dialog.organization} onClose={close} />
      ) : null}
    </section>
  );
}

interface OrganizationRowProps {
  organization: AdminOrganization;
  onEdit: () => void;
  onArchive: () => void;
  onDelete: () => void;
}

function OrganizationRow({ organization, onEdit, onArchive, onDelete }: OrganizationRowProps) {
  const { id, name, is_archived: archived } = organization;

  return (
    <li className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-body font-medium text-balance break-words">{name}</span>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <OrgLabel organization={organization} />
          <span className="text-secondary text-text-muted tabular-nums">
            {memberCount(organization.member_count)}
          </span>
          {archived ? <span className="text-secondary text-text-muted">Archived</span> : null}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Link
          to={`/admin/users?org=${id}`}
          aria-label={`View members of ${name}`}
          className="inline-flex min-h-12 items-center justify-center rounded-control px-4 py-2 text-body font-medium text-primary hover:bg-bg-subtle active:opacity-80"
        >
          Members
        </Link>
        <Button variant="quiet" aria-label={`Edit ${name}`} onClick={onEdit}>
          Edit
        </Button>
        <Button
          variant="quiet"
          aria-label={`${archived ? 'Unarchive' : 'Archive'} ${name}`}
          onClick={onArchive}
        >
          {archived ? 'Unarchive' : 'Archive'}
        </Button>
        <Button variant="quiet" aria-label={`Delete ${name}`} onClick={onDelete}>
          Delete
        </Button>
      </div>
    </li>
  );
}
