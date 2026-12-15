import { useState } from 'react';
import { RouterProvider } from 'react-router';
import { ToastProvider } from '../components/ui';
import type { AppSupabaseClient } from '../lib/supabase';
import { Providers } from './providers';
import { createAppRouter } from './router';

interface AppProps {
  client: AppSupabaseClient;
}

export function App({ client }: AppProps) {
  const [router] = useState(createAppRouter);

  return (
    <Providers client={client}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </Providers>
  );
}
