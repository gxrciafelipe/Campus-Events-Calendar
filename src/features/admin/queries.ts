import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { removeFlyerFolder } from '../../lib/flyers';
import type { AppSupabaseClient } from '../../lib/supabase';
import { useSupabase } from '../auth';
import { eventQueryKeys } from '../events';
import { instagramPostKeys } from '../instagram';
import { AdminQueryError, toAdminQueryError } from './types';
import type {
  AdminEventsPage,
  AdminOrganization,
  AdminReport,
  AdminUser,
  AdminUsersPage,
  EventsFilter,
  MembershipChange,
  OrganizationInput,
  UsersFilter,
} from './types';

export const USERS_PAGE_SIZE = 50;
export const EVENTS_PAGE_SIZE = 50;

export const queryKeys = {
  organizations: ['admin', 'organizations'] as const,
  users: ['admin', 'users'] as const,
  usersList: (filter: UsersFilter) =>
    ['admin', 'users', filter.search, filter.organizationId, filter.page] as const,
  // Under the events prefix, so saving, cancelling or deleting an event refreshes the list.
  eventsList: (filter: EventsFilter) =>
    [
      ...eventQueryKeys.all,
      'admin-list',
      filter.organizationId,
      filter.status,
      filter.page,
    ] as const,
  /** Every report query starts here, so resolving one refreshes both the list and the count. */
  reports: ['admin', 'reports'] as const,
  openReports: ['admin', 'reports', 'open'] as const,
  openReportCount: ['admin', 'reports', 'open-count'] as const,
};

export async function fetchOrganizations(client: AppSupabaseClient): Promise<AdminOrganization[]> {
  try {
    const { data, error } = await client
      .from('organizations')
      .select('*, memberships(count)')
      .order('name', { ascending: true });
    if (error) throw toAdminQueryError(error);
    return data.map(({ memberships, ...organization }) => ({
      ...organization,
      member_count: memberships[0]?.count ?? 0,
    }));
  } catch (error) {
    throw toAdminQueryError(error);
  }
}

/** Only dropped connections are worth a retry; permission answers will not change. */
function retryNetworkOnce(failureCount: number, error: Error): boolean {
  return error instanceof AdminQueryError && error.kind === 'network' && failureCount < 1;
}

/** Every organization, archived ones included, with its member count. */
export function useOrganizations() {
  const client = useSupabase();

  return useQuery<AdminOrganization[], AdminQueryError>({
    queryKey: queryKeys.organizations,
    retry: retryNetworkOnce,
    queryFn: () => fetchOrganizations(client),
  });
}

/** Refetches the admin list, and marks cached events stale: their label or existence may have changed. */
function useRefreshAfterWrite() {
  const queryClient = useQueryClient();
  return async () => {
    void queryClient.invalidateQueries({ queryKey: eventQueryKeys.all });
    await queryClient.invalidateQueries({ queryKey: queryKeys.organizations });
  };
}

export function useCreateOrganization() {
  const client = useSupabase();
  const refresh = useRefreshAfterWrite();

  return useMutation<undefined, AdminQueryError, OrganizationInput>({
    mutationFn: async (input) => {
      const { error } = await client.from('organizations').insert(input);
      if (error) throw toAdminQueryError(error);
      return undefined;
    },
    onSuccess: refresh,
  });
}

interface UpdateOrganization {
  id: string;
  values: Partial<OrganizationInput> & { is_archived?: boolean };
}

/** Edits an organization's name, label and color, or archives and unarchives it. */
export function useUpdateOrganization() {
  const client = useSupabase();
  const refresh = useRefreshAfterWrite();

  return useMutation<undefined, AdminQueryError, UpdateOrganization>({
    mutationFn: async ({ id, values }) => {
      const { error } = await client.from('organizations').update(values).eq('id', id);
      if (error) throw toAdminQueryError(error);
      return undefined;
    },
    onSuccess: refresh,
  });
}

export interface DeletedOrganization {
  /** False when the organization is gone but some of its flyer files could not be removed. */
  flyersRemoved: boolean;
}

