import { useContext } from 'react';
import type { AppSupabaseClient } from '../../lib/supabase';
import { SessionContext } from './sessionContext';

/** For feature hooks only. Components go through hooks, never straight to the client. */
export function useSupabase(): AppSupabaseClient {
  const value = useContext(SessionContext);
  if (!value) {
    throw new Error('useSupabase must be used inside a SessionProvider');
  }
  return value.client;
}
