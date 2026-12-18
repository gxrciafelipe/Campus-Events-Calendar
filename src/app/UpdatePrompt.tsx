import { useRegisterSW } from 'virtual:pwa-register/react';
import { Button } from '../components/ui';

const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Registers the service worker and, once a new version is waiting, asks the person to reload.
 * The page never reloads by itself, so nobody loses what they are in the middle of.
 */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      // A tab can stay open for days; look for a new version now and then.
      if (registration) {
        setInterval(() => {
          void registration.update();
        }, UPDATE_CHECK_INTERVAL_MS);
      }
    },
  });

  if (!needRefresh) return null;

  return (
    <section
      role="status"
      aria-label="App update"
      className="flex flex-wrap items-center gap-3 bg-bg-subtle px-4 py-2"
    >
      <p className="m-0 text-body">Update available.</p>
      <Button
        variant="secondary"
        onClick={() => {
          void updateServiceWorker(true);
        }}
      >
        Reload
      </Button>
    </section>
  );
}
