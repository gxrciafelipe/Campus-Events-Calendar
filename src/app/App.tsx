import { useState } from 'react';
import { RouterProvider } from 'react-router';
import { ToastProvider } from '../components/ui';
import type { AppSupabaseClient } from '../lib/supabase';
import { Providers } from './providers';
import { createAppRouter } from './router';

interface AppProps {
  client: AppSupabaseClient;
  /** Keep calendar data on this device for offline use. */
  persistCache?: boolean;
}

export function App({ client, persistCache = false }: AppProps) {
  const [router] = useState(createAppRouter);

  return (
    <Providers client={client} persistCache={persistCache}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </Providers>
  );
}
