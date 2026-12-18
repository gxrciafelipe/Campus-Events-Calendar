import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Query, QueryClient } from '@tanstack/react-query';
import type { InstantRange } from '../../lib/dates';
import { PERSIST_MAX_AGE_MS } from '../../lib/queryClient';
import { isOnline } from '../../lib/useOnlineStatus';
import type { AppSupabaseClient } from '../../lib/supabase';
import { useSession, useSupabase } from '../auth';
import { EventsQueryError, toEventsQueryError } from './types';
import type { EventDetail, EventListItem, EventsInRange } from './types';

const ANONYMOUS = 'anonymous';

export const queryKeys = {
  all: ['events'] as const,
  range: (userId: string | null, range: InstantRange) =>
    [
      'events',
      'range',
      userId ?? ANONYMOUS,
      range.start.toISOString(),
      range.end.toISOString(),
    ] as const,
  /** Every range cached for one viewer: the prefix `range` keys start with. */
  ranges: (userId: string | null) => ['events', 'range', userId ?? ANONYMOUS] as const,
  detail: (id: string) => ['events', 'detail', id] as const,
  /** Whether one user is going to one event. */
  going: (userId: string, eventId: string) => ['events', 'going', userId, eventId] as const,
  /** Whether one user may manage one event (an admin or a member of its organization). */
  canManage: (userId: string, eventId: string) =>
    ['events', 'can-manage', userId, eventId] as const,
};

/** Range queries are the ones saved on the device so recently viewed months render offline. */
export function isEventRangeQuery(query: Query): boolean {
  return query.queryKey[0] === queryKeys.all[0] && query.queryKey[1] === 'range';
}

/** Keep in step with `EventListItem`. */
export const LIST_COLUMNS =
  'id, title, starts_at, ends_at, status, going_count, location, organization:organizations(label, color_key)';

const DETAIL_COLUMNS =
  '*, organization:organizations(id, name, label, color_key, is_archived), category:categories(id, slug, name), hosts:event_hosts(user_id, display_name)';

/** Events that overlap the half-open range: they start before it ends and end after it starts. */
async function fetchEvents(client: AppSupabaseClient, range: InstantRange) {
  const { data, error } = await client
    .from('events')
    .select(LIST_COLUMNS)
    .lt('starts_at', range.end.toISOString())
    .gt('ends_at', range.start.toISOString())
    .order('starts_at', { ascending: true });
  if (error) throw toEventsQueryError(error);
  return data satisfies EventListItem[];
}

/** The user's own RSVP rows for events overlapping the range. One query, filtered through the event. */
async function fetchGoingIds(client: AppSupabaseClient, userId: string, range: InstantRange) {
  const { data, error } = await client
    .from('rsvps')
    .select('event_id, events!inner(starts_at, ends_at)')
    .eq('user_id', userId)
    .lt('events.starts_at', range.end.toISOString())
    .gt('events.ends_at', range.start.toISOString());
  if (error) throw toEventsQueryError(error);
  return data.map((row) => row.event_id);
}

export async function fetchEventsInRange(
  client: AppSupabaseClient,
  userId: string | null,
  range: InstantRange,
): Promise<EventsInRange> {
  try {
    const [events, goingIds] = await Promise.all([
      fetchEvents(client, range),
      userId === null ? Promise.resolve<string[]>([]) : fetchGoingIds(client, userId, range),
    ]);
    return { events, goingIds };
  } catch (error) {
    throw toEventsQueryError(error);
  }
}

export async function fetchEvent(client: AppSupabaseClient, id: string): Promise<EventDetail> {
  try {
    const { data, error } = await client
      .from('events')
      .select(DETAIL_COLUMNS)
      .eq('id', id)
      .maybeSingle();
    if (error) throw toEventsQueryError(error);
    if (!data)
      throw new EventsQueryError('not-found', 'This event does not exist or is not public.');
    return data;
  } catch (error) {
    throw toEventsQueryError(error);
  }
}

/**
 * Only dropped connections are worth a retry; permission and not-found answers will not change.
 * While the browser is offline a retry cannot succeed and would leave the view loading, so the
 * error shows at once.
 */
function retryNetworkOnce(failureCount: number, error: Error): boolean {
  return (
    error instanceof EventsQueryError && error.kind === 'network' && failureCount < 1 && isOnline()
  );
}

/**
 * Try the request even when the browser says it is offline: saved data then stays on screen and
 * a month that was never saved fails with an error instead of waiting for a connection.
 */
const OFFLINE_FIRST = 'offlineFirst' as const;

/** The signed-in user's id, null when signed out, `undefined` while the session loads. */
function useUserId(): string | null | undefined {
  const session = useSession();
  if (session.status === 'loading') return undefined;
  return session.status === 'signed-in' ? session.user.id : null;
}

