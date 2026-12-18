import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AppSupabaseClient } from '../../lib/supabase';
import { useSupabase } from '../auth';
import { eventQueryKeys } from '../events';
import { AdminQueryError, toAdminQueryError } from './types';
import type { AdminOrganization, OrganizationInput } from './types';

export const queryKeys = {
  organizations: ['admin', 'organizations'] as const,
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

/** Permanently deletes the organization; the database cascades to its memberships and events. */
export function useDeleteOrganization() {
  const client = useSupabase();
  const refresh = useRefreshAfterWrite();

  return useMutation<undefined, AdminQueryError, { id: string }>({
    mutationFn: async ({ id }) => {
      const { error } = await client.from('organizations').delete().eq('id', id);
      if (error) throw toAdminQueryError(error);
      return undefined;
    },
    onSuccess: refresh,
  });
}
