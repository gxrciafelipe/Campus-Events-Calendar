# Deploy

How to put the app online and keep it there. Everything here is done by the owner: CI never touches production and holds no secrets (`PLAN.md` §13).

The pieces: a **Supabase** project (database, sign-in, flyer storage) and a **Cloudflare Pages** project (the built static files). Both run on free plans.

## What it costs

Repeated from `PLAN.md` §2. The MVP needs none of these.

| Item                          | Cost                                                | Needed for                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain name                   | about $10–15/year, **deferred**                     | Owner decision: no paid domain for now. Without one the app cannot send auth email (Supabase's built-in mailer is capped at 2 emails per hour and SMTP providers need a domain you control). Consequence: **sign-in is Google only**, the site lives on a free `*.pages.dev` address, and reminder emails are not built. Email + password and email reminders can be added later if a domain is bought. |
| Apple Developer Program       | $99/year                                            | App Store listing and native iOS push (Phase 6 only).                                                                                                                                                                                                                                                                                                                                                   |
| Google Play developer account | $25 once                                            | Play Store listing (Phase 6 only).                                                                                                                                                                                                                                                                                                                                                                      |
| GitHub branch protection      | $0 if the repo is **public**; GitHub Pro if private | Required status checks on `main`. Protected branches on private repos are a paid feature for personal accounts. Recommendation: public repo. Nothing secret lives in it (the Supabase browser key is public by design).                                                                                                                                                                                 |

Free-plan limits that matter: Supabase pauses a free project after a week of inactivity (see [When the project is paused](#when-the-supabase-project-is-paused)), and allows 500 MB of database, 1 GB of file storage and 5 GB of egress. Flyers are removed 30 days after their event ends to stay under the storage limit (see [Remove old flyers](#remove-old-flyers)). Cloudflare Pages does not meter bandwidth for static files.

## First deploy

Do the steps in order. The Supabase redirect URLs need the site address, which only exists after step 6, so they are set in step 7.

### 1. Create the Supabase project

1. Sign in at [supabase.com/dashboard](https://supabase.com/dashboard) and choose **New project**, on the free plan.
2. Pick the region closest to campus (US East) and set a database password. Keep the password in a password manager. It never goes in the repo.
3. When the project is ready, open **Project Settings > API** and note two values:
   - the **Project URL** (`https://<project-ref>.supabase.co`)
   - the **publishable key** (the `anon` key on older projects). It is public by design. Do not use the `service_role` or secret key anywhere in this setup.
4. Note the **project ref** (the part of the URL before `.supabase.co`) for the next step.

### 2. Link the repo and push the database

Docker is not needed for this. Run these from the repo root:

```bash
npx supabase login
npx supabase link --project-ref <project-ref>
npx supabase db push --remote
```

`db push --remote` applies every file in `supabase/migrations/`, which creates the tables, the policies, the triggers and the `flyers` storage bucket. The first line of its output must say `Target: project <your project name>`. Without `--remote` this CLI version pushes to the local Docker database and changes nothing online. It asks for the database password from step 1 and for a yes to apply. Do not run `supabase/seed.sql` against production: it holds development data only.

Check in the dashboard: **Table Editor** lists `profiles`, `organizations`, `events` and `rsvps`, each marked with RLS enabled, and **Storage** lists a public `flyers` bucket.

### 3. Create the Google sign-in client

Google is the only way to sign in, so this is required.

1. In the [Google Cloud console](https://console.cloud.google.com/), create or pick a project. Open **APIs & Services > OAuth consent screen** and set it up as an **External** app. Use the app name from `src/lib/config.ts`, keep the scopes to the defaults (email, profile), and publish the app. While it stays in "Testing", only listed test users can sign in.
2. Open **APIs & Services > Credentials > Create credentials > OAuth client ID** and choose **Web application**.
3. Under **Authorized redirect URIs** add `https://<project-ref>.supabase.co/auth/v1/callback`, using the project ref from step 1. Supabase shows the same address as **Callback URL (for OAuth)** under **Authentication > Sign In / Providers > Google**.
4. Copy the **client ID** and **client secret**. They go into the Supabase dashboard only. Never commit them, never put them in a `VITE_` variable and never paste them into Cloudflare.

### 4. Turn on Google sign-in in Supabase

In the Supabase dashboard, under **Authentication > Sign In / Providers**:

1. Turn **Email** off.
2. Turn **Google** on, paste the client ID and secret from step 3, and save.
3. Leave every other provider off, and leave "Allow new users to sign up" on.

The redirect URLs are set in step 7, once the site has an address.

### 5. Check GitHub secret scanning and push protection

The repo is public, so both are free (`PLAN.md` §13), and GitHub turns them on by default for public repos. Confirm it instead of switching it on:

1. On GitHub open the repo's **Settings > Advanced Security** (older layouts call it **Code security and analysis**).
2. **Secret Protection** (or **Secret scanning**) and **Push protection** must both say enabled. If either is off, enable it.
3. Under **Settings > Actions > General**, keep **Require approval for workflows from outside contributors** on.

From a terminal, `gh api repos/<owner>/<repo> --jq .security_and_analysis` shows `secret_scanning` and `secret_scanning_push_protection` as `enabled`.

### 6. Create the Cloudflare Pages project

1. In the [Cloudflare dashboard](https://dash.cloudflare.com/) open **Workers & Pages > Create > Pages > Connect to Git** and choose this repository.
2. Build settings:
   - **Framework preset**: Vite (or none)
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
   - **Node version**: set the environment variable `NODE_VERSION` to the version in `.nvmrc`.
3. Under **Environment variables**, add these, for both **Production** and **Preview**:

   | Name                    | Value                                                                                                                                     |
   | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
   | `VITE_SUPABASE_URL`     | the Project URL from step 1                                                                                                               |
   | `VITE_SUPABASE_KEY`     | the publishable key from step 1                                                                                                           |
   | `VITE_VAPID_PUBLIC_KEY` | the VAPID **public** key from [Same-day reminders](#same-day-reminders). Leave it out until then: the app shows reminders as unavailable. |

   These are the only variables the app reads, and all three are public. Adding anything else, especially a service-role key or the VAPID private key, is a mistake.

4. Choose **Save and Deploy**. The site goes live at `https://<project-name>.pages.dev`. Preview deploys are on by default: every pull request branch gets its own `https://<hash>.<project-name>.pages.dev` address, which is why step 7 lists the wildcard redirect URL.
5. Note the final `*.pages.dev` address. Step 7 needs it.

How the files in `public/` take effect:

- `_redirects` sends every unknown path to `index.html`, so a reload on `/month/2026-12` or `/event/<id>` opens the app instead of a 404.
- `_headers` sets the security headers and the Content-Security-Policy. The policy allows the site itself and the Supabase project, plus `https://www.instagram.com` for scripts and frames: the About page loads Instagram's embed only after a visitor taps "Show posts". Nothing else. The build fills the Supabase origin into `dist/_headers` from `VITE_SUPABASE_URL`, so the repo names no project. If you change the variable, redeploy so the policy follows it.

If a browser console ever reports "Refused to connect" or "Refused to load" for a new feature, the feature needs an origin the policy does not list. Add that exact origin to `public/_headers` in the task that adds the feature. Do not use `*`, and do not add `unsafe-eval` (a test forbids both).

### 7. Set the Supabase site and redirect URLs

Now that the site has an address, in the Supabase dashboard open **Authentication > URL Configuration**:

- **Site URL**: the Cloudflare address from step 6, for example `https://campus-events-calendar.pages.dev`.
- **Redirect URLs**: add `https://campus-events-calendar.pages.dev/auth/callback`. To let preview deploys sign in, also add `https://*.campus-events-calendar.pages.dev/auth/callback`.
  This is the one place a wildcard belongs: Supabase matches redirect URLs with it, and it is not part of the Content-Security-Policy.
- Keep `http://localhost:5173/auth/callback` only if you test against production from your own machine. Remove it otherwise.

Use your real project name in place of `campus-events-calendar`. If sign-in lands on the wrong site or fails with "redirect URL not allowed", this list is the cause.

### 8. Sign in once, then make the first admin

No admin exists after the first deploy, and no client can grant the role: the `role` column is not writable from the browser. Make the first admin by SQL.

1. Open the deployed site and sign in with the Google account that should be the admin. This creates the row in `profiles`.
2. In the Supabase dashboard open **SQL Editor** and run this once, with your own address:

   ```sql
   update public.profiles
   set role = 'admin'
   where email = 'you@example.com';
   ```

3. Confirm it says one row was updated, then reload the site. An **Admin** entry appears in the account menu. Further admins and organization members are managed from that screen, not by SQL.

### 9. Check the deployment

1. Open the `*.pages.dev` address in a private window: the month view loads and a deep link reloads without a 404.
2. Sign in with Google and mark an event as going.
3. Create an organization and an event with a flyer as the admin, and check the flyer shows. If it does not, look for a "Refused to load the image" message in the browser console: it means `VITE_SUPABASE_URL` was wrong at build time.
4. In the browser's developer tools, check the response headers of `/` include `Content-Security-Policy` with your Supabase host in `connect-src`.

## Same-day reminders

People who turn on "Push reminders on the day" get one web push at 08:00 campus time listing the events they are going to that day (`PLAN.md` §8). The `send-reminders` Edge Function sends it. It needs four secrets that live only in the Supabase dashboard, plus the public half of the VAPID key in Cloudflare.

| Secret              | What it is                                                                                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `VAPID_PUBLIC_KEY`  | Public half of the key pair that signs every push. The same value as `VITE_VAPID_PUBLIC_KEY` in Cloudflare.                                            |
| `VAPID_PRIVATE_KEY` | Private half. Never in the repo, never in a `VITE_` variable, never in Cloudflare.                                                                     |
| `VAPID_SUBJECT`     | A contact for the push services: the site address, for example `https://campus-events-calendar.pages.dev`. It must start with `https://` or `mailto:`. |
| `FUNCTION_SECRET`   | A long random string. Every call must send it in the `x-function-secret` header, or the function answers 401. The scheduler (T46) sends it too.        |

Supabase gives the function `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` itself. Do not set them.

### 1. Make the keys, once

From the repo root:

```bash
npx web-push generate-vapid-keys
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

The first prints a public and a private key (nothing is added to the repo; `npx` only runs the tool). The second prints the function secret. Keep all three in your password manager.

Put the four secrets in a file **outside the repo**, for example `~/campus-reminders.env`, so they never pass through your shell history or sit in the working tree:

```bash
VAPID_PUBLIC_KEY=<public key>
VAPID_PRIVATE_KEY=<private key>
VAPID_SUBJECT=https://<project-name>.pages.dev
FUNCTION_SECRET=<random string>
```

### 2. Store the secrets and deploy the function

```bash
npx supabase secrets set --env-file ~/campus-reminders.env
npx supabase secrets list
npx supabase functions deploy send-reminders
```

`secrets list` shows the names (and digests), never the values. Delete the file afterwards if the password manager holds the values. The deploy reads `supabase/config.toml`, which turns the gateway's JWT check off for this function: callers prove themselves with `FUNCTION_SECRET` instead. The function's settings in the dashboard (**Edge Functions > send-reminders**) must show JWT verification off. If they do not, deploy again with `--no-verify-jwt`.

### 3. Give the site the public key

In Cloudflare, set `VITE_VAPID_PUBLIC_KEY` to the same public key, for Production and Preview (see [step 6](#6-create-the-cloudflare-pages-project)), and redeploy. The reminder toggle on the profile page then works.

### 4. Check it

Without the secret, the function refuses:

```bash
curl -i -X POST https://<project-ref>.supabase.co/functions/v1/send-reminders
# HTTP/2 401  {"error":"unauthorized"}
```

With the secret, outside 08:00 campus time, it does nothing:

```bash
curl -i -X POST https://<project-ref>.supabase.co/functions/v1/send-reminders \
  -H "x-function-secret: <FUNCTION_SECRET>"
# {"status":"skipped","reason":"outside the reminder hour"}
```

To send today's digest now, add `{"force": true}` and the service-role key as a bearer token. Use the legacy `service_role` key from **Project Settings > API Keys** (the value the function receives as `SUPABASE_SERVICE_ROLE_KEY`). Paste it into a variable so it is not saved in your shell history:

```bash
read -rs SERVICE_ROLE_KEY   # paste, then Enter
curl -i -X POST https://<project-ref>.supabase.co/functions/v1/send-reminders \
  -H "x-function-secret: <FUNCTION_SECRET>" \
  -H "Authorization: Bearer $SERVICE_ROLE_KEY" \
  -H "Content-Type: application/json" \
  -d '{"force": true}'
```

The answer counts what happened: `users` with something due today, `notified` people who got at least one push, `delivered` pushes, `expired` subscriptions removed, and `failed` people who got nothing. A second call answers `"users": 0`: every reminder sent is written to `reminder_log`, so nobody gets the same event twice. Force needs both secrets: with only one it answers 403.

To try it end to end: on your phone (installed to the Home Screen on iOS), turn the toggle on, mark an event today as going, then force a run. The notification opens that day in the calendar. **Edge Functions > send-reminders > Logs** shows each run. The logs never contain names, ids or endpoints.

### 5. Schedule the reminders

A database job (`pg_cron`) calls the function at the top of every hour. The function itself only acts in the 08:00 campus hour, so the job needs no time zone logic. The job reads the function address and the secret from **Vault** when it runs, so neither is in the repo or in a migration. Until both are set, the job logs a warning and does nothing.

In the **SQL Editor**, once, with the real values (the same `FUNCTION_SECRET` as in step 2):

```sql
select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/send-reminders', 'reminders_function_url');
select vault.create_secret('<FUNCTION_SECRET>', 'reminders_function_secret');
```

Then apply the migration with `npx supabase db push` if you have not yet. `pg_cron` and `pg_net` are enabled by the migration; if the push complains about an extension, switch them on under **Database > Extensions** first.

To change a value later (for example when [rotating](#rotating-the-secrets) `FUNCTION_SECRET`), update it in place:

```sql
select vault.update_secret(id, '<new value>') from vault.secrets where name = 'reminders_function_secret';
```

**See the last runs** (**SQL Editor**):

```sql
select r.start_time, r.status, r.return_message
from cron.job_run_details r
join cron.job j using (jobid)
where j.jobname = 'send-reminders-hourly'
order by r.start_time desc
limit 10;
```

`status` is `succeeded` when the database sent the request. It does not say what the function answered. For that, look at the HTTP result (kept for a few days):

```sql
select created, status_code, error_msg from net._http_response order by created desc limit 10;
```

`200` is a normal run, `401` means the Vault secret does not match `FUNCTION_SECRET`. **Edge Functions > send-reminders > Logs** shows the function's side.

**Run it by hand** (does the same as the job; it only sends during the 08:00 campus hour, use the forced call above to test at other times):

```sql
select public.call_send_reminders();
```

**Pause or resume** the schedule:

```sql
select cron.alter_job((select jobid from cron.job where jobname = 'send-reminders-hourly'), active := false);
```

### Rotating the secrets

- `FUNCTION_SECRET`: shared by `send-reminders` and `remove-old-flyers`. Set a new value with `secrets set`, and update the copy in Vault, `reminders_function_secret`, which both jobs read (see [Schedule the reminders](#5-schedule-the-reminders)). Calls with the old one get 401.
- The VAPID keys: only if the private key leaked. Every browser subscribed with the old public key stops receiving pushes, and the push services do not report this as expired. After setting new keys in both Supabase and Cloudflare, delete the old subscriptions in the **SQL Editor** with `delete from public.push_subscriptions;`. People then turn the toggle on again.

### Running it locally

For development, use a separate key pair and secret, never the production ones. Put the same four names in `supabase/functions/.env`, which git ignores (`.env*` in `.gitignore`; check with `git status`), with `VAPID_SUBJECT` set to the production site address or a `mailto:` address. Put the development public key in your own `.env` as `VITE_VAPID_PUBLIC_KEY`, then run:

```bash
npx supabase functions serve send-reminders
```

It reads `supabase/functions/.env` by itself. Calls go to `http://127.0.0.1:54321/functions/v1/send-reminders` with the same headers as above. The local `service_role` key is printed by `npx supabase status`.

The function's tests need [Deno](https://docs.deno.com/runtime/getting_started/installation/) 2, or `npx deno` without installing it. From `supabase/functions/send-reminders`: `deno test`, `deno lint` and `deno check index.ts`. CI runs the same in the `functions` job.

## Remove old flyers

To keep file storage inside the free plan's 1 GB, an event's flyer is removed **30 days after the event ends** (`PLAN.md` §2). Events are never deleted to save space: the event stays, with its RSVPs, verified attendance and badges, and shows like any event without a flyer.

Once a day, at 03:00 campus time, the `remove-old-flyers` Edge Function:

1. asks the database what is due, at most 100 events a run: events past the retention period that still have a flyer or any file in their folder (`<organization_id>/<event_id>/`, which sweeps files left by replaced flyers too), and folders of deleted events that have not changed for a day;
2. takes each event's flyer off, only if it is still the one it read, so a flyer changed in the meantime is left alone;
3. removes the folder's files through the Storage API, with the service role.

A run that stops partway is finished by the next one. Never delete rows from `storage.objects` in SQL to remove a flyer: the file stays in storage, still counted, and nothing points at it any more.

### 1. Deploy the function

It uses the `FUNCTION_SECRET` already set for the reminders ([step 2](#2-store-the-secrets-and-deploy-the-function)) and needs no other secret.

```bash
npx supabase functions deploy remove-old-flyers
```

As with the reminders, the deploy reads `supabase/config.toml`, which turns the gateway's JWT check off for this function. **Edge Functions > remove-old-flyers** must show JWT verification off; if it does not, deploy again with `--no-verify-jwt`.

### 2. Schedule it

Apply the migration with `npx supabase db push --remote` if you have not yet. It adds the job `remove-old-flyers-daily`. `pg_cron` counts in UTC, so the job fires at 07:00 and 08:00 UTC and only the one that falls in the 03:00 campus hour calls the function: once a day, in summer and in winter.

The job reads the function address from Vault, and the secret from the same Vault entry as the reminders (`reminders_function_secret`). Add the address once, in the **SQL Editor**:

```sql
select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/remove-old-flyers', 'flyer_cleanup_function_url');
```

Until it is set, the job logs a warning and does nothing.

### Run the cleanup by hand

To see what is due without removing anything (**SQL Editor**):

```sql
select * from public.flyer_cleanup_candidates(100);
```

To run it now, at any hour (the 03:00 check is in the job, not in the function):

```sql
select public.call_remove_old_flyers();
```

or call the function directly:

```bash
curl -i -X POST https://<project-ref>.supabase.co/functions/v1/remove-old-flyers \
  -H "x-function-secret: <FUNCTION_SECRET>"
# {"status":"done","candidates":3,"cleared":2,"removed":4,"skipped":0,"failed":0}
```

The answer counts what happened: `candidates` events and folders that were due, `cleared` events whose flyer was taken off, `removed` files, `skipped` events whose flyer changed while the run was going, and `failed` ones that went wrong and are tried again next run. A second call answers `"candidates": 0`. Without the secret the function answers 401.

### See the last runs

```sql
select r.start_time, r.status, r.return_message
from cron.job_run_details r
join cron.job j using (jobid)
where j.jobname = 'remove-old-flyers-daily'
order by r.start_time desc
limit 10;
```

There are two rows a day: the firing outside the 03:00 campus hour succeeds without calling anything. The function's answer is in `net._http_response` (see [Schedule the reminders](#5-schedule-the-reminders)), and **Edge Functions > remove-old-flyers > Logs** shows its side. The logs never contain ids or paths.

**Pause or resume** the cleanup:

```sql
select cron.alter_job((select jobid from cron.job where jobname = 'remove-old-flyers-daily'), active := false);
```

### Change the retention period

The 30 days live only in the SQL function `public.flyer_retention()`. To change them, add a new migration that replaces it (never edit the one already on `main`), for example:

```sql
create or replace function public.flyer_retention()
returns interval
language sql
immutable
set search_path = ''
as $$
  select interval '60 days';
$$;
```

In the same pull request, update `supabase/tests/flyer_cleanup.test.sql` (it checks the 30 days and the events either side of it) and the period in `PLAN.md` §2 and §4. Then apply it with `npx supabase db push --remote`. A shorter period removes more flyers at the next run, and removed flyers do not come back.

### Running it locally

`npx supabase functions serve remove-old-flyers` serves it with the `FUNCTION_SECRET` from `supabase/functions/.env` (see [Running it locally](#running-it-locally)). Its tests run from `supabase/functions/remove-old-flyers` with `deno test`, `deno lint` and `deno check index.ts`, as in the `functions` CI job.

## Account deletion

People delete their own account from the bottom of the profile page (required by the app stores for apps with sign-up). The page calls the `delete-account` Edge Function, which:

1. takes the account only from the caller's access token, which the Auth server verifies (a bad, expired or signed-out token gets 401);
2. refuses with 409, naming the events, while the person is the only host of an upcoming published event (`public.account_deletion_blockers`);
3. deletes the auth user with the service role. The database removes the profile, RSVPs, memberships, host rows, verifications, badges and reminder data, and keeps the events the person created (`PLAN.md` §6, row 31).

### Deploy the function

It needs no secret of its own: `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided by Supabase. Apply the migration first (`npx supabase db push --remote`), then:

```bash
npx supabase functions deploy delete-account
```

The deploy reads `supabase/config.toml`, which turns the gateway's JWT check off for this function: it checks the token itself, through the Auth server. **Edge Functions > delete-account** must show JWT verification off; if it does not, deploy again with `--no-verify-jwt`. Deploy the function before, or together with, the web deploy that shows the button; until then the button answers "Couldn't delete your account".

### Check it

Without a token it refuses, and deletes nothing:

```bash
curl -i -X POST https://<project-ref>.supabase.co/functions/v1/delete-account
# HTTP/2 401  {"error":"unauthorized"}
```

To try it end to end, sign in with a throwaway Google account, mark an event as going, then delete the account from the profile page. The site goes back to the calendar signed out, the event's going count drops by one, and **Authentication > Users** no longer lists the account. **Edge Functions > delete-account > Logs** shows each call; the logs never contain ids, names or tokens.

### Deleting an account for someone who cannot sign in

The privacy page tells people who lost access to their Google account to email `CONTACT_EMAIL`. Check that the request comes from the address on the account, then delete the user under **Authentication > Users**. The same database rules apply: if the dashboard reports a database error, the person is the only host of an upcoming published event. See which ones in the **SQL Editor**:

```sql
select * from public.account_deletion_blockers('<user id>');
```

Add another host to each, or cancel it, then delete again.

### Running it locally

`npx supabase functions serve delete-account` serves it against the local stack; call it with a signed-in user's access token from the local site. Its tests run from `supabase/functions/delete-account` with `deno test`, `deno lint` and `deno check index.ts`, as in the `functions` CI job.

## When the Supabase project is paused

A free project is paused after a week without activity. Over the summer this is expected. While it is paused the site loads, but events and sign-in fail.

1. Open the project in the Supabase dashboard. A banner says it is paused.
2. Choose **Restore project** (also called **Unpause**) and wait a few minutes. No data is lost within the restore window shown there.
3. Reload the site. Nothing needs redeploying: the URL and key do not change.

A project paused for longer than the restore window can no longer be restored in place. Download its backup from the dashboard before then if the data matters. To avoid pauses, open the site once a week, or upgrade the project.

## Applying later migrations

Merging a pull request that adds a file to `supabase/migrations/` does not change production. The owner applies it:

1. Pull `main` after the merge.
2. Look at what will run:

   ```bash
   npx supabase db push --remote --dry-run
   ```

3. Apply it:

   ```bash
   npx supabase db push --remote
   ```

4. Check the new tables or policies in the dashboard. The pull request must already have regenerated `src/lib/database.types.ts` (CI checks this).

Rules that keep this safe:

- Never edit a migration that is already on `main`. A schema change is a new file.
- Never change the schema in the dashboard. The next `db push` would not know about it.
- Apply the migration before, or together with, the web deploy that needs it. Cloudflare redeploys on every merge to `main`, so for a change the web code depends on, run `db push` first, then merge.
- If `db push` reports that the remote has migrations the local folder lacks, stop and ask before repairing anything.
