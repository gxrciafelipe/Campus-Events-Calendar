import { useEffect, useState } from 'react';
import { Link, Outlet } from 'react-router';
import { APP_NAME } from '../lib/config';
import { AccountMenu } from './AccountMenu';
import { FirstVisitNotice, wasNoticeDismissed } from './FirstVisitNotice';
import { Footer } from './Footer';
import { InstallPrompt } from './InstallPrompt';
import { prefetchEventDialog } from './lazyRoutes';
import { OfflineNotice } from './OfflineNotice';
import { UpdatePrompt } from './UpdatePrompt';

export function Layout() {
  const [noticeDismissed, setNoticeDismissed] = useState(wasNoticeDismissed);

  useEffect(() => {
    // Wait for idle time so the prefetch never competes with the calendar's own requests.
    if (typeof window.requestIdleCallback === 'function') {
      const handle = window.requestIdleCallback(prefetchEventDialog);
      return () => window.cancelIdleCallback(handle);
    }
    const handle = window.setTimeout(prefetchEventDialog, 2000);
    return () => window.clearTimeout(handle);
  }, []);

  return (
    <div className="flex min-h-dvh flex-col">
      {/* The brand bar. Its controls draw their focus ring in --on-brand: --primary would vanish here. */}
      <header className="flex items-center justify-between gap-4 bg-brand px-4 py-2 text-on-brand">
        <Link
          to="/"
          className="inline-flex min-h-12 items-center text-section font-semibold focus-visible:outline-on-brand"
        >
          {APP_NAME}
        </Link>
        <AccountMenu />
      </header>
      <OfflineNotice />
      <UpdatePrompt />
      <FirstVisitNotice onDismiss={() => setNoticeDismissed(true)} />
      <InstallPrompt ready={noticeDismissed} />
      <main className="flex-1 px-4 py-6">
        <Outlet />
      </main>
      <Footer />
    </div>
  );
}
