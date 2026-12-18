import { screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../../test/renderWithProviders';
import type { QueryResult } from '../../test/supabaseMock';
import { AdminLayout } from './AdminLayout';

function renderLayout(reports: QueryResult) {
  const router = createMemoryRouter(
    [{ path: '/admin', element: <AdminLayout />, children: [{ index: true }] }],
    { initialEntries: ['/admin'] },
  );
  return renderWithProviders(<RouterProvider router={router} />, {
    supabase: { initialSession: null, tables: { event_reports: reports } },
  });
}

describe('AdminLayout', () => {
  it('shows how many reports are open next to Reports, counting without fetching rows', async () => {
    const { mock } = renderLayout({ data: null, error: null, count: 3 });

    expect(await screen.findByRole('link', { name: 'Reports (3 open)' })).toHaveAttribute(
      'href',
      '/admin/reports',
    );
    expect(mock.queryCalls).toContainEqual({
      table: 'event_reports',
      method: 'select',
      args: ['id', { count: 'exact', head: true }],
    });
    expect(mock.queryCalls).toContainEqual({
      table: 'event_reports',
      method: 'is',
      args: ['resolved_at', null],
    });
  });

  it('shows just Reports when none are open', async () => {
    const { mock } = renderLayout({ data: null, error: null, count: 0 });

    await waitFor(() => {
      expect(mock.fromCalls).toContain('event_reports');
    });
    expect(screen.getByRole('link', { name: 'Reports' })).toBeInTheDocument();
    expect(screen.queryByText(/open/)).not.toBeInTheDocument();
  });

  it('shows just Reports when the count cannot be loaded', async () => {
    const { mock } = renderLayout({ data: null, error: { message: 'boom' } });

    await waitFor(() => {
      expect(mock.fromCalls).toContain('event_reports');
    });
    expect(screen.getByRole('link', { name: 'Reports' })).toBeInTheDocument();
  });
});
