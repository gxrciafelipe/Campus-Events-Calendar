import { render } from '@testing-library/react';
import type { RenderOptions } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { Providers } from '../app/providers';
import { createQueryClient } from '../lib/queryClient';
import { createSupabaseMock } from './supabaseMock';
import type { SupabaseMockOptions } from './supabaseMock';

interface RenderWithProvidersOptions extends Omit<RenderOptions, 'wrapper'> {
  supabase?: SupabaseMockOptions;
}

/** Renders with the app providers and a mocked Supabase client. Retries are off so errors show at once. */
export function renderWithProviders(ui: ReactElement, options: RenderWithProvidersOptions = {}) {
  const { supabase: supabaseOptions, ...renderOptions } = options;
  const mock = createSupabaseMock(supabaseOptions);
  const queryClient = createQueryClient();
  queryClient.setDefaultOptions({
    queries: { ...queryClient.getDefaultOptions().queries, retry: false },
  });

  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <Providers client={mock.client} queryClient={queryClient}>
        {children}
      </Providers>
    );
  }

  return { ...render(ui, { wrapper: Wrapper, ...renderOptions }), mock, queryClient };
}
