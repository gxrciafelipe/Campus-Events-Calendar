import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { authKeys, useSession, useSupabase } from '../auth';
import type { Profile } from '../auth';
import {
  EVENT_LIST_COLUMNS,
  eventQueryKeys,
  EventsQueryError,
  toEventsQueryError,
} from '../events';
import type { EventListItem } from '../events';
import type { AppSupabaseClient } from '../../lib/supabase';

/**
 * The event lists sit under the events key prefix, so marking or unmarking "going" anywhere
 * (which invalidates that prefix) makes them refetch the next time the profile is shown.
 */
export const profileKeys = {
  going: (userId: string) => [...eventQueryKeys.all, 'profile', 'going', userId] as const,
  hosting: (userId: string) => [...eventQueryKeys.all, 'profile', 'hosting', userId] as const,
  organizations: (userId: string) => ['profile', 'organizations', userId] as const,
  attended: (userId: string) => [...eventQueryKeys.all, 'profile', 'attended', userId] as const,
  badges: (userId: string) => ['profile', 'badges', userId] as const,
  person: (personId: string) => ['people', personId] as const,
  personAttended: (personId: string) => ['people', personId, 'attended'] as const,
  personBadges: (personId: string) => ['people', personId, 'badges'] as const,
};

/** Another person as their profile page shows them. Never their email or RSVPs. */
export interface Person {
  id: string;
  display_name: string;
  show_attended: boolean;
}

/** An event a host checked the person in to: title and date only. */
export interface PersonAttendedEvent {
  event_id: string;
  title: string;
  starts_at: string;
  ends_at: string;
}

/** Postgres "invalid text representation": an id in the address that is not a uuid. */
const NOT_A_UUID = '22P02';

export interface BadgeDefinition {
  id: string;
  name: string;
  threshold: number;
}

export interface EarnedBadge extends BadgeDefinition {
  awardedAt: string;
}

export interface MyBadges {
  /** Every badge counted by verified events, lowest threshold first. */
  catalogue: BadgeDefinition[];
  /** The ones the user holds, lowest threshold first. */
  earned: EarnedBadge[];
}

export interface MyOrganization {
  id: string;
  label: string;
  color_key: string;
}

function byStart(a: EventListItem, b: EventListItem): number {
  return a.starts_at.localeCompare(b.starts_at);
}

/** The signed-in user's id, or `null` while signed out or loading. */
function useUserId(): string | null {
  const session = useSession();
  return session.status === 'signed-in' ? session.user.id : null;
}

/** Only dropped connections are worth a retry; permission answers will not change. */
function retryNetworkOnce(failureCount: number, error: Error): boolean {
  return error instanceof EventsQueryError && error.kind === 'network' && failureCount < 1;
}

/** The event behind an RSVP or host row; `!inner` lets the query filter on the event's end. */
const EMBEDDED_EVENT = `event_id, events!inner(${EVENT_LIST_COLUMNS})` as const;

async function fetchGoing(client: AppSupabaseClient, userId: string): Promise<EventListItem[]> {
  const { data, error } = await client
    .from('rsvps')
    .select(EMBEDDED_EVENT)
    .eq('user_id', userId)
    .gt('events.ends_at', new Date().toISOString());
  if (error) throw toEventsQueryError(error);
  return data.map((row) => row.events).sort(byStart);
}

/** Events the user hosts or created that have not ended, each listed once. */
async function fetchHosting(client: AppSupabaseClient, userId: string): Promise<EventListItem[]> {
  const now = new Date().toISOString();
  const [hosted, created] = await Promise.all([
    client
      .from('event_hosts')
      .select(EMBEDDED_EVENT)
      .eq('user_id', userId)
      .gt('events.ends_at', now),
    client.from('events').select(EVENT_LIST_COLUMNS).eq('created_by', userId).gt('ends_at', now),
  ]);
  if (hosted.error) throw toEventsQueryError(hosted.error);
  if (created.error) throw toEventsQueryError(created.error);
  const byId = new Map<string, EventListItem>();
  for (const event of [...hosted.data.map((row) => row.events), ...created.data]) {
    byId.set(event.id, event);
  }
  return [...byId.values()].sort(byStart);
}

/** Upcoming events the user marked "going", soonest first. */
export function useGoingEvents() {
  const client = useSupabase();
  const userId = useUserId();

  return useQuery<EventListItem[], EventsQueryError>({
    queryKey: profileKeys.going(userId ?? 'none'),
    enabled: userId !== null,
    retry: retryNetworkOnce,
    queryFn: () => fetchGoing(client, userId ?? ''),
  });
}

/** Upcoming events the user hosts or created, soonest first. Pass `enabled` only for org members. */
export function useHostingEvents(enabled: boolean) {
  const client = useSupabase();
  const userId = useUserId();

  return useQuery<EventListItem[], EventsQueryError>({
    queryKey: profileKeys.hosting(userId ?? 'none'),
    enabled: userId !== null && enabled,
    retry: retryNetworkOnce,
    queryFn: () => fetchHosting(client, userId ?? ''),
  });
}

/** The organizations the user belongs to, by label. Empty for a plain user. */
export function useMyOrganizations() {
  const client = useSupabase();
  const userId = useUserId();

  return useQuery<MyOrganization[], EventsQueryError>({
    queryKey: profileKeys.organizations(userId ?? 'none'),
    enabled: userId !== null,
    retry: retryNetworkOnce,
    queryFn: async () => {
      const { data, error } = await client
        .from('memberships')
        .select('organization:organizations(id, label, color_key)')
        .eq('user_id', userId ?? '');
      if (error) throw toEventsQueryError(error);
      return data.map((row) => row.organization).sort((a, b) => a.label.localeCompare(b.label));
    },
  });
}

