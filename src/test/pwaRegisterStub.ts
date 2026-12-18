import type { Dispatch, SetStateAction } from 'react';

type Flag = [boolean, Dispatch<SetStateAction<boolean>>];

const noop = () => undefined;

/** Stands in for `virtual:pwa-register/react` in tests: no worker, never an update. */
export function useRegisterSW() {
  const needRefresh: Flag = [false, noop];
  const offlineReady: Flag = [false, noop];
  return {
    needRefresh,
    offlineReady,
    updateServiceWorker: (): Promise<void> => Promise.resolve(),
  };
}
