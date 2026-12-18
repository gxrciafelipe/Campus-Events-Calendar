import { Navigate, useLocation } from 'react-router';
import { ErrorState, Skeleton } from '../../components/ui';
import { CompleteProfile } from './CompleteProfile';
import { isProfileConfirmed } from './profileConfirmed';
import { readReturnPath } from './returnPath';
import { useProfile } from './useProfile';
import { useSession } from './useSession';
import { useSignInWithGoogle } from './useSignInWithGoogle';

/** Google and Supabase report a failed or cancelled flow as `error` in the query string or hash. */
function readFlowErrorCode(search: string, hash: string): string | null {
  for (const params of [new URLSearchParams(search), new URLSearchParams(hash.replace(/^#/, ''))]) {
    const code = params.get('error');
    if (code) {
      return code;
    }
  }
  return null;
}

function messageFor(code: string | null, retryFailed: boolean): string {
  if (retryFailed) {
    return "Couldn't start Google sign-in. Check your connection and try again.";
  }
  if (code === 'access_denied') {
    return 'Google sign-in was cancelled, so you are not signed in.';
  }
  if (code) {
    return 'Google sign-in did not finish. Nothing was saved.';
  }
  return "We couldn't finish signing you in. Nothing was saved.";
}

function Loading() {
  return (
    <div aria-busy="true" aria-label="Signing you in" className="flex flex-col gap-4">
      <Skeleton className="h-8 w-1/3" />
      <Skeleton className="h-12 w-1/2" />
    </div>
  );
}

export function AuthCallbackPage() {
  const location = useLocation();
  const session = useSession();
  const signIn = useSignInWithGoogle();
  const profile = useProfile();

  const flowErrorCode = readFlowErrorCode(location.search, location.hash);
  const retry = () => signIn.mutate(undefined);

  if (flowErrorCode || signIn.isError) {
    return <ErrorState message={messageFor(flowErrorCode, signIn.isError)} onRetry={retry} />;
  }

  if (session.status === 'loading') {
    return <Loading />;
  }

  if (session.status === 'signed-out') {
    return <ErrorState message={messageFor(null, false)} onRetry={retry} />;
  }

  if (isProfileConfirmed(session.user)) {
    return <Navigate to={readReturnPath()} replace />;
  }

  if (profile.isError) {
    return (
      <ErrorState message="Couldn't load your profile." onRetry={() => void profile.refetch()} />
    );
  }

  if (!profile.data) {
    return <Loading />;
  }

  return <CompleteProfile userId={session.user.id} suggestedName={profile.data.display_name} />;
}
