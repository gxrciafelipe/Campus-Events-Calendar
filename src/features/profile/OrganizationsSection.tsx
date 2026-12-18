import { useId } from 'react';
import { ErrorState, Skeleton } from '../../components/ui';
import { OrgLabel } from '../events';
import type { MyOrganization } from './queries';

interface OrganizationsSectionProps {
  organizations: readonly MyOrganization[] | undefined;
  isError: boolean;
  onRetry: () => void;
}

/** The organizations the user belongs to, as colored labels. Renders nothing for a plain user. */
export function OrganizationsSection({
  organizations,
  isError,
  onRetry,
}: OrganizationsSectionProps) {
  const headingId = useId();

  if (!isError && organizations !== undefined && organizations.length === 0) {
    return null;
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <h2 id={headingId} className="text-section font-semibold text-balance">
        Your organizations
      </h2>
      {isError ? (
        <ErrorState message="Couldn't load your organizations." onRetry={onRetry} />
      ) : organizations === undefined ? (
        <div role="status" aria-busy="true" aria-label="Loading your organizations">
          <Skeleton className="h-6 w-1/3" />
        </div>
      ) : (
        <ul className="m-0 flex list-none flex-wrap gap-x-6 gap-y-2 p-0">
          {organizations.map((organization) => (
            <li key={organization.id} className="flex min-h-6 items-center">
              <OrgLabel organization={organization} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
