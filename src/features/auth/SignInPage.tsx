import { Navigate, useLocation } from 'react-router';
import { Button, Skeleton } from '../../components/ui';
import { INDEPENDENCE_NOTICE } from '../../lib/config';
import { CALLBACK_PATH, useSignInWithGoogle } from './useSignInWithGoogle';
import { isProfileConfirmed } from './profileConfirmed';
import { sanitizeReturnPath } from './returnPath';
import { useSession } from './useSession';
import { useSignOut } from './useSignOut';

/** `state.from` is set by links and guards that send people here: the page to return to. */
function readFrom(state: unknown): string {
  if (typeof state === 'object' && state !== null && 'from' in state) {
    return sanitizeReturnPath(state.from);
  }
  return '/';
}

export function SignInPage() {
  const session = useSession();
  const location = useLocation();
  const signIn = useSignInWithGoogle();
  const signOut = useSignOut();

  if (session.status === 'loading') {
    return (
      <div aria-busy="true" aria-label="Checking your session" className="flex flex-col gap-4">
        <Skeleton className="h-8 w-1/3" />
        <Skeleton className="h-12 w-1/2" />
      </div>
    );
  }

  if (session.status === 'signed-in') {
    if (!isProfileConfirmed(session.user)) {
      // They left before confirming a name; the callback page picks up where they stopped.
      return <Navigate to={CALLBACK_PATH} replace />;
    }
    return (
      <div className="flex max-w-prose flex-col items-start gap-6">
        <div className="flex flex-col gap-2">
          <h1 className="text-title font-semibold text-balance">You&apos;re signed in</h1>
          {session.user.email ? (
            <p className="text-body text-pretty">Signed in as {session.user.email}.</p>
          ) : null}
        </div>
        {signOut.isError ? (
          <p role="alert" className="text-secondary text-danger">
            Couldn&apos;t sign you out. Try again.
          </p>
        ) : null}
        <Button loading={signOut.isPending} onClick={() => signOut.mutate()}>
          Sign out
        </Button>
      </div>
    );
  }

  return (
    <div className="flex max-w-prose flex-col items-start gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-title font-semibold text-balance">Sign in</h1>
        <p className="text-body text-pretty">
          Use any Google account to mark events you&apos;re going to. We never see your password.
        </p>
      </div>
      <div className="flex flex-col items-start gap-4">
        <Button loading={signIn.isPending} onClick={() => signIn.mutate(readFrom(location.state))}>
          Continue with Google
        </Button>
        {signIn.isError ? (
          <p role="alert" className="text-secondary text-danger">
            Couldn&apos;t start Google sign-in. Check your connection and try again.
          </p>
        ) : null}
        <p className="text-secondary text-text-muted text-pretty">{INDEPENDENCE_NOTICE}</p>
      </div>
    </div>
  );
}
