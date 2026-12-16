import { useContext } from 'react';
import { SessionContext } from './sessionContext';
import type { SessionState } from './sessionContext';

export function useSession(): SessionState {
  const value = useContext(SessionContext);
  if (!value) {
    throw new Error('useSession must be used inside a SessionProvider');
  }
  return value.state;
}