/** Saves a new display name, then refreshes the cached profile. */
export function useUpdateDisplayName() {
  const client = useSupabase();
  const queryClient = useQueryClient();
  const userId = useUserId();

  return useMutation({
    mutationFn: async (displayName: string) => {
      if (userId === null) throw new Error('Not signed in');
      const { error } = await client
        .from('profiles')
        .update({ display_name: displayName })
        .eq('id', userId);
      if (error) throw error;
    },
    onSuccess: () => {
      if (userId === null) return;
      return queryClient.invalidateQueries({ queryKey: authKeys.profile(userId) });
    },
  });
}

/**
 * Turns "Show my attended events on my profile" on or off for the signed-in user. The checkbox
 * moves at once and moves back if the write fails.
 */
export function useUpdateShowAttended() {
  const client = useSupabase();
  const queryClient = useQueryClient();
  const userId = useUserId();
  const key = authKeys.profile(userId ?? 'none');

  return useMutation<undefined, Error, boolean, { previous: Profile | undefined }>({
    // Fail at once while offline, like the Going button, instead of waiting for a connection.
    networkMode: 'always',
    mutationFn: async (show) => {
      if (userId === null) throw new Error('Not signed in');
      const { error } = await client
        .from('profiles')
        .update({ show_attended: show })
        .eq('id', userId);
      if (error) throw toEventsQueryError(error);
      return undefined;
    },
    onMutate: async (show) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<Profile>(key);
      queryClient.setQueryData<Profile>(key, (profile) =>
        profile ? { ...profile, show_attended: show } : profile,
      );
      return { previous };
    },
    onError: (_error, _show, context) => {
      queryClient.setQueryData(key, context?.previous);
    },
  });
}

/** One person's name and setting, by id. `null` when there is no such person. */
export function usePerson(personId: string) {
  const client = useSupabase();

  return useQuery<Person | null, EventsQueryError>({
    queryKey: profileKeys.person(personId),
    retry: retryNetworkOnce,
    queryFn: async () => {
      const { data, error } = await client.rpc('person_profile', { person_id: personId });
      if (error?.code === NOT_A_UUID) return null;
      if (error) throw toEventsQueryError(error);
      return data[0] ?? null;
    },
  });
}

/** The events a person shows as attended, newest first. Pass `enabled` only when they show them. */
export function usePersonAttended(personId: string, enabled: boolean) {
  const client = useSupabase();

  return useQuery<PersonAttendedEvent[], EventsQueryError>({
    queryKey: profileKeys.personAttended(personId),
    enabled,
    retry: retryNetworkOnce,
    queryFn: async () => {
      const { data, error } = await client.rpc('person_attended_events', { person_id: personId });
      if (error) throw toEventsQueryError(error);
      return data;
    },
  });
}

/** The badges a person shows, lowest first. Pass `enabled` only when they show them. */
export function usePersonBadges(personId: string, enabled: boolean) {
  const client = useSupabase();

  return useQuery<EarnedBadge[], EventsQueryError>({
    queryKey: profileKeys.personBadges(personId),
    enabled,
    retry: retryNetworkOnce,
    queryFn: async () => {
      const { data, error } = await client.rpc('person_badges', { person_id: personId });
      if (error) throw toEventsQueryError(error);
      return data.map((badge) => ({
        id: badge.badge_id,
        name: badge.name,
        threshold: badge.threshold,
        awardedAt: badge.awarded_at,
      }));
    },
  });
}

/** Events the user was verified at, newest first. Verified rows only exist for real attendance. */
export function useAttendedEvents() {
  const client = useSupabase();
  const userId = useUserId();

  return useQuery<EventListItem[], EventsQueryError>({
    queryKey: profileKeys.attended(userId ?? 'none'),
    enabled: userId !== null,
    retry: retryNetworkOnce,
    queryFn: async () => {
      const { data, error } = await client
        .from('attendance_verifications')
        .select(`event_id, events!inner(${EVENT_LIST_COLUMNS})`)
        .eq('user_id', userId ?? '');
      if (error) throw toEventsQueryError(error);
      return data.map((row) => row.events).sort((a, b) => byStart(b, a));
    },
  });
}

/** The badge catalogue and the badges the user holds. */
export function useMyBadges() {
  const client = useSupabase();
  const userId = useUserId();

  return useQuery<MyBadges, EventsQueryError>({
    queryKey: profileKeys.badges(userId ?? 'none'),
    enabled: userId !== null,
    retry: retryNetworkOnce,
    queryFn: async () => {
      const [badges, held] = await Promise.all([
        client
          .from('badges')
          .select('id, name, threshold')
          .eq('rule_type', 'verified_count')
          .order('threshold', { ascending: true }),
        client
          .from('user_badges')
          .select('badge_id, awarded_at')
          .eq('user_id', userId ?? ''),
      ]);
      if (badges.error) throw toEventsQueryError(badges.error);
      if (held.error) throw toEventsQueryError(held.error);
      const catalogue = [...badges.data].sort((a, b) => a.threshold - b.threshold);
      const awardedAt = new Map(held.data.map((row) => [row.badge_id, row.awarded_at]));
      const earned = catalogue.flatMap((badge) => {
        const at = awardedAt.get(badge.id);
        return at === undefined ? [] : [{ ...badge, awardedAt: at }];
      });
      return { catalogue, earned };
    },
  });
}
