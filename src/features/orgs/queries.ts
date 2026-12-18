import { useQuery } from '@tanstack/react-query';
import type { AppSupabaseClient } from '../../lib/supabase';
import { useProfile, useSession, useSupabase } from '../auth';
import { eventQueryKeys, EventsQueryError, toEventsQueryError } from '../events';
import type { Membership, OrgEvent } from './types';

/**
 * The event list sits under the events key prefix, so anything that saves, cancels or deletes an
 * event (which invalidates that prefix) makes it refetch.
 */
export const orgsKeys = {
  memberships: (userId: string) => ['orgs', 'memberships', userId] as const,
  /** What the member area lists: every organization for an admin, the user's own for anyone else. */
  accessible: (userId: string, isAdmin: boolean) =>
    ['orgs', 'accessible', userId, isAdmin] as const,
  events: (organizationId: string) =>
    [...eventQueryKeys.all, 'organization', organizationId] as const,
  /** Outside the events prefix on purpose: names are never saved on the device with the calendar. */
  attendees: (eventId: string) => ['orgs', 'attendees', eventId] as const,
};

/** Keep in step with `OrgEvent`. */
const EVENT_COLUMNS = 'id, title, starts_at, ends_at, status, location';

/** Only dropped connections are worth a retry; permission answers will not change. */
function retryNetworkOnce(failureCount: number, error: Error): boolean {
  return error instanceof EventsQueryError && error.kind === 'network' && failureCount < 1;
}

/** The signed-in user's id, or `null` while signed out or loading. */
function useUserId(): string | null {
  const session = useSession();
  return session.status === 'signed-in' ? session.user.id : null;
}

async function fetchMemberships(client: AppSupabaseClient, userId: string): Promise<Membership[]> {
  const { data, error } = await client
    .from('memberships')
    .select('organization:organizations(id, name, label, color_key, is_archived)')
    .eq('user_id', userId);
  if (error) throw toEventsQueryError(error);
  return data.map((row) => row.organization).sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The organizations the signed-in user belongs to, by name. The account menu, the route guard and
 * the member area all read this one cached answer.
 */
export function useMemberships() {
  const client = useSupabase();
  const userId = useUserId();

  return useQuery<Membership[], EventsQueryError>({
    queryKey: orgsKeys.memberships(userId ?? 'none'),
    enabled: userId !== null,
    retry: retryNetworkOnce,
    queryFn: () => fetchMemberships(client, userId ?? ''),
  });
}

async function fetchAllOrganizations(client: AppSupabaseClient): Promise<Membership[]> {
  const { data, error } = await client
    .from('organizations')
    .select('id, name, label, color_key, is_archived')
    .order('name', { ascending: true });
  if (error) throw toEventsQueryError(error);
  return data;
}

/**
 * The organizations the member area opens: every one for an admin, who needs no membership, and
 * the user's own for anyone else. The route guard and the area's pages read this one cached answer.
 * It waits for the profile to settle; a profile that fails to load counts as not an admin, which
 * only narrows the list (the database allows the same, whatever this screen shows).
 */
export function useAccessibleOrganizations() {
  const client = useSupabase();
  const userId = useUserId();
  const profile = useProfile();
  const isAdmin = profile.data?.role === 'admin';

  return useQuery<Membership[], EventsQueryError>({
    queryKey: orgsKeys.accessible(userId ?? 'none', isAdmin),
    enabled: userId !== null && !profile.isPending,
    retry: retryNetworkOnce,
    queryFn: () =>
      isAdmin ? fetchAllOrganizations(client) : fetchMemberships(client, userId ?? ''),
  });
}

async function fetchOrgEvents(
  client: AppSupabaseClient,
  organizationId: string,
): Promise<OrgEvent[]> {
  const { data, error } = await client
    .from('events')
    .select(EVENT_COLUMNS)
    .eq('organization_id', organizationId)
    .order('starts_at', { ascending: true });
  if (error) throw toEventsQueryError(error);
  return data;
}

/** Every event of one organization, drafts and cancelled ones included. Row-level security lets members read them. */
export function useOrgEvents(organizationId: string) {
  const client = useSupabase();

  return useQuery<OrgEvent[], EventsQueryError>({
    queryKey: orgsKeys.events(organizationId),
    retry: retryNetworkOnce,
    queryFn: () => fetchOrgEvents(client, organizationId),
  });
}
