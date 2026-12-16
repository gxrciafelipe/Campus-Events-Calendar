import { useState } from 'react';
import type { ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { SessionProvider } from '../features/auth';
import { createQueryClient } from '../lib/queryClient';
import type { AppSupabaseClient } from '../lib/supabase';

interface ProvidersProps {
  client: AppSupabaseClient;
  queryClient?: QueryClient;
  children: ReactNode;
}

export function Providers({ client, queryClient, children }: ProvidersProps) {
  const [ownQueryClient] = useState(createQueryClient);

  return (
    <QueryClientProvider client={queryClient ?? ownQueryClient}>
      <SessionProvider client={client}>{children}</SessionProvider>
    </QueryClientProvider>
  );
}
