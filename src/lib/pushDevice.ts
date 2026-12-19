import type { AppSupabaseClient } from './supabase';

/** How long signing out waits for this cleanup before going ahead without it. */
export const FORGET_PUSH_TIMEOUT_MS = 5000;

/**
 * This browser's push subscription, or null. getRegistration() answers at once when no service
 * worker is registered, where `serviceWorker.ready` would wait forever.
 */
async function thisBrowsersSubscription(): Promise<PushSubscription | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  // Browsers without the Push API have a registration but no pushManager.
  const pushManager = registration?.pushManager as PushManager | undefined;
  return (await pushManager?.getSubscription()) ?? null;
}

async function forget(client: AppSupabaseClient): Promise<void> {
  const subscription = await thisBrowsersSubscription();
  if (subscription === null) return;

  // Done while still signed in: RLS lets a person delete only their own rows. Its answer is not
  // checked, and a failure does not stop the unsubscribe below, which alone stops the reminders:
  // the push service then reports the endpoint as gone, and send-reminders deletes the row itself.
  await client
    .from('push_subscriptions')
    .delete()
    .eq('endpoint', subscription.endpoint)
    .then(
      () => undefined,
      () => undefined,
    );
  await subscription.unsubscribe();
}

/**
 * Stops this browser getting the signed-in person's reminders, before they sign out, so the next
 * person on a shared device never sees them. Deletes this browser's row in push_subscriptions, then
 * unsubscribes the browser. The person's reminder setting and their other devices are left alone.
 *
 * Best effort: it never throws and gives up after FORGET_PUSH_TIMEOUT_MS, because signing out must
 * always work, offline included.
 */
export async function forgetThisBrowsersPush(client: AppSupabaseClient): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, FORGET_PUSH_TIMEOUT_MS);
  });
  try {
    await Promise.race([forget(client).catch(() => undefined), timeout]);
  } finally {
    clearTimeout(timer);
  }
}
