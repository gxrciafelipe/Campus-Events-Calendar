import { useQuery } from '@tanstack/react-query';
import type { AppSupabaseClient } from '../../../lib/supabase';
import { useSupabase } from '../../auth';
import { queryKeys as eventQueryKeys } from '../queries';
import { EventsQueryError, toEventsQueryError } from '../types';

// Under the events prefix, so anything that invalidates events (a membership change, for one)
// refreshes these too.
export const formQueryKeys = {
  categories: [...eventQueryKeys.all, 'form', 'categories'] as const,
  members: (organizationId: string) =>
    [...eventQueryKeys.all, 'form', 'members', organizationId] as const,
};

export interface CategoryOption {
  id: string;
  name: string;
}

export interface MemberOption {
  user_id: string;
  display_name: string;
}

/** Only dropped connections are worth a retry; permission answers will not change. */
function retryNetworkOnce(failureCount: number, error: Error): boolean {
  return error instanceof EventsQueryError && error.kind === 'network' && failureCount < 1;
}

export async function fetchCategories(client: AppSupabaseClient): Promise<CategoryOption[]> {
  try {
    const { data, error } = await client
      .from('categories')
      .select('id, name')
      .order('sort_order', { ascending: true });
    if (error) throw toEventsQueryError(error);
    return data;
  } catch (error) {
    throw toEventsQueryError(error);
  }
}

/** The people who belong to one organization, by name. Only they can host its events. */
export async function fetchMembers(
  client: AppSupabaseClient,
  organizationId: string,
): Promise<MemberOption[]> {
  try {
    // memberships has two links to profiles (the member and the admin who added them).
    const { data, error } = await client
      .from('memberships')
      .select('user_id, profile:profiles!memberships_user_id_fkey(display_name)')
      .eq('organization_id', organizationId);
    if (error) throw toEventsQueryError(error);
    return data
      .map((row) => ({ user_id: row.user_id, display_name: row.profile?.display_name ?? '' }))
      .sort((a, b) => a.display_name.localeCompare(b.display_name));
  } catch (error) {
    throw toEventsQueryError(error);
  }
}

export function useCategories() {
  const client = useSupabase();

  return useQuery<CategoryOption[], EventsQueryError>({
    queryKey: formQueryKeys.categories,
    retry: retryNetworkOnce,
    queryFn: () => fetchCategories(client),
  });
}

/** Members of the organization. Disabled until one is chosen. */
export function useOrganizationMembers(organizationId: string) {
  const client = useSupabase();

  return useQuery<MemberOption[], EventsQueryError>({
    queryKey: formQueryKeys.members(organizationId),
    enabled: organizationId !== '',
    retry: retryNetworkOnce,
    queryFn: () => fetchMembers(client, organizationId),
  });
}
