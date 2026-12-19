-- Hourly call to the send-reminders Edge Function. The function itself only acts in the 08:00
-- campus hour, so running every hour keeps this independent of the time zone and daylight saving.
-- The function URL and the shared secret are read from Vault when the job runs; neither is stored
-- here (see docs/DEPLOY.md, "Schedule the reminders").
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

create function public.call_send_reminders()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  function_url text;
  function_secret text;
begin
  select decrypted_secret into function_url
    from vault.decrypted_secrets
    where name = 'reminders_function_url';
  select decrypted_secret into function_secret
    from vault.decrypted_secrets
    where name = 'reminders_function_secret';

  if function_url is null or function_secret is null then
    raise warning 'send-reminders not called: Vault secrets reminders_function_url and reminders_function_secret are not both set';
    return;
  end if;

  perform net.http_post(
    url := function_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-function-secret', function_secret
    ),
    timeout_milliseconds := 30000
  );
end;
$$;

revoke all on function public.call_send_reminders() from public, anon, authenticated;

select cron.schedule('send-reminders-hourly', '0 * * * *', $job$select public.call_send_reminders()$job$);