/**
 * Permanently deletes the organization; the database cascades to its memberships and events. Its
 * flyer files, the whole folder, go only after that succeeded, so a refused delete never costs an
 * event its flyer. If the files cannot be removed the organization stays deleted and
 * `flyersRemoved` is false.
 */
export function useDeleteOrganization() {
  const client = useSupabase();
  const refresh = useRefreshAfterWrite();

  return useMutation<DeletedOrganization, AdminQueryError, { id: string }>({
    mutationFn: async ({ id }) => {
      const { error } = await client.from('organizations').delete().eq('id', id);
      if (error) throw toAdminQueryError(error);
      try {
        await removeFlyerFolder(client, id);
        return { flyersRemoved: true };
      } catch {
        return { flyersRemoved: false };
      }
    },
    onSuccess: refresh,
  });
}

/** Tries again to remove the files of an organization that is already deleted. */
export function useRemoveOrganizationFlyers() {
  const client = useSupabase();

  return useMutation<undefined, Error, { id: string }>({
    mutationFn: async ({ id }) => {
      await removeFlyerFolder(client, id);
      return undefined;
    },
  });
}

/**
 * Makes a typed search safe inside a PostgREST `or` filter. The term is double-quoted, so commas
 * and parentheses are literal; quotes, backslashes and `%` would end the quote or act as
 * wildcards, so they are dropped.
 */
export function searchPattern(search: string): string {
  return `"%${search.replace(/[%\\"]/g, '').trim()}%"`;
}

interface Listing<Q> {
  or: (filters: string) => Q;
  order: (column: string, options: { ascending: boolean }) => Q;
  range: (from: number, to: number) => Q;
}

/** The search, the stable ordering and the page window, shared by both ways of listing users. */
function narrowUsers<Q extends Listing<Q>>(query: Q, { search, page }: UsersFilter): Q {
  let narrowed = query;
  if (search.trim() !== '') {
    const pattern = searchPattern(search);
    narrowed = narrowed.or(`display_name.ilike.${pattern},email.ilike.${pattern}`);
  }
  const from = (page - 1) * USERS_PAGE_SIZE;
  return narrowed
    .order('display_name', { ascending: true })
    .order('id', { ascending: true })
    .range(from, from + USERS_PAGE_SIZE - 1);
}

interface UserRowData {
  id: string;
  display_name: string;
  email: string;
  memberships: Array<{ organization_id: string }>;
}

function toAdminUser(row: UserRowData): AdminUser {
  return {
    id: row.id,
    display_name: row.display_name,
    email: row.email,
    organization_ids: row.memberships.map((membership) => membership.organization_id),
  };
}

export async function fetchUsers(
  client: AppSupabaseClient,
  filter: UsersFilter,
): Promise<AdminUsersPage> {
  try {
    // memberships has two links to profiles (the member and the admin who added them).
    if (filter.organizationId === null) {
      const { data, error, count } = await narrowUsers(
        client
          .from('profiles')
          .select(
            'id, display_name, email, memberships!memberships_user_id_fkey(organization_id)',
            {
              count: 'exact',
            },
          ),
        filter,
      );
      if (error) throw toAdminQueryError(error);
      return {
        total: count ?? data.length,
        users: data.map(toAdminUser),
      };
    }

    // The inner join keeps only people who belong to the organization; the second embed still
    // lists every organization they belong to.
    const { data, error, count } = await narrowUsers(
      client
        .from('profiles')
        .select(
          'id, display_name, email, memberships!memberships_user_id_fkey(organization_id), member_of:memberships!memberships_user_id_fkey!inner(organization_id)',
          { count: 'exact' },
        )
        .eq('member_of.organization_id', filter.organizationId),
      filter,
    );
    if (error) throw toAdminQueryError(error);
    return {
      total: count ?? data.length,
      users: data.map(toAdminUser),
    };
  } catch (error) {
    throw toAdminQueryError(error);
  }
}

