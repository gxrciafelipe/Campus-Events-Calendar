import { render } from '@testing-library/react';
import type { RenderOptions } from '@testing-library/react';
import type { QueryClient } from '@tanstack/react-query';
import type { ReactElement, ReactNode } from 'react';
import { Providers } from '../app/providers';
import { createQueryClient } from '../lib/queryClient';
import { createSupabaseMock } from './supabaseMock';
import type { SupabaseMockOptions } from './supabaseMock';

interface RenderWithProvidersOptions extends Omit<RenderOptions, 'wrapper'> {
  supabase?: SupabaseMockOptions;
  /** Puts data in the cache before the first render, as a restored offline save would. */
  seedCache?: (queryClient: QueryClient) => void;
}

/** Renders with the app providers and a mocked Supabase client. Retries are off so errors show at once. */
export function renderWithProviders(ui: ReactElement, options: RenderWithProvidersOptions = {}) {
  const { supabase: supabaseOptions, seedCache, ...renderOptions } = options;
  const mock = createSupabaseMock(supabaseOptions);
  const queryClient = createQueryClient();
  queryClient.setDefaultOptions({
    queries: { ...queryClient.getDefaultOptions().queries, retry: false },
  });

  seedCache?.(queryClient);

  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <Providers client={mock.client} queryClient={queryClient}>
        {children}
      </Providers>
    );
  }

  return { ...render(ui, { wrapper: Wrapper, ...renderOptions }), mock, queryClient };
}
