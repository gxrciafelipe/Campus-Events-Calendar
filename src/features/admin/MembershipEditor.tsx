import { useState } from 'react';
import { Button } from '../../components/ui';
import { AdminDialog } from './AdminDialog';
import { useAddMembership, useRemoveMembership } from './queries';
import { RemoveMemberDialog } from './RemoveMemberDialog';
import type { AdminOrganization, AdminUser } from './types';

interface MembershipEditorProps {
  user: AdminUser;
  organizations: AdminOrganization[];
  onClose: () => void;
}

/**
 * Ticks and unticks the organizations one person belongs to. Adding shows at once and rolls back
 * if the write fails; removing asks first, because it also takes them off upcoming events as host.
 * Archived organizations cannot be changed, so the ones the person is in are shown but locked.
 */
export function MembershipEditor({ user, organizations, onClose }: MembershipEditorProps) {
  const add = useAddMembership();
  const remove = useRemoveMembership();
  const [removing, setRemoving] = useState<AdminOrganization | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const member = new Set(user.organization_ids);
  const shown = organizations.filter(
    (organization) => !organization.is_archived || member.has(organization.id),
  );

  function change(organization: AdminOrganization, joining: boolean) {
    setFailure(null);
    const values = { userId: user.id, organizationId: organization.id };
    const options = {
      onError: () =>
        setFailure(
          joining
            ? `Couldn't add ${user.display_name} to ${organization.name}. Nothing was changed.`
            : `Couldn't remove ${user.display_name} from ${organization.name}. Nothing was changed.`,
        ),
    };
    if (joining) add.mutate(values, options);
    else remove.mutate(values, options);
  }

  return (
    <>
      <AdminDialog
        title={`Organizations for ${user.display_name}`}
        description={user.email}
        onClose={onClose}
      >
        {shown.length === 0 ? (
          <p className="text-body text-text-muted">No organizations yet. Create one first.</p>
        ) : (
          <fieldset className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0">
            <legend className="sr-only">Member of</legend>
            {shown.map((organization) => {
              const archived = organization.is_archived;
              return (
                <label
                  key={organization.id}
                  className="flex min-h-12 items-center gap-3 text-body break-words"
                >
                  <input
                    type="checkbox"
                    className="size-4 shrink-0 accent-primary"
                    checked={member.has(organization.id)}
                    disabled={archived}
                    onChange={(event) => {
                      if (event.target.checked) change(organization, true);
                      else setRemoving(organization);
                    }}
                  />
                  <span>{archived ? `${organization.name} (archived)` : organization.name}</span>
                </label>
              );
            })}
          </fieldset>
        )}
        {failure ? (
          <p role="alert" className="text-secondary text-danger">
            {failure}
          </p>
        ) : null}
        <div className="flex md:justify-end">
          <Button variant="secondary" onClick={onClose} className="w-full md:w-auto">
            Done
          </Button>
        </div>
      </AdminDialog>
      {removing ? (
        <RemoveMemberDialog
          userName={user.display_name}
          organizationName={removing.name}
          onConfirm={() => change(removing, false)}
          onClose={() => setRemoving(null)}
        />
      ) : null}
    </>
  );
}
