import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { SessionProvider } from '../features/auth';
import { isEventRangeQuery } from '../features/events';
import { createQueryClient, persistQueryCache, restoreQueryCache } from '../lib/queryClient';
import type { AppSupabaseClient } from '../lib/supabase';

interface ProvidersProps {
  client: AppSupabaseClient;
  queryClient?: QueryClient;
  /** Keep calendar data on this device so recent months render offline. Off unless asked for. */
  persistCache?: boolean;
  children: ReactNode;
}

/** Local storage can throw (blocked cookies, private mode); persistence is then skipped. */
function cacheStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function Providers({ client, queryClient, persistCache = false, children }: ProvidersProps) {
  const [ownQueryClient] = useState(() => {
    const created = createQueryClient();
    const storage = persistCache ? cacheStorage() : null;
    // Restore before the first render so views start with the saved months.
    if (storage) restoreQueryCache(created, { storage, shouldPersist: isEventRangeQuery });
    return created;
  });
  const activeClient = queryClient ?? ownQueryClient;

  useEffect(() => {
    const storage = persistCache ? cacheStorage() : null;
    if (!storage) return;
    return persistQueryCache(activeClient, { storage, shouldPersist: isEventRangeQuery });
  }, [activeClient, persistCache]);

  return (
    <QueryClientProvider client={activeClient}>
      <SessionProvider client={client}>{children}</SessionProvider>
    </QueryClientProvider>
  );
}
