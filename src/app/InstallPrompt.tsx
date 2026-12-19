import { useEffect, useState } from 'react';
import { Button } from '../components/ui';
import { isInstalled, isIos } from '../features/notifications';

const STORAGE_KEY = 'install-prompt-dismissed';

// The event is not in the DOM typings; Chromium fires it when the app can be installed.
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

// Storage can throw (blocked cookies, private mode); the prompt then hides for the session only.
function wasDismissed(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function rememberDismissal() {
  try {
    window.localStorage.setItem(STORAGE_KEY, '1');
  } catch {
    // Dismissal still applies to this page load through component state.
  }
}

/**
 * Invites people to add the app to their Home Screen. `ready` is false while the independence
 * notice is still showing, so the two never appear together.
 */
export function InstallPrompt({ ready }: { ready: boolean }) {
  const [dismissed, setDismissed] = useState(wasDismissed);
  const [installed, setInstalled] = useState(isInstalled);
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);

  // Listen even while hidden: the browser fires the event once, early in the page's life.
  useEffect(() => {
    function handlePrompt(event: Event) {
      event.preventDefault();
      setInstallEvent(event as BeforeInstallPromptEvent);
    }
    function handleInstalled() {
      setInstalled(true);
      setInstallEvent(null);
    }
    window.addEventListener('beforeinstallprompt', handlePrompt);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handlePrompt);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  if (!ready || dismissed || installed) return null;

  const showIosSteps = isIos();
  if (!showIosSteps && installEvent === null) return null;

  function handleDismiss() {
    rememberDismissal();
    setDismissed(true);
  }

  function handleInstall() {
    if (installEvent === null) return;
    void installEvent.prompt().finally(() => {
      // The event can be used once; either answer ends the invitation.
      setInstallEvent(null);
    });
  }

  return (
    <section
      aria-label="Install the app"
      className="flex flex-wrap items-center gap-3 bg-bg-subtle px-4 py-2"
    >
      <p className="m-0 max-w-prose text-body text-pretty">
        {showIosSteps
          ? 'Get event reminders: tap Share, then Add to Home Screen.'
          : 'Add the app to your device for quick access and reminders.'}
      </p>
      {!showIosSteps && (
        <Button variant="secondary" onClick={handleInstall}>
          Install
        </Button>
      )}
      <Button variant="secondary" onClick={handleDismiss}>
        Not now
      </Button>
    </section>
  );
}