/** One page of everyone with an account. The previous page stays on screen while the next loads. */
export function useAdminUsers(filter: UsersFilter) {
  const client = useSupabase();

  return useQuery<AdminUsersPage, AdminQueryError>({
    queryKey: queryKeys.usersList(filter),
    retry: retryNetworkOnce,
    placeholderData: keepPreviousData,
    queryFn: () => fetchUsers(client, filter),
  });
}

/** The page with one membership added or removed, as the optimistic update shows it. */
function withMembership(
  page: AdminUsersPage,
  { userId, organizationId }: MembershipChange,
  member: boolean,
): AdminUsersPage {
  return {
    ...page,
    users: page.users.map((user) => {
      if (user.id !== userId) return user;
      const others = user.organization_ids.filter((id) => id !== organizationId);
      return { ...user, organization_ids: member ? [...others, organizationId] : others };
    }),
  };
}

/**
 * Shows the change in every cached page at once, and undoes exactly that change if the write
 * fails. Undoing the one change, not restoring a snapshot, keeps a second change made meanwhile.
 */
function useOptimisticMembership(member: boolean) {
  const queryClient = useQueryClient();

  const apply = (change: MembershipChange, becomes: boolean) => {
    queryClient.setQueriesData<AdminUsersPage>({ queryKey: queryKeys.users }, (page) =>
      page ? withMembership(page, change, becomes) : page,
    );
  };

  return {
    onMutate: async (change: MembershipChange) => {
      // A refetch that lands now would overwrite the optimistic state with the old one.
      await queryClient.cancelQueries({ queryKey: queryKeys.users });
      apply(change, member);
    },
    onError: (_error: unknown, change: MembershipChange) => {
      apply(change, !member);
    },
    onSettled: async () => {
      // Hosts are removed with a membership, so cached events may have changed too.
      void queryClient.invalidateQueries({ queryKey: eventQueryKeys.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.organizations });
      await queryClient.invalidateQueries({ queryKey: queryKeys.users });
    },
  };
}

export function useAddMembership() {
  const client = useSupabase();
  const optimistic = useOptimisticMembership(true);

  return useMutation<undefined, AdminQueryError, MembershipChange>({
    mutationFn: async ({ userId, organizationId }) => {
      const { error } = await client
        .from('memberships')
        .insert({ organization_id: organizationId, user_id: userId });
      // Already a member is the state the admin asked for.
      if (error && toAdminQueryError(error).kind !== 'duplicate-name') {
        throw toAdminQueryError(error);
      }
      return undefined;
    },
    ...optimistic,
  });
}

/** The database also removes the person as host from the organization's events that have not started. */
export function useRemoveMembership() {
  const client = useSupabase();
  const optimistic = useOptimisticMembership(false);

  return useMutation<undefined, AdminQueryError, MembershipChange>({
    mutationFn: async ({ userId, organizationId }) => {
      const { error } = await client
        .from('memberships')
        .delete()
        .eq('organization_id', organizationId)
        .eq('user_id', userId);
      if (error) throw toAdminQueryError(error);
      return undefined;
    },
    ...optimistic,
  });
}

export async function fetchAdminEvents(
  client: AppSupabaseClient,
  filter: EventsFilter,
): Promise<AdminEventsPage> {
  try {
    let query = client
      .from('events')
      .select(
        'id, title, starts_at, ends_at, status, location, organization:organizations(name, label, color_key)',
        { count: 'exact' },
      );
    if (filter.organizationId !== null) query = query.eq('organization_id', filter.organizationId);
    if (filter.status !== null) query = query.eq('status', filter.status);
    const from = (filter.page - 1) * EVENTS_PAGE_SIZE;
    const { data, error, count } = await query
      .order('starts_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, from + EVENTS_PAGE_SIZE - 1);
    if (error) throw toAdminQueryError(error);
    return { events: data, total: count ?? data.length };
  } catch (error) {
    throw toAdminQueryError(error);
  }
}

/** One page of events of any status and organization, newest first. The previous page stays while the next loads. */
export function useAdminEvents(filter: EventsFilter) {
  const client = useSupabase();

  return useQuery<AdminEventsPage, AdminQueryError>({
    queryKey: queryKeys.eventsList(filter),
    retry: retryNetworkOnce,
    placeholderData: keepPreviousData,
    queryFn: () => fetchAdminEvents(client, filter),
  });
}

export async function fetchOpenReports(client: AppSupabaseClient): Promise<AdminReport[]> {
  try {
    const { data, error } = await client
      .from('event_reports')
      .select(
        'id, reason, created_at, event:events(id, title, starts_at, ends_at, organization:organizations(name, label, color_key)), reporter:profiles(display_name)',
      )
      .is('resolved_at', null)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true });
    if (error) throw toAdminQueryError(error);
    return data satisfies AdminReport[];
  } catch (error) {
    throw toAdminQueryError(error);
  }
}

