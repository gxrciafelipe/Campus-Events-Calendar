import { Navigate, Outlet, useLocation } from 'react-router';
import { GuardLoading } from './GuardLoading';
import { useSession } from './useSession';

/** Lets signed-in users through. Signed-out users go to sign-in and come back to this page after. */
export function RequireSession() {
  const session = useSession();
  const location = useLocation();
  const here = `${location.pathname}${location.search}${location.hash}`;

  if (session.status === 'loading') {
    return <GuardLoading />;
  }

  if (session.status === 'signed-out') {
    return <Navigate to="/sign-in" replace state={{ from: here }} />;
  }

  return <Outlet />;
}
