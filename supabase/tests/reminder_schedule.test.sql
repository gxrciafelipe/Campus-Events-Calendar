-- Reminder schedule: the hourly job exists, and only the database itself can run its function.
begin;

select plan(7);

select is(
  (select schedule from cron.job where jobname = 'send-reminders-hourly'),
  '0 * * * *',
  'the reminder job runs at the top of every hour'
);

select is(
  (select command from cron.job where jobname = 'send-reminders-hourly'),
  'select public.call_send_reminders()',
  'the job only calls the scheduler function'
);

select ok(
  (select active from cron.job where jobname = 'send-reminders-hourly'),
  'the reminder job is active'
);

select ok(
  not has_function_privilege('anon', 'public.call_send_reminders()', 'execute'),
  'anon cannot run the scheduler function'
);

select ok(
  not has_function_privilege('authenticated', 'public.call_send_reminders()', 'execute'),
  'signed-in users cannot run the scheduler function'
);

select ok(
  not (select command like '%http%' or command like '%secret%' from cron.job where jobname = 'send-reminders-hourly'),
  'the job text holds no URL or secret'
);

-- Without Vault secrets the function warns and returns instead of failing the job.
select lives_ok(
  $$select public.call_send_reminders()$$,
  'the scheduler function does nothing, without error, when the Vault secrets are missing'
);

select * from finish();
rollback;
