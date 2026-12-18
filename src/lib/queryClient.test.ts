import type { Query } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createQueryClient,
  PERSIST_KEY,
  PERSIST_MAX_AGE_MS,
  persistQueryCache,
  restoreQueryCache,
} from './queryClient';

describe('createQueryClient', () => {
  it('uses a 60 second stale time, one retry and refetch on window focus', () => {
    const defaults = createQueryClient().getDefaultOptions().queries;
    expect(defaults?.staleTime).toBe(60_000);
    expect(defaults?.retry).toBe(1);
    expect(defaults?.refetchOnWindowFocus).toBe(true);
  });
});

describe('query persistence', () => {
  const KEY = ['events', 'range', 'anonymous', 'a', 'b'];
  const OTHER = ['events', 'detail', 'e1'];
  const shouldPersist = (query: Query) => query.queryKey[1] === 'range';

  function makeStorage(initial?: string) {
    const items = new Map<string, string>(initial === undefined ? [] : [[PERSIST_KEY, initial]]);
    return {
      items,
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
      removeItem: (key: string) => void items.delete(key),
    };
  }

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('saves only the queries it is asked to, and restores them into a fresh client', () => {
    const storage = makeStorage();
    const source = createQueryClient();
    const stop = persistQueryCache(source, { storage, shouldPersist });
    source.setQueryData(KEY, { events: [{ id: 'e1' }] });
    source.setQueryData(OTHER, { id: 'e1' });
    vi.advanceTimersByTime(1_000);
    stop();

    const target = createQueryClient();
    restoreQueryCache(target, { storage, shouldPersist });

    expect(target.getQueryData(KEY)).toEqual({ events: [{ id: 'e1' }] });
    expect(target.getQueryData(OTHER)).toBeUndefined();
  });

  it('removes the save when the cache is cleared, as signing out does', () => {
    const storage = makeStorage();
    const client = createQueryClient();
    persistQueryCache(client, { storage, shouldPersist });
    client.setQueryData(KEY, { events: [] });
    vi.advanceTimersByTime(1_000);
    expect(storage.items.has(PERSIST_KEY)).toBe(true);

    client.clear();
    vi.advanceTimersByTime(1_000);

    expect(storage.items.has(PERSIST_KEY)).toBe(false);
  });

  it('ignores and removes a save that is too old', () => {
    const storage = makeStorage();
    const client = createQueryClient();
    const stop = persistQueryCache(client, { storage, shouldPersist, now: () => 0 });
    client.setQueryData(KEY, { events: [] });
    vi.advanceTimersByTime(1_000);
    stop();

    const target = createQueryClient();
    restoreQueryCache(target, { storage, shouldPersist, now: () => PERSIST_MAX_AGE_MS + 1 });

    expect(target.getQueryData(KEY)).toBeUndefined();
    expect(storage.items.has(PERSIST_KEY)).toBe(false);
  });

  it.each([['not json'], ['{"version":999,"savedAt":0,"state":{"queries":[]}}'], ['null']])(
    'starts empty from an unreadable save: %s',
    (saved) => {
      const storage = makeStorage(saved);
      const target = createQueryClient();

      expect(() => {
        restoreQueryCache(target, { storage, shouldPersist });
      }).not.toThrow();
      expect(target.getQueryCache().getAll()).toHaveLength(0);
    },
  );

  it('keeps working when storage refuses to save', () => {
    const storage = {
      ...makeStorage(),
      setItem: () => {
        throw new Error('quota');
      },
    };
    const client = createQueryClient();
    persistQueryCache(client, { storage, shouldPersist });

    client.setQueryData(KEY, { events: [] });

    expect(() => vi.advanceTimersByTime(1_000)).not.toThrow();
  });
});
