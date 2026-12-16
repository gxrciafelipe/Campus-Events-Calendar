import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../test/renderWithProviders';
import { makeSession, makeUser } from '../../test/supabaseMock';
import type { SupabaseMockOptions } from '../../test/supabaseMock';
import { DayView } from './DayView';

// Sunday March 15, 2026, noon in Detroit (EDT, UTC-4).
const NOW = new Date('2026-03-15T16:00:00Z');

function listItem(
  id: string,
  title: string,
  starts: string,
  ends: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    id,
    title,
    starts_at: starts,
    ends_at: ends,
    status: 'published',
    going_count: 1,
    location: 'Student Center',
    organization: { label: 'RA event', color_key: 'teal' },
    ...overrides,
  };
}

// Deliberately out of start order, to prove the view sorts.
const EVENTS = [
  listItem('late', 'Late snack', '2026-03-10T22:00:00Z', '2026-03-10T23:00:00Z'),
  listItem('early', 'Movie night', '2026-03-10T14:00:00Z', '2026-03-10T15:00:00Z'),
  listItem('mid', 'Trivia', '2026-03-10T18:00:00Z', '2026-03-10T19:00:00Z', {
    status: 'cancelled',
    organization: { label: 'BSU event', color_key: 'purple' },
  }),
  listItem('other-day', 'Spring fair', '2026-03-11T16:00:00Z', '2026-03-11T17:00:00Z'),
];

function renderDay(
  path: string,
  supabase: SupabaseMockOptions = {
    initialSession: null,
    tables: { events: { data: EVENTS, error: null } },
  },
) {
  const router = createMemoryRouter([{ path: '/day/:ymd', element: <DayView /> }], {
    initialEntries: [path],
  });
  return { router, ...renderWithProviders(<RouterProvider router={router} />, { supabase }) };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('DayView', () => {
  it('titles the page with the long date', async () => {
    renderDay('/day/2026-03-10');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Tuesday, March 10, 2026' }),
    ).toBeInTheDocument();
  });

  it("lists only that day's events, in start order", async () => {
    renderDay('/day/2026-03-10');
    const list = await screen.findByRole('list');
    const hrefs = within(list)
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'));
    expect(hrefs).toEqual(['/event/early', '/event/mid', '/event/late']);
  });

  it('shows an event that crosses midnight on both days', async () => {
    renderDay('/day/2026-03-11', {
      initialSession: null,
      tables: {
        events: {
          data: [listItem('night', 'Overnight', '2026-03-11T02:00:00Z', '2026-03-11T06:00:00Z')],
          error: null,
        },
      },
    });
    // 10 PM March 10 to 2 AM March 11 in Detroit: touches March 10 and 11.
    expect(await screen.findByRole('link', { name: /Overnight/ })).toBeInTheDocument();
  });

  it('shows a cancelled event struck through with the word "Cancelled"', async () => {
    renderDay('/day/2026-03-10');
    const link = await screen.findByRole('link', { name: /Trivia/ });
    expect(within(link).getByText('Trivia')).toHaveClass('line-through');
    expect(link).toHaveTextContent('Cancelled');
  });

  it('colors each organization label from its color key', async () => {
    renderDay('/day/2026-03-10');
    expect(await screen.findByText('BSU event')).toHaveClass('text-label-purple');
    expect(screen.getAllByText('RA event')[0]).toHaveClass('text-label-teal');
  });

  it('marks events the signed-in user is going to', async () => {
    renderDay('/day/2026-03-10', {
      initialSession: makeSession(makeUser({ id: 'user-1' })),
      tables: {
        events: { data: EVENTS, error: null },
        rsvps: { data: [{ event_id: 'mid' }], error: null },
      },
    });
    const going = await screen.findByRole('link', { name: /Trivia/ });
    await waitFor(() => expect(within(going).getByText('Going')).toBeInTheDocument());
    expect(
      within(screen.getByRole('link', { name: /Movie night/ })).queryByText('Going'),
    ).not.toBeInTheDocument();
  });

  it('says "Nothing scheduled for this day" on an empty day', async () => {
    renderDay('/day/2026-03-12');
    expect(await screen.findByText('Nothing scheduled for this day')).toBeInTheDocument();
  });

  it('falls back to today for an invalid day in the URL', async () => {
    renderDay('/day/not-a-day');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Sunday, March 15, 2026' }),
    ).toBeInTheDocument();
  });

  it('shows skeleton rows while loading, then the events', async () => {
    renderDay('/day/2026-03-10');
    expect(screen.getByRole('status', { name: 'Loading events' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
    await screen.findByRole('link', { name: /Movie night/ });
    expect(screen.queryByRole('status', { name: 'Loading events' })).not.toBeInTheDocument();
  });

  it('shows an error with a Retry button that loads again', async () => {
    const { mock } = renderDay('/day/2026-03-10', {
      initialSession: null,
      tables: { events: { data: null, error: { message: 'boom' } } },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load events.");
    const callsBefore = mock.fromCalls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(mock.fromCalls.length).toBeGreaterThan(callsBefore));
  });
});
