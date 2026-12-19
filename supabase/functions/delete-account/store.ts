import { createClient, isAuthApiError } from '@supabase/supabase-js';
import type { AccountStore, BlockingEvent } from './handler.ts';

function fail(what: string, error: { message: string }): never {
  throw new Error(`${what}: ${error.message}`);
}

/**
 * The account store on the hosted project, with the service role: it is the only role that can
 * call account_deletion_blockers() and delete an auth user.
 */
export function createSupabaseStore(url: string, serviceRoleKey: string): AccountStore {
  const client = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  return {
    async accountFromToken(token) {
      // The Auth server checks the signature, the expiry and that the session still exists.
      const { data, error } = await client.auth.getUser(token);
      if (error) {
        // 4xx: a bad, expired or signed-out token, or one with no user in it (the anon or
        // service-role key). Anything else is the Auth server failing.
        if (isAuthApiError(error) && error.status >= 400 && error.status < 500) return null;
        fail('get user', error);
      }
      return data.user?.id ?? null;
    },

    async blockingEvents(accountId) {
      const { data, error } = await client.rpc('account_deletion_blockers', {
        account_id: accountId,
      });
      if (error) fail('account_deletion_blockers', error);
      const rows = (data ?? []) as Array<{ event_id: string; title: string; starts_at: string }>;
      return rows.map((row): BlockingEvent => ({
        id: row.event_id,
        title: row.title,
        startsAt: row.starts_at,
      }));
    },

    async deleteAccount(accountId) {
      const { error } = await client.auth.admin.deleteUser(accountId);
      if (error) fail('delete user', error);
    },
  };
}
