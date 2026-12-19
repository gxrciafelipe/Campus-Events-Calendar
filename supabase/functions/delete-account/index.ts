// delete-account: deletes the caller's own account. Called from the profile page by a signed-in
// user; the account is taken from their access token, which the Auth server verifies. See
// docs/DEPLOY.md, "Account deletion".
//
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase. No other secret is needed.

import { createHandler } from './handler.ts';
import { createSupabaseStore } from './store.ts';

function required(name: string): string {
  const value = Deno.env.get(name);
  if (value === undefined || value === '') throw new Error(`${name} is not set`);
  return value;
}

Deno.serve(
  createHandler({
    store: () =>
      createSupabaseStore(required('SUPABASE_URL'), required('SUPABASE_SERVICE_ROLE_KEY')),
  }),
);
