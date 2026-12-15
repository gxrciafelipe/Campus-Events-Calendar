import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { AppSupabaseClient } from '../../lib/supabase';
import { SessionContext } from './sessionContext';
import type { SessionState } from './sessionContext';

interface SessionProviderProps {
  client: AppSupabaseClient;
  children: ReactNode;
}

export function SessionProvider({ client, children }: SessionProviderProps) {
  const [state, setState] = useState<SessionState>({ status: 'loading' });

  useEffect(() => {
    // Supabase emits INITIAL_SESSION right after subscribing, then every later change.
    const { data } = client.auth.onAuthStateChange((_event, session) => {
      setState(
        session ? { status: 'signed-in', session, user: session.user } : { status: 'signed-out' },
      );
    });
    return () => data.subscription.unsubscribe();
  }, [client]);

  const value = useMemo(() => ({ client, state }), [client, state]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
