import type { ReactNode } from 'react';
import { Outlet, useParams } from 'react-router';
import { ErrorState } from '../../components/ui';
import { GuardLoading, useSession } from '../auth';
import { useAccessibleOrganizations } from './queries';

interface RequireMemberProps {
  /** Rendered in place of the member area for anyone it is not for. Pass the not-found page. */
  fallback: ReactNode;
}

/**
 * Lets organization members and admins through. Everyone else sees `fallback`, so the area looks like it does
 * not exist. When the address names an organization (`:orgId`), the user must belong to that one (an admin may open any).
 * The database enforces the same rules through RLS; this guard only keeps the screen tidy.
 */
export function RequireMember({ fallback }: RequireMemberProps) {
  const session = useSession();
  const memberships = useAccessibleOrganizations();
  const { orgId } = useParams();

  if (session.status === 'loading') {
    return <GuardLoading />;
  }

  if (session.status === 'signed-out') {
    return <>{fallback}</>;
  }

  if (memberships.isError) {
    return (
      <ErrorState
        message="Couldn't check your access."
        onRetry={() => void memberships.refetch()}
      />
    );
  }

  if (!memberships.data) {
    return <GuardLoading />;
  }

  if (memberships.data.length === 0) {
    return <>{fallback}</>;
  }

  if (orgId !== undefined && !memberships.data.some((membership) => membership.id === orgId)) {
    return <>{fallback}</>;
  }

  return <Outlet />;
}
