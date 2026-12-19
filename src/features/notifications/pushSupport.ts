/** What this browser can do about push reminders. Plain functions so tests can set the globals. */
export type PushSupport = 'supported' | 'ios-install' | 'unsupported';

export function isIos(): boolean {
  const { userAgent, platform, maxTouchPoints } = navigator;
  if (/iPad|iPhone|iPod/.test(userAgent)) return true;
  // iPadOS reports itself as a Mac, but only an iPad has a touch screen.
  return platform === 'MacIntel' && maxTouchPoints > 1;
}

export function isInstalled(): boolean {
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const displayMode =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  return standalone || displayMode;
}

function hasPushApis(): boolean {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

/**
 * iOS delivers web push only to a site added to the Home Screen, so in a Safari tab the answer is
 * "install first", even though the tab itself may not expose the Push API.
 */
export function detectPushSupport(): PushSupport {
  if (isIos() && !isInstalled()) return 'ios-install';
  return hasPushApis() ? 'supported' : 'unsupported';
}

/** Decodes the VAPID public key (URL-safe base64) into the bytes `subscribe` wants. */
export function decodeVapidKey(key: string): Uint8Array<ArrayBuffer> {
  const padded = key.padEnd(key.length + ((4 - (key.length % 4)) % 4), '=');
  const binary = atob(padded.replaceAll('-', '+').replaceAll('_', '/'));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}
