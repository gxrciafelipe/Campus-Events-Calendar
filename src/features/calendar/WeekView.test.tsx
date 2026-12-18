import { screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../test/renderWithProviders';
import { makeSession, makeUser } from '../../test/supabaseMock';
import type { SupabaseMockOptions } from '../../test/supabaseMock';
import { WeekView } from './WeekView';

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

// Events spread across the week: Sunday to Saturday March 15-21, 2026
const EVENTS = [
  listItem('sunday', 'Sunday service', '2026-03-15T14:00:00Z', '2026-03-15T15:00:00Z'),
  listItem('monday', 'Monday meeting', '2026-03-16T14:00:00Z', '2026-03-16T15:00:00Z'),
  listItem('tuesday', 'Tuesday tech talk', '2026-03-17T14:00:00Z', '2026-03-17T15:00:00Z'),
  listItem('wednesday', 'Wednesday workshop', '2026-03-18T14:00:00Z', '2026-03-18T15:00:00Z'),
  listItem('thursday', 'Thursday theater', '2026-03-19T14:00:00Z', '2026-03-19T15:00:00Z'),
  listItem('friday', 'Friday film', '2026-03-20T14:00:00Z', '2026-03-20T15:00:00Z'),
  listItem('saturday', 'Saturday social', '2026-03-21T14:00:00Z', '2026-03-21T15:00:00Z'),
];

function renderWeek(
  path: string,
  supabase: SupabaseMockOptions = {
    initialSession: null,
    tables: { events: { data: EVENTS, error: null } },
  },
) {
  const router = createMemoryRouter([{ path: '/week/:ymd', element: <WeekView /> }], {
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

describe('WeekView', () => {
  it('shows seven days starting on Sunday', async () => {
    renderWeek('/week/2026-03-17'); // Tuesday
    // Should show Sun 15 - Sat 21
    expect(await screen.findByText('Sun')).toBeInTheDocument();
    expect(screen.getByText('Mon')).toBeInTheDocument();
    expect(screen.getByText('Tue')).toBeInTheDocument();
    expect(screen.getByText('Wed')).toBeInTheDocument();
    expect(screen.getByText('Thu')).toBeInTheDocument();
    expect(screen.getByText('Fri')).toBeInTheDocument();
    expect(screen.getByText('Sat')).toBeInTheDocument();
  });

  it('marks today with a filled circle and aria-current', async () => {
    renderWeek('/week/2026-03-17'); // Tuesday, but today is Sunday March 15
    // Find the circle with today's date (15). Its text uses the token that pairs with --primary.
    const circles = screen.getAllByText('15');
    expect(circles[0]).toHaveClass('bg-primary', 'text-on-primary');
    expect(screen.getByRole('heading', { name: 'Sun 15' })).toHaveAttribute('aria-current', 'date');
    expect(screen.getByRole('heading', { name: 'Mon 16' })).not.toHaveAttribute('aria-current');
  });

  it('shows events for each day on its row', async () => {
    renderWeek('/week/2026-03-15');
    expect(await screen.findByRole('link', { name: /Sunday service/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Monday meeting/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Saturday social/ })).toBeInTheDocument();
  });

  it('shows "No events" for days without events', async () => {
    renderWeek('/week/2026-03-15', {
      initialSession: null,
      tables: {
        events: {
          data: [listItem('single', 'One event', '2026-03-15T14:00:00Z', '2026-03-15T15:00:00Z')],
          error: null,
        },
      },
    });
    expect(await screen.findByText('One event')).toBeInTheDocument();
    // Count how many "No events" text appear (should be 6 for Mon-Sat)
    const noEvents = screen.getAllByText('No events');
    expect(noEvents.length).toBe(6);
  });

  it('marks events the user is going to', async () => {
    renderWeek('/week/2026-03-15', {
      initialSession: makeSession(makeUser({ id: 'user-1' })),
      tables: {
        events: { data: EVENTS, error: null },
        rsvps: { data: [{ event_id: 'monday' }, { event_id: 'friday' }], error: null },
      },
    });
    // Monday should be marked as going
    const mondayEvent = await screen.findByRole('link', { name: /Monday meeting/ });
    expect(within(mondayEvent).getByText('Going')).toBeInTheDocument();
    // Friday should be marked as going
    const fridayEvent = screen.getByRole('link', { name: /Friday film/ });
    expect(within(fridayEvent).getByText('Going')).toBeInTheDocument();
    // Sunday should not be marked as going
    const sundayEvent = screen.getByRole('link', { name: /Sunday service/ });
    expect(within(sundayEvent).queryByText('Going')).not.toBeInTheDocument();
  });

  it('uses responsive layout: grid on 1024px+, stacked below', async () => {
    // The layout uses lg:grid-cols-7, so by default it stacks (1 column)
    // and on lg (1024px+) it becomes 7 columns.
    // We can test the class is present on the wrapper.
    const { container } = renderWeek('/week/2026-03-15');
    const wrapper = container.querySelector('[class*="lg:grid-cols-7"]');
    expect(wrapper).toBeInTheDocument();
    expect(wrapper).toHaveClass('grid', 'md:gap-4', 'lg:grid-cols-7');
  });

  it('shows skeleton rows while loading', async () => {
    renderWeek('/week/2026-03-15');
    expect(screen.getAllByRole('status', { name: 'Loading events' })[0]).toHaveAttribute(
      'aria-busy',
      'true',
    );
    // Wait for events to appear
    await screen.findByRole('link', { name: /Sunday service/ });
    // Skeletons should be gone
    expect(screen.queryByRole('status', { name: 'Loading events' })).not.toBeInTheDocument();
  });

  it('falls back to this week when given an invalid date', async () => {
    renderWeek('/week/not-a-date');
    // Should show today's week (Sunday March 15 to Saturday March 21)
    expect(await screen.findByText('Sun')).toBeInTheDocument();
    // Today (Sunday) should be marked
    const circles = screen.getAllByText('15');
    expect(circles[0]).toHaveClass('bg-primary');
  });
});
