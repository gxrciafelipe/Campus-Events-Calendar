import { useId } from 'react';
import { ErrorState, Skeleton } from '../../components/ui';
import { usePushSubscription } from './usePushSubscription';

const LABEL = 'Push reminders on the day';

/**
 * One switch for same-day reminders about events the person is going to. Which control shows
 * depends on the browser: iOS tabs need the app installed, some browsers cannot do push at all.
 */
export function NotificationSettings() {
  const push = usePushSubscription();
  const descriptionId = useId();

  if (push.status === 'loading') {
    return (
      <div role="status" aria-busy="true" aria-label="Loading reminder settings">
        <Skeleton className="h-6 w-1/2" />
      </div>
    );
  }
  if (push.status === 'error') {
    return <ErrorState message="Couldn't load your reminder settings." onRetry={push.retry} />;
  }
  if (push.status === 'ios-install') {
    return (
      <div className="flex flex-col gap-1">
        <p className="text-body">Add to Home Screen to get reminders.</p>
        <ol className="list-decimal ps-6 text-secondary text-text-muted">
          <li>Tap the Share button in Safari.</li>
          <li>Choose Add to Home Screen.</li>
          <li>Open the app from your Home Screen and come back to this page.</li>
        </ol>
      </div>
    );
  }
  if (push.status === 'unsupported') {
    return (
      <p className="text-body text-text-muted">Reminders are not available in this browser.</p>
    );
  }

  const checked = push.status === 'on';
  return (
    <div className="flex flex-col gap-1">
      <label className="flex min-h-12 items-center gap-3 text-body">
        <input
          type="checkbox"
          className="size-4 shrink-0 accent-primary"
          checked={checked}
          disabled={push.status === 'denied' || push.isSaving}
          aria-describedby={descriptionId}
          onChange={(event) => {
            if (event.target.checked) push.enable();
            else push.disable();
          }}
        />
        <span>{LABEL}</span>
      </label>
      <p id={descriptionId} className="text-secondary text-text-muted text-pretty">
        On the morning of an event you are going to, this device gets a notification. Turning this
        off stops them.
      </p>
      {push.status === 'denied' ? (
        <p role="alert" className="text-secondary text-danger">
          Notifications are blocked for this site. To get reminders, allow notifications for it in
          your browser&apos;s site settings, then reload this page.
        </p>
      ) : null}
      {push.error !== null ? (
        <p role="alert" className="text-secondary text-danger">
          {push.error === 'enable'
            ? "Couldn't turn reminders on. Try again."
            : "Couldn't turn reminders off. Try again."}
        </p>
      ) : null}
    </div>
  );
}
