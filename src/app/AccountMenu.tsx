import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { Skeleton } from '../components/ui';
import { useProfile, useSession, useSignOut } from '../features/auth';

const LINK_CLASS = 'inline-flex min-h-12 items-center px-2 text-primary underline';
const MENU_ITEM_CLASS =
  'inline-flex min-h-12 w-full items-center rounded-control px-3 text-left text-primary underline-offset-2 hover:underline';

/** Header entry point: a Sign in link when signed out, an Account menu when signed in. */
export function AccountMenu() {
  const session = useSession();
  const location = useLocation();

  if (session.status === 'loading') {
    return <Skeleton className="h-6 w-16" />;
  }

  if (session.status === 'signed-out') {
    const here = `${location.pathname}${location.search}${location.hash}`;
    return (
      <Link to="/sign-in" state={{ from: here }} className={LINK_CLASS}>
        Sign in
      </Link>
    );
  }

  return <SignedInMenu />;
}

function SignedInMenu() {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const profile = useProfile();
  const signOut = useSignOut();
  const isAdmin = profile.data?.role === 'admin';

  // Closes on Escape and on any press outside the menu.
  useEffect(() => {
    if (!open) {
      return;
    }
    function handlePointerDown(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    }
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
        className={LINK_CLASS}
      >
        Account
      </button>
      {open ? (
        <div
          id={menuId}
          className="absolute right-0 top-full z-10 mt-2 flex min-w-48 flex-col gap-1 rounded-container bg-bg-subtle p-2"
        >
          <Link to="/profile" className={MENU_ITEM_CLASS} onClick={() => setOpen(false)}>
            Profile
          </Link>
          {isAdmin ? (
            <Link to="/admin" className={MENU_ITEM_CLASS} onClick={() => setOpen(false)}>
              Admin
            </Link>
          ) : null}
          <button
            type="button"
            className={MENU_ITEM_CLASS}
            disabled={signOut.isPending}
            onClick={() => signOut.mutate()}
          >
            Sign out
          </button>
          {signOut.isError ? (
            <p role="alert" className="px-3 py-2 text-secondary text-danger">
              Couldn&apos;t sign you out. Try again.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
