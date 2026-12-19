// remove-old-flyers: removes the flyer files of events that ended more than the retention period
// ago (public.flyer_retention()). Called daily by the scheduler with the shared function secret;
// see docs/DEPLOY.md, "Remove old flyers".
//
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase. FUNCTION_SECRET is set by
// the owner, and is the same secret send-reminders uses.

import { createHandler } from './handler.ts';
import { createSupabaseStore } from './store.ts';

function required(name: string): string {
  const value = Deno.env.get(name);
  if (value === undefined || value === '') throw new Error(`${name} is not set`);
  return value;
}

Deno.serve(
  createHandler({
    functionSecret: Deno.env.get('FUNCTION_SECRET'),
    store: () =>
      createSupabaseStore(required('SUPABASE_URL'), required('SUPABASE_SERVICE_ROLE_KEY')),
  }),
);
