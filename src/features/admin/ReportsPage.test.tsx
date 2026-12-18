import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../../test/renderWithProviders';
import type { QueryResult, SupabaseMockOptions } from '../../test/supabaseMock';
import { ReportsPage } from './ReportsPage';
import type { AdminReport } from './types';

function report(id: string, overrides: Partial<AdminReport> = {}): AdminReport {
  return {
    id,
    reason: 'The time on this event is wrong.',
    created_at: '2026-03-02T15:00:00Z',
    event: {
      id: `event-${id}`,
      title: 'Movie night',
      starts_at: '2026-03-10T14:00:00Z',
      ends_at: '2026-03-10T15:30:00Z',
      organization: { name: 'Resident Council', label: 'RA event', color_key: 'teal' },
    },
    reporter: { display_name: 'Ada Lovelace' },
    ...overrides,
  };
}

const FIRST = report('r1');
const SECOND = report('r2', {
  reason: 'This is spam.\nIt links to a shop.',
  event: { ...FIRST.event, id: 'event-r2', title: 'Free phones' },
  reporter: null,
});

function ok(data: unknown): QueryResult {
  return { data, error: null };
}

/** `reports` can be a function, so a test can answer differently once a report is resolved. */
function renderPage(
  reports: QueryResult | (() => QueryResult),
  supabase: SupabaseMockOptions = {},
) {
  const router = createMemoryRouter([{ path: '/admin/reports', element: <ReportsPage /> }], {
    initialEntries: ['/admin/reports'],
  });
  return renderWithProviders(<RouterProvider router={router} />, {
    supabase: {
      initialSession: null,
      ...supabase,
      tables: {
        get event_reports() {
          return typeof reports === 'function' ? reports() : reports;
        },
      },
    },
  });
}

function rowOf(text: string): HTMLElement {
  const item = within(screen.getByRole('list'))
    .getAllByRole('listitem')
    .find((candidate) => candidate.textContent.includes(text));
  if (!item) throw new Error(`No row with ${text}`);
  return item;
}

describe('ReportsPage states', () => {
  it('shows a loading skeleton while reports load', () => {
    renderPage(ok([FIRST]));
    expect(screen.getByRole('status', { name: 'Loading reports' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
  });

  it('says so when there are no open reports', async () => {
    renderPage(ok([]));
    expect(await screen.findByText('No open reports.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('shows an error with a Retry button that refetches', async () => {
    const { mock } = renderPage({ data: null, error: { message: 'boom' } });
    expect(await screen.findByText("Couldn't load reports.")).toBeInTheDocument();
    const before = mock.fromCalls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(mock.fromCalls.length).toBeGreaterThan(before);
    });
  });
});

describe('the list', () => {
  it('asks for open reports only, oldest first, with their event and reporter', async () => {
    const { mock } = renderPage(ok([FIRST]));
    await screen.findByRole('list');

    expect(mock.queryCalls).toContainEqual({
      table: 'event_reports',
      method: 'select',
      args: [
        'id, reason, created_at, event:events(id, title, starts_at, ends_at, organization:organizations(name, label, color_key)), reporter:profiles(display_name)',
      ],
    });
    expect(mock.queryCalls).toContainEqual({
      table: 'event_reports',
      method: 'is',
      args: ['resolved_at', null],
    });
    expect(mock.queryCalls).toContainEqual({
      table: 'event_reports',
      method: 'order',
      args: ['created_at', { ascending: true }],
    });
  });

  it('shows the event, the reason and who reported it when', async () => {
    renderPage(ok([FIRST, SECOND]));
    await screen.findByRole('list');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);

    const first = rowOf('Movie night');
    expect(within(first).getByRole('link', { name: 'Movie night' })).toHaveAttribute(
      'href',
      '/admin/events/event-r1',
    );
    expect(first).toHaveTextContent('RA event');
    expect(first).toHaveTextContent('Tuesday, March 10, 2026');
    expect(first).toHaveTextContent('The time on this event is wrong.');
    expect(first).toHaveTextContent('Reported by Ada Lovelace on Monday, March 2, 2026');
  });

  it('keeps line breaks in a reason, and names a reporter whose account is gone', async () => {
    renderPage(ok([FIRST, SECOND]));
    await screen.findByRole('list');

    const second = rowOf('Free phones');
    const reason = within(second).getByText(/This is spam\./);
    expect(reason.textContent).toBe('This is spam.\nIt links to a shop.');
    expect(reason).toHaveClass('whitespace-pre-wrap');
    expect(second).toHaveTextContent('Reported by a deleted account');
  });
});

describe('resolving', () => {
  it('marks the report resolved, takes it off the list and keeps focus on the page', async () => {
    const state = { resolved: false };
    const { mock } = renderPage(() => ok(state.resolved ? [SECOND] : [FIRST, SECOND]));
    await screen.findByRole('list');

    state.resolved = true;
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Mark the report by Ada Lovelace about Movie night resolved',
      }),
    );

    await waitFor(() => {
      expect(screen.getAllByRole('listitem')).toHaveLength(1);
    });
    expect(screen.queryByText('Movie night')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Reports' })).toHaveFocus();
    expect(mock.updateCalls).toEqual([
      ['event_reports', { resolved_at: expect.any(String) as unknown }],
    ]);
    expect(mock.eqCalls).toContainEqual(['id', 'r1']);
  });

  it('keeps the report and says so when resolving fails', async () => {
    renderPage(ok([FIRST, SECOND]), {
      updates: { event_reports: { data: null, error: { message: 'kaboom' } } },
    });
    await screen.findByRole('list');

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Mark the report by a deleted account about Free phones resolved',
      }),
    );

    expect(await within(rowOf('Free phones')).findByRole('alert')).toHaveTextContent(
      "Couldn't mark this report resolved. Try again.",
    );
    expect(within(rowOf('Movie night')).queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });
});
