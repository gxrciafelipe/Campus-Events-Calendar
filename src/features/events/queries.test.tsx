import { screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dayRange, monthGrid } from '../../lib/dates';
import { renderWithProviders } from '../../test/renderWithProviders';
import { makeSession, makeUser } from '../../test/supabaseMock';
import { queryKeys, useEvent, useEventsInRange, usePrefetchRange } from './queries';
import { EventsQueryError, toEventsQueryError } from './types';

const range = monthGrid('2026-03').range;
const signedIn = makeSession(makeUser({ id: 'user-7' }));

function listItem(id: string, title: string) {
  return {
    id,
    title,
    starts_at: '2026-03-10T23:00:00Z',
    ends_at: '2026-03-11T01:00:00Z',
    status: 'published',
    going_count: 3,
    location: 'Student Center',
    organization: { label: 'RA event', color_key: 'blue' },
  };
}

function RangeView() {
  const query = useEventsInRange(range);
  if (query.isError) return <p>{`error:${query.error.kind}:${query.error.message}`}</p>;
  if (!query.data) return <p>{query.fetchStatus === 'idle' ? 'idle' : 'loading'}</p>;
  const going = query.data.goingIds.join(',');
  return (
    <p>{`${query.data.events.map((event) => event.title).join(',')} | going:${going || 'none'}`}</p>
  );
}

function EventView({ id }: { id: string | undefined }) {
  const query = useEvent(id);
  if (query.isError) return <p>{`error:${query.error.kind}`}</p>;
  if (!query.data) return <p>{query.fetchStatus === 'idle' ? 'idle' : 'loading'}</p>;
  return (
    <p>{`${query.data.title} / ${query.data.category.name} / ${query.data.hosts.map((h) => h.display_name).join(',')}`}</p>
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useEventsInRange', () => {
  it('asks for events overlapping the range, in start order, with only the list fields', async () => {
    const { mock } = renderWithProviders(<RangeView />, {
      supabase: {
        initialSession: null,
        tables: { events: { data: [listItem('e1', 'Movie night')], error: null } },
      },
    });

    expect(await screen.findByText('Movie night | going:none')).toBeInTheDocument();

    const calls = mock.queryCalls.filter((call) => call.table === 'events');
    expect(calls).toEqual([
      {
        table: 'events',
        method: 'select',
        args: [
          'id, title, starts_at, ends_at, status, going_count, location, organization:organizations(label, color_key)',
        ],
      },
      { table: 'events', method: 'lt', args: ['starts_at', range.end.toISOString()] },
      { table: 'events', method: 'gt', args: ['ends_at', range.start.toISOString()] },
      { table: 'events', method: 'order', args: ['starts_at', { ascending: true }] },
    ]);
  });

  it('does not read rsvps when signed out', async () => {
    const { mock } = renderWithProviders(<RangeView />, {
      supabase: { initialSession: null, tables: { events: { data: [], error: null } } },
    });

    expect(await screen.findByText('| going:none')).toBeInTheDocument();
    expect(mock.fromCalls).toEqual(['events']);
  });

  it('merges the signed-in user’s own going ids with one extra query on rsvps', async () => {
    const { mock } = renderWithProviders(<RangeView />, {
      supabase: {
        initialSession: signedIn,
        tables: {
          events: { data: [listItem('e1', 'Movie night'), listItem('e2', 'Trivia')], error: null },
          rsvps: { data: [{ event_id: 'e2' }], error: null },
        },
      },
    });

    expect(await screen.findByText('Movie night,Trivia | going:e2')).toBeInTheDocument();
    expect(mock.fromCalls.filter((table) => table === 'rsvps')).toHaveLength(1);
    expect(mock.eqCalls).toContainEqual(['user_id', 'user-7']);
    const rsvpBounds = mock.queryCalls.filter(
      (call) => call.table === 'rsvps' && call.method !== 'select',
    );
    expect(rsvpBounds.map((call) => call.args)).toEqual([
      ['events.starts_at', range.end.toISOString()],
      ['events.ends_at', range.start.toISOString()],
    ]);
  });

  it('waits for the session before querying', async () => {
    const { mock } = renderWithProviders(<RangeView />, {
      supabase: { tables: { events: { data: [], error: null } } },
    });

    expect(await screen.findByText('idle')).toBeInTheDocument();
    expect(mock.fromCalls).toEqual([]);
  });

  it('surfaces a typed error', async () => {
    renderWithProviders(<RangeView />, {
      supabase: {
        initialSession: null,
        tables: { events: { data: null, error: { message: 'denied', code: '42501' } } },
      },
    });

    expect(await screen.findByText('error:permission:denied')).toBeInTheDocument();
  });

  it('surfaces a failing rsvps query too', async () => {
    renderWithProviders(<RangeView />, {
      supabase: {
        initialSession: signedIn,
        tables: {
          events: { data: [], error: null },
          rsvps: { data: null, error: { message: 'boom' } },
        },
      },
    });

    expect(await screen.findByText('error:unknown:boom')).toBeInTheDocument();
  });

  it('keeps ranges for different users apart', () => {
    expect(queryKeys.range('a', range)).not.toEqual(queryKeys.range(null, range));
    expect(queryKeys.range(null, range)).not.toEqual(queryKeys.range(null, dayRange('2026-03-10')));
  });
});

