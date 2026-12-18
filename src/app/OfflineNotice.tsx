import { useOnlineStatus } from '../lib/useOnlineStatus';

/** A small line under the header while the browser is offline; saved months still render. */
export function OfflineNotice() {
  const online = useOnlineStatus();

  if (online) return null;

  return (
    <p role="status" className="m-0 bg-bg-subtle px-4 py-2 text-secondary text-text-muted">
      Offline. Showing saved events.
    </p>
  );
}
