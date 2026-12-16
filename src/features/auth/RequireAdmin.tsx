import type { ReactNode } from 'react';
import { Outlet } from 'react-router';
import { ErrorState } from '../../components/ui';
import { GuardLoading } from './GuardLoading';
import { useProfile } from './useProfile';
import { useSession } from './useSession';

interface RequireAdminProps {
  /** Rendered in place of the admin area for anyone who is not an admin. Pass the not-found page. */
  fallback: ReactNode;
}

/**
 * Lets admins through. Everyone else sees `fallback`, so the admin area looks like it does not exist.
 * The database enforces the same rule through RLS; this guard only keeps the screen tidy.
 */
export function RequireAdmin({ fallback }: RequireAdminProps) {
  const session = useSession();
  const profile = useProfile();

  if (session.status === 'loading') {
    return <GuardLoading />;
  }

  if (session.status === 'signed-out') {
    return <>{fallback}</>;
  }

  if (profile.isError) {
    return (
      <ErrorState message="Couldn't check your access." onRetry={() => void profile.refetch()} />
    );
  }

  if (!profile.data) {
    return <GuardLoading />;
  }

  if (profile.data.role !== 'admin') {
    return <>{fallback}</>;
  }

  return <Outlet />;
}
