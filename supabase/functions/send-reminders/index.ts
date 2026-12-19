// send-reminders: the 08:00 same-day digest (PLAN.md section 8). Called hourly by the scheduler
// with the shared function secret; see docs/DEPLOY.md for the secrets it reads.
//
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase. FUNCTION_SECRET,
// VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT are set by the owner.

import { createHandler } from './handler.ts';
import { createSupabaseStore } from './store.ts';
import { createWebPushSender } from './webpush.ts';

function required(name: string): string {
  const value = Deno.env.get(name);
  if (value === undefined || value === '') throw new Error(`${name} is not set`);
  return value;
}

Deno.serve(
  createHandler({
    functionSecret: Deno.env.get('FUNCTION_SECRET'),
    serviceRoleKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
    store: () =>
      createSupabaseStore(required('SUPABASE_URL'), required('SUPABASE_SERVICE_ROLE_KEY')),
    sender: () =>
      createWebPushSender({
        publicKey: required('VAPID_PUBLIC_KEY'),
        privateKey: required('VAPID_PRIVATE_KEY'),
        subject: required('VAPID_SUBJECT'),
      }),
  }),
);
