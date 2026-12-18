import { dehydrate, hydrate, QueryClient } from '@tanstack/react-query';
import type { DehydratedState, Query } from '@tanstack/react-query';

export const QUERY_STALE_TIME_MS = 60_000;

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: QUERY_STALE_TIME_MS,
        retry: 1,
        refetchOnWindowFocus: true,
      },
    },
  });
}

/** Saved calendar data older than this is ignored and dropped. */
export const PERSIST_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export const PERSIST_KEY = 'campus-events-query-cache';

// Bump when the shape of persisted data changes, so old saves are discarded rather than misread.
const PERSIST_VERSION = 1;
const WRITE_DELAY_MS = 1_000;

type CacheStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface PersistOptions {
  storage: CacheStorage;
  /** Which queries are worth keeping across visits. Only successful ones are ever saved. */
  shouldPersist: (query: Query) => boolean;
  /** Milliseconds since epoch; injectable for tests. */
  now?: () => number;
}

interface PersistedCache {
  version: number;
  savedAt: number;
  state: DehydratedState;
}

function isPersistedCache(value: unknown): value is PersistedCache {
  if (typeof value !== 'object' || value === null) return false;
  const { version, savedAt, state } = value as Partial<PersistedCache>;
  return (
    version === PERSIST_VERSION &&
    typeof savedAt === 'number' &&
    typeof state === 'object' &&
    state !== null &&
    Array.isArray(state.queries)
  );
}

/** Puts saved queries back into the cache. Call before the first render so views start with data. */
export function restoreQueryCache(queryClient: QueryClient, options: PersistOptions): void {
  const now = options.now ?? Date.now;
  try {
    const raw = options.storage.getItem(PERSIST_KEY);
    if (raw === null) return;
    const saved: unknown = JSON.parse(raw);
    if (!isPersistedCache(saved) || now() - saved.savedAt > PERSIST_MAX_AGE_MS) {
      options.storage.removeItem(PERSIST_KEY);
      return;
    }
    const fresh = saved.state.queries.filter(
      (query) => now() - query.state.dataUpdatedAt <= PERSIST_MAX_AGE_MS,
    );
    hydrate(queryClient, { ...saved.state, queries: fresh });
  } catch {
    // Blocked storage or a corrupt save: start with an empty cache.
  }
}

/**
 * Saves the persistable queries to storage shortly after the cache changes, and removes the
 * save when none are left (which is what signing out does: it clears the cache). Returns a
 * function that stops saving.
 */
export function persistQueryCache(queryClient: QueryClient, options: PersistOptions): () => void {
  const now = options.now ?? Date.now;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function save() {
    timer = undefined;
    try {
      const state = dehydrate(queryClient, {
        shouldDehydrateQuery: (query) =>
          query.state.status === 'success' && options.shouldPersist(query),
      });
      if (state.queries.length === 0) {
        options.storage.removeItem(PERSIST_KEY);
        return;
      }
      const saved: PersistedCache = { version: PERSIST_VERSION, savedAt: now(), state };
      options.storage.setItem(PERSIST_KEY, JSON.stringify(saved));
    } catch {
      // Storage full or blocked: the app works the same, it just will not be saved.
    }
  }

  const unsubscribe = queryClient.getQueryCache().subscribe(() => {
    timer ??= setTimeout(save, WRITE_DELAY_MS);
  });

  return () => {
    unsubscribe();
    if (timer !== undefined) clearTimeout(timer);
  };
}