/** Events overlapping `range`, plus which of them the signed-in user is going to. */
export function useEventsInRange(range: InstantRange) {
  const client = useSupabase();
  const userId = useUserId();

  return useQuery<EventsInRange, EventsQueryError>({
    queryKey: queryKeys.range(userId ?? null, range),
    enabled: userId !== undefined,
    networkMode: OFFLINE_FIRST,
    // Kept in memory as long as it is saved on the device, so it is not dropped mid-session.
    gcTime: PERSIST_MAX_AGE_MS,
    retry: retryNetworkOnce,
    queryFn: () => fetchEventsInRange(client, userId ?? null, range),
  });
}

/** One event with its organization, category and hosts. Disabled until there is an id. */
export function useEvent(id: string | undefined) {
  const client = useSupabase();

  return useQuery<EventDetail, EventsQueryError>({
    queryKey: queryKeys.detail(id ?? ''),
    enabled: id !== undefined && id !== '',
    networkMode: OFFLINE_FIRST,
    retry: retryNetworkOnce,
    queryFn: () => fetchEvent(client, id ?? ''),
  });
}

/** Whether the signed-in user is going to the event. Disabled while signed out. */
export function useIsGoing(eventId: string) {
  const client = useSupabase();
  const userId = useUserId() ?? null;

  return useQuery<boolean, EventsQueryError>({
    queryKey: queryKeys.going(userId ?? ANONYMOUS, eventId),
    enabled: userId !== null,
    networkMode: OFFLINE_FIRST,
    retry: retryNetworkOnce,
    queryFn: async () => {
      if (userId === null) return false;
      const { error, data } = await client
        .from('rsvps')
        .select('event_id')
        .eq('event_id', eventId)
        .eq('user_id', userId)
        .maybeSingle();
      if (error) throw toEventsQueryError(error);
      return data !== null;
    },
  });
}

/**
 * Whether the signed-in user can manage the event, as the database answers it (`can_manage_event`).
 * False while signed out, while loading and when the check fails: the link it gates stays hidden.
 */
export function useCanManageEvent(eventId: string): boolean {
  const client = useSupabase();
  const userId = useUserId() ?? null;

  const query = useQuery<boolean, EventsQueryError>({
    queryKey: queryKeys.canManage(userId ?? ANONYMOUS, eventId),
    enabled: userId !== null,
    retry: retryNetworkOnce,
    queryFn: async () => {
      const { data, error } = await client.rpc('can_manage_event', { event_id: eventId });
      if (error) throw toEventsQueryError(error);
      return data;
    },
  });
  return query.data === true;
}

/** The public URL of a flyer in the `flyers` bucket, or null when the event has none. */
export function useFlyerUrl(path: string | null): string | null {
  const client = useSupabase();
  if (path === null) return null;
  return client.storage.from('flyers').getPublicUrl(path).data.publicUrl;
}

type IdleHandle = { cancel: () => void };

/** Runs `task` when the browser is idle, falling back to a short timeout where that is unsupported. */
function whenIdle(task: () => void): IdleHandle {
  if (typeof window.requestIdleCallback === 'function') {
    const handle = window.requestIdleCallback(task);
    const cancel = window.cancelIdleCallback.bind(window);
    return { cancel: () => cancel(handle) };
  }
  const handle = window.setTimeout(task, 200);
  return { cancel: () => window.clearTimeout(handle) };
}

function prefetchRange(
  queryClient: QueryClient,
  client: AppSupabaseClient,
  userId: string | null,
  range: InstantRange,
) {
  return queryClient.prefetchQuery({
    queryKey: queryKeys.range(userId, range),
    gcTime: PERSIST_MAX_AGE_MS,
    queryFn: () => fetchEventsInRange(client, userId, range),
  });
}

/**
 * Warms the cache for neighbouring ranges (typically the previous and next) once the browser
 * is idle, so stepping to them renders instantly. Failures are ignored: the view will fetch
 * the range itself and show the error there.
 */
export function usePrefetchRange(ranges: readonly InstantRange[]) {
  const client = useSupabase();
  const queryClient = useQueryClient();
  const userId = useUserId();
  const signature = ranges.map((r) => `${r.start.toISOString()}/${r.end.toISOString()}`).join('|');

  useEffect(() => {
    if (userId === undefined || signature === '') return;
    const idle = whenIdle(() => {
      for (const part of signature.split('|')) {
        const [start, end] = part.split('/');
        if (start === undefined || end === undefined) continue;
        void prefetchRange(queryClient, client, userId, {
          start: new Date(start),
          end: new Date(end),
        });
      }
    });
    return () => idle.cancel();
  }, [client, queryClient, userId, signature]);
}
