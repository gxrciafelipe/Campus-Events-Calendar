import { createContext } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import type { AppSupabaseClient } from '../../lib/supabase';

export type SessionState =
  | { status: 'loading' }
  | { status: 'signed-out' }
  | { status: 'signed-in'; session: Session; user: User };

export interface SessionContextValue {
  client: AppSupabaseClient;
  state: SessionState;
}

export const SessionContext = createContext<SessionContextValue | null>(null);
