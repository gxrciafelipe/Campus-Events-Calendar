import { createClient } from '@supabase/supabase-js';
import type { Candidate, FlyerStore } from './handler.ts';

/** The bucket flyers live in (supabase/migrations/20261215220000_flyers_bucket.sql). */
const BUCKET = 'flyers';
/** Files per Storage API remove request. */
const REMOVE_CHUNK = 100;

function fail(what: string, error: { message: string }): never {
  throw new Error(`${what}: ${error.message}`);
}

/**
 * The flyer store on the hosted project, with the service role: it is the only role that can call
 * flyer_cleanup_candidates() and clear_event_flyer(), and it removes files in any folder.
 */
export function createSupabaseStore(url: string, serviceRoleKey: string): FlyerStore {
  const client = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  return {
    async candidates(limit) {
      const { data, error } = await client.rpc('flyer_cleanup_candidates', { max_events: limit });
      if (error) fail('flyer_cleanup_candidates', error);
      const rows = (data ?? []) as Array<{
        event_id: string | null;
        flyer_path: string | null;
        paths: string[] | null;
      }>;
      return rows.map((row): Candidate => ({
        eventId: row.event_id,
        flyerPath: row.flyer_path,
        paths: row.paths ?? [],
      }));
    },

    async clearFlyer(eventId, flyerPath) {
      const { data, error } = await client.rpc('clear_event_flyer', {
        event_id: eventId,
        expected_flyer_path: flyerPath,
      });
      if (error) fail('clear_event_flyer', error);
      return data === true;
    },

    async removeFiles(paths) {
      let removed = 0;
      for (let index = 0; index < paths.length; index += REMOVE_CHUNK) {
        const { data, error } = await client.storage
          .from(BUCKET)
          .remove(paths.slice(index, index + REMOVE_CHUNK));
        if (error) fail('remove files', error);
        removed += data?.length ?? 0;
      }
      return removed;
    },
  };
}