describe('useEvent', () => {
  const detail = {
    ...listItem('e1', 'Movie night'),
    category: { id: 'c1', slug: 'social', name: 'Social' },
    hosts: [{ user_id: 'h1', display_name: 'Ada' }],
  };

  it('loads the full event with category and hosts', async () => {
    const { mock } = renderWithProviders(<EventView id="e1" />, {
      supabase: { initialSession: null, tables: { events: { data: detail, error: null } } },
    });

    expect(await screen.findByText('Movie night / Social / Ada')).toBeInTheDocument();
    expect(mock.eqCalls).toEqual([['id', 'e1']]);
  });

  it('reports not-found when no row is visible', async () => {
    renderWithProviders(<EventView id="missing" />, {
      supabase: { initialSession: null, tables: { events: { data: null, error: null } } },
    });

    expect(await screen.findByText('error:not-found')).toBeInTheDocument();
  });

  it('does not query without an id', async () => {
    const { mock } = renderWithProviders(<EventView id={undefined} />, {
      supabase: { initialSession: null },
    });

    expect(await screen.findByText('idle')).toBeInTheDocument();
    expect(mock.fromCalls).toEqual([]);
  });
});

describe('usePrefetchRange', () => {
  const previous = monthGrid('2026-02').range;
  const next = monthGrid('2026-04').range;

  function Prefetcher() {
    usePrefetchRange([previous, next]);
    return null;
  }

  it('prefetches the previous and next ranges only once the browser is idle', async () => {
    const queued: Array<() => void> = [];
    vi.stubGlobal('requestIdleCallback', (task: () => void) => queued.push(task));
    vi.stubGlobal('cancelIdleCallback', vi.fn());

    const { mock, queryClient } = renderWithProviders(<Prefetcher />, {
      supabase: { initialSession: null, tables: { events: { data: [], error: null } } },
    });

    await waitFor(() => expect(queued).toHaveLength(1));
    expect(mock.fromCalls).toEqual([]);

    queued[0]?.();

    await waitFor(() => {
      expect(queryClient.getQueryData(queryKeys.range(null, previous))).toEqual({
        events: [],
        goingIds: [],
      });
      expect(queryClient.getQueryData(queryKeys.range(null, next))).toBeDefined();
    });
    expect(mock.fromCalls).toEqual(['events', 'events']);
  });

  it('falls back to a timer where requestIdleCallback is missing', async () => {
    vi.stubGlobal('requestIdleCallback', undefined);

    const { queryClient } = renderWithProviders(<Prefetcher />, {
      supabase: { initialSession: null, tables: { events: { data: [], error: null } } },
    });

    await waitFor(() =>
      expect(queryClient.getQueryData(queryKeys.range(null, next))).toBeDefined(),
    );
  });

  it('leaves a range that fails to prefetch uncached and does not throw', async () => {
    vi.stubGlobal('requestIdleCallback', undefined);

    const { mock, queryClient } = renderWithProviders(<Prefetcher />, {
      supabase: {
        initialSession: null,
        tables: { events: { data: null, error: { message: 'down' } } },
      },
    });

    await waitFor(() => expect(mock.fromCalls).toHaveLength(2));
    expect(queryClient.getQueryData(queryKeys.range(null, next))).toBeUndefined();
  });
});

describe('useEventsInRange offline', () => {
  const NETWORK_DOWN = { data: null, error: { message: 'TypeError: Failed to fetch' } };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Reads data first, as the calendar views do, so a failed refresh never hides saved events. */
  function SavedFirstView() {
    const query = useEventsInRange(range);
    if (query.data) return <p>{query.data.events.map((event) => event.title).join(',')}</p>;
    if (query.isError) return <p>{`error:${query.error.kind}`}</p>;
    return <p>loading</p>;
  }

  it('keeps showing the saved range when the refresh cannot reach the network', async () => {
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    const { mock } = renderWithProviders(<SavedFirstView />, {
      seedCache: (queryClient) => {
        // Saved long ago, so it counts as stale and a refresh is attempted.
        queryClient.setQueryData(
          queryKeys.range(null, range),
          { events: [listItem('e1', 'Saved movie night')], goingIds: [] },
          { updatedAt: 0 },
        );
      },
      supabase: { initialSession: null, tables: { events: NETWORK_DOWN } },
    });

    await waitFor(() => expect(mock.fromCalls).toContain('events'));
    expect(screen.getByText('Saved movie night')).toBeInTheDocument();
  });

  it('shows an error at once for a range that was never saved, instead of loading forever', async () => {
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    renderWithProviders(<SavedFirstView />, {
      supabase: { initialSession: null, tables: { events: NETWORK_DOWN } },
    });

    expect(await screen.findByText('error:network')).toBeInTheDocument();
  });
});

describe('toEventsQueryError', () => {
  it.each([
    [{ code: '42501', message: 'permission denied' }, 'permission'],
    [{ code: 'PGRST116', message: 'no rows' }, 'not-found'],
    [{ code: '', message: 'TypeError: Failed to fetch' }, 'network'],
    [{ code: '500', message: 'oops' }, 'unknown'],
    [new Error('plain'), 'unknown'],
    ['nonsense', 'unknown'],
  ])('classifies %j as %s', (input, kind) => {
    const error = toEventsQueryError(input);
    expect(error).toBeInstanceOf(EventsQueryError);
    expect(error.kind).toBe(kind);
  });

  it('returns an existing EventsQueryError unchanged', () => {
    const original = new EventsQueryError('not-found', 'gone');
    expect(toEventsQueryError(original)).toBe(original);
  });
});