/** Reports nobody has resolved yet, oldest first: the order they should be handled in. */
export function useOpenReports() {
  const client = useSupabase();

  return useQuery<AdminReport[], AdminQueryError>({
    queryKey: queryKeys.openReports,
    retry: retryNetworkOnce,
    queryFn: () => fetchOpenReports(client),
  });
}

/** How many reports are open. Asks only for the number, not the rows. */
export function useOpenReportCount() {
  const client = useSupabase();

  return useQuery<number, AdminQueryError>({
    queryKey: queryKeys.openReportCount,
    retry: retryNetworkOnce,
    queryFn: async () => {
      const { count, error } = await client
        .from('event_reports')
        .select('id', { count: 'exact', head: true })
        .is('resolved_at', null);
      if (error) throw toAdminQueryError(error);
      return count ?? 0;
    },
  });
}

/** Marks one report resolved. Resolving one that is already resolved is harmless. */
export function useResolveReport() {
  const client = useSupabase();
  const queryClient = useQueryClient();

  return useMutation<undefined, AdminQueryError, { id: string }>({
    mutationFn: async ({ id }) => {
      // Any time will do: the database records its own.
      const { error } = await client
        .from('event_reports')
        .update({ resolved_at: new Date().toISOString() })
        .eq('id', id);
      if (error) throw toAdminQueryError(error);
      return undefined;
    },
    onSuccess: (_result, { id }) => {
      // Off the list at once; the refetch then brings the list and the nav count up to date.
      queryClient.setQueryData<AdminReport[]>(queryKeys.openReports, (reports) =>
        reports?.filter((report) => report.id !== id),
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.reports });
    },
  });
}

/** Saves a post at the end of the list. The address must already be in its canonical form. */
export function useAddInstagramPost() {
  const client = useSupabase();
  const queryClient = useQueryClient();

  return useMutation<undefined, AdminQueryError, { url: string; sortOrder: number }>({
    mutationFn: async ({ url, sortOrder }) => {
      const { error } = await client.from('instagram_posts').insert({ url, sort_order: sortOrder });
      if (error) throw toAdminQueryError(error);
      return undefined;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: instagramPostKeys.all }),
  });
}

export function useRemoveInstagramPost() {
  const client = useSupabase();
  const queryClient = useQueryClient();

  return useMutation<undefined, AdminQueryError, { id: string }>({
    mutationFn: async ({ id }) => {
      const { error } = await client.from('instagram_posts').delete().eq('id', id);
      if (error) throw toAdminQueryError(error);
      return undefined;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: instagramPostKeys.all }),
  });
}

/** Gives each listed post the place it now has. Only posts whose place changed are written. */
export function useReorderInstagramPosts() {
  const client = useSupabase();
  const queryClient = useQueryClient();

  return useMutation<undefined, AdminQueryError, Array<{ id: string; sortOrder: number }>>({
    mutationFn: async (places) => {
      const results = await Promise.all(
        places.map(({ id, sortOrder }) =>
          client.from('instagram_posts').update({ sort_order: sortOrder }).eq('id', id),
        ),
      );
      const failed = results.find((result) => result.error);
      if (failed?.error) throw toAdminQueryError(failed.error);
      return undefined;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: instagramPostKeys.all }),
  });
}
