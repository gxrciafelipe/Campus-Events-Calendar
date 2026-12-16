import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../test/renderWithProviders';
import { makeSession, makeUser } from '../../test/supabaseMock';
import type { SupabaseMockOptions } from '../../test/supabaseMock';
import { MonthView } from './MonthView';

// Sunday March 15, 2026, noon in Detroit (EDT, UTC-4).
const NOW = new Date('2026-03-15T16:00:00Z');

function stubViewport(wide: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: wide,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

interface ListItemOptions {
  id: string;
  title: string;
  starts: string;
  ends: string;
  status?: string;
  color?: string;
  label?: string;
}

function listItem({
  id,
  title,
  starts,
  ends,
  status = 'published',
  color = 'teal',
  label = 'RA event',
}: ListItemOptions) {
  return {
    id,
    title,
    starts_at: starts,
    ends_at: ends,
    status,
    going_count: 2,
    location: 'Student Center',
    organization: { label, color_key: color },
  };
}

// Four events on Tuesday March 10 (past), one cancelled on Thursday March 12, one upcoming on March 20.
const EVENTS = [
  listItem({
    id: 'e1',
    title: 'Movie night',
    starts: '2026-03-10T14:00:00Z',
    ends: '2026-03-10T15:00:00Z',
  }),
  listItem({
    id: 'e2',
    title: 'Game hour',
    starts: '2026-03-10T16:00:00Z',
    ends: '2026-03-10T17:00:00Z',
    color: 'purple',
    label: 'BSU event',
  }),
  listItem({
    id: 'e3',
    title: 'Study break',
    starts: '2026-03-10T18:00:00Z',
    ends: '2026-03-10T19:00:00Z',
  }),
  listItem({
    id: 'e4',
    title: 'Late snack',
    starts: '2026-03-10T22:00:00Z',
    ends: '2026-03-10T23:00:00Z',
  }),
  listItem({
    id: 'e5',
    title: 'Trivia',
    starts: '2026-03-12T23:00:00Z',
    ends: '2026-03-13T00:00:00Z',
    status: 'cancelled',
  }),
  listItem({
    id: 'e6',
    title: 'Spring fair',
    starts: '2026-03-20T16:00:00Z',
    ends: '2026-03-20T18:00:00Z',
  }),
];

function renderMonth(
  path: string,
  supabase: SupabaseMockOptions = {
    initialSession: null,
    tables: { events: { data: EVENTS, error: null } },
  },
) {
  const router = createMemoryRouter([{ path: '/month/:ym', element: <MonthView /> }], {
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
  vi.unstubAllGlobals();
});

describe('MonthView grid', () => {
  it.each([
    ['2026-02', 4],
    ['2026-03', 5],
    ['2026-08', 6],
  ])('shows the right number of weeks for %s', async (month, weeks) => {
    stubViewport(true);
    renderMonth(`/month/${month}`, {
      initialSession: null,
      tables: { events: { data: [], error: null } },
    });
    const grid = await screen.findByRole('grid');
    // One header row plus one row per week.
    expect(within(grid).getAllByRole('row')).toHaveLength(weeks + 1);
    expect(within(grid).getAllByRole('gridcell')).toHaveLength(weeks * 7);
  });

  it('titles the page with the month and starts the week on Sunday', async () => {
    stubViewport(true);
    renderMonth('/month/2026-03');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'March 2026' }),
    ).toBeInTheDocument();
    const headers = (await screen.findAllByRole('columnheader')).map(
      (header) => header.textContent,
    );
    expect(headers).toEqual(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
  });

  it('falls back to the current month for an invalid month in the URL', async () => {
    stubViewport(true);
    renderMonth('/month/not-a-month');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'March 2026' }),
    ).toBeInTheDocument();
  });

  it('names each day with its date and event count', async () => {
    stubViewport(true);
    renderMonth('/month/2026-03');
    expect(
      await screen.findByRole('gridcell', { name: 'Tuesday, March 10, 4 events' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('gridcell', { name: 'Thursday, March 12, 1 event' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('gridcell', { name: 'Monday, March 9, no events' }),
    ).toBeInTheDocument();
  });

  it('marks today with aria-current="date" and nothing else', async () => {
    stubViewport(true);
    renderMonth('/month/2026-03');
    const today = await screen.findByRole('gridcell', { name: 'Sunday, March 15, no events' });
    expect(today).toHaveAttribute('aria-current', 'date');
    expect(document.querySelectorAll('[aria-current="date"]')).toHaveLength(1);
  });

  it('shows days outside the month, in the grid range, with their events', async () => {
    stubViewport(true);
    renderMonth('/month/2026-03', {
      initialSession: null,
      tables: {
        events: {
          data: [
            listItem({
              id: 'a1',
              title: 'April kickoff',
              starts: '2026-04-02T16:00:00Z',
              ends: '2026-04-02T17:00:00Z',
            }),
          ],
          error: null,
        },
      },
    });
    const cell = await screen.findByRole('gridcell', { name: 'Thursday, April 2, 1 event' });
    expect(within(cell).getByRole('link', { name: /April kickoff/ })).toBeInTheDocument();
    // Not "No events this month": the only event is outside March.
    expect(screen.getByText('No events this month')).toBeInTheDocument();
  });
});

describe('MonthView on a wide screen', () => {
  beforeEach(() => stubViewport(true));

  it('shows up to three chips and "+n" for the rest', async () => {
    renderMonth('/month/2026-03');
    const cell = await screen.findByRole('gridcell', { name: 'Tuesday, March 10, 4 events' });
    const links = within(cell).getAllByRole('link');
    expect(links).toHaveLength(4);
    expect(within(cell).getByRole('link', { name: /Movie night/ })).toHaveAttribute(
      'href',
      '/event/e1',
    );
    expect(within(cell).getByRole('link', { name: /Study break/ })).toBeInTheDocument();
    expect(within(cell).queryByRole('link', { name: /Late snack/ })).not.toBeInTheDocument();
    const more = within(cell).getByRole('link', { name: '1 more event on Tuesday, March 10' });
    expect(more).toHaveTextContent('+1');
    expect(more).toHaveAttribute('href', '/day/2026-03-10');
  });

  it('shows the start time, a one-line title and the organization label for screen readers', async () => {
    renderMonth('/month/2026-03');
    const chip = await screen.findByRole('link', { name: /Movie night/ });
    expect(chip).toHaveTextContent('10:00 AM');
    expect(chip).toHaveTextContent('RA event');
    expect(within(chip).getByText('Movie night')).toHaveClass('truncate');
  });

  it('colors the organization dot from its color key, falling back to slate', async () => {
    renderMonth('/month/2026-03', {
      initialSession: null,
      tables: {
        events: {
          data: [
            listItem({
              id: 'p',
              title: 'Purple one',
              starts: '2026-03-10T14:00:00Z',
              ends: '2026-03-10T15:00:00Z',
              color: 'purple',
            }),
            listItem({
              id: 'u',
              title: 'Unknown one',
              starts: '2026-03-11T14:00:00Z',
              ends: '2026-03-11T15:00:00Z',
              color: 'not-a-key',
            }),
          ],
          error: null,
        },
      },
    });
    const purple = await screen.findByRole('link', { name: /Purple one/ });
    expect(purple.querySelector('.bg-label-purple')).not.toBeNull();
    expect(
      screen.getByRole('link', { name: /Unknown one/ }).querySelector('.bg-label-slate'),
    ).not.toBeNull();
  });

  it('strikes through and labels a cancelled event', async () => {
    renderMonth('/month/2026-03');
    const chip = await screen.findByRole('link', { name: /Trivia/ });
    expect(within(chip).getByText('Trivia')).toHaveClass('line-through');
    expect(chip).toHaveClass('text-text-muted');
    expect(chip).toHaveTextContent('Cancelled');
  });

  it('mutes past events and leaves upcoming ones at full contrast', async () => {
    renderMonth('/month/2026-03');
    expect(await screen.findByRole('link', { name: /Movie night/ })).toHaveClass('text-text-muted');
    expect(screen.getByRole('link', { name: /Spring fair/ })).toHaveClass('text-text');
  });

  it('marks events the signed-in user is going to', async () => {
    renderMonth('/month/2026-03', {
      initialSession: makeSession(makeUser({ id: 'user-1' })),
      tables: {
        events: { data: EVENTS, error: null },
        rsvps: { data: [{ event_id: 'e6' }], error: null },
      },
    });
    const going = await screen.findByRole('link', { name: /Spring fair/ });
    await waitFor(() => expect(within(going).getByText('Going')).toBeInTheDocument());
    expect(
      within(screen.getByRole('link', { name: /Movie night/ })).queryByText('Going'),
    ).toBeNull();
  });

  it('does not list a day under the grid, and selecting a day highlights it', async () => {
    const { router } = renderMonth('/month/2026-03');
    const cell = await screen.findByRole('gridcell', { name: 'Tuesday, March 10, 4 events' });
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument();
    fireEvent.click(cell);
    expect(router.state.location.search).toBe('?day=2026-03-10');
    expect(cell).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument();
  });

  it('keeps the selected day in the URL across a reload', async () => {
    renderMonth('/month/2026-03?day=2026-03-12');
    const cell = await screen.findByRole('gridcell', { name: 'Thursday, March 12, 1 event' });
    expect(cell).toHaveAttribute('aria-selected', 'true');
  });
});

describe('MonthView on a narrow screen', () => {
  beforeEach(() => stubViewport(false));

  it('shows up to three dots and "+n" instead of chips', async () => {
    renderMonth('/month/2026-03');
    const cell = await screen.findByRole('gridcell', { name: 'Tuesday, March 10, 4 events' });
    expect(within(cell).queryByRole('link')).not.toBeInTheDocument();
    expect(cell.querySelectorAll('.bg-label-teal, .bg-label-purple')).toHaveLength(3);
    expect(cell).toHaveTextContent('+1');
  });

  it('lists today under the grid before any day is chosen', async () => {
    renderMonth('/month/2026-03');
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Sunday, March 15, 2026' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Nothing scheduled for this day')).toBeInTheDocument();
  });

  it('lists the events of a tapped day, linking each to its page', async () => {
    const { router } = renderMonth('/month/2026-03');
    fireEvent.click(await screen.findByRole('gridcell', { name: 'Tuesday, March 10, 4 events' }));

    const heading = await screen.findByRole('heading', {
      level: 2,
      name: 'Tuesday, March 10, 2026',
    });
    expect(router.state.location.search).toBe('?day=2026-03-10');
    const list = within(heading.closest('section') ?? document.body).getByRole('list');
    const items = within(list).getAllByRole('listitem');
    expect(items.map((item) => within(item).getByRole('link').getAttribute('href'))).toEqual([
      '/event/e1',
      '/event/e2',
      '/event/e3',
      '/event/e4',
    ]);
    expect(items[0]).toHaveTextContent('10:00 AM – 11:00 AM');
    expect(items[0]).toHaveTextContent('RA event · Student Center');
    expect(items[0]?.querySelector('.text-label-teal')).not.toBeNull();
  });

  it('labels a cancelled event in the day list', async () => {
    renderMonth('/month/2026-03?day=2026-03-12');
    const link = await screen.findByRole('link', { name: /Trivia/ });
    expect(link).toHaveTextContent('Cancelled');
    expect(within(link).getByText('Trivia')).toHaveClass('line-through');
  });

  it('lists nothing under the grid for another month until a day is chosen', async () => {
    renderMonth('/month/2026-04');
    await screen.findByRole('grid');
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument();
  });
});

describe('MonthView keyboard', () => {
  beforeEach(() => stubViewport(true));

  it('has one tab stop in the grid: today, to start with', async () => {
    renderMonth('/month/2026-03');
    const cells = await screen.findAllByRole('gridcell');
    const stops = cells.filter((cell) => cell.tabIndex === 0);
    expect(stops).toHaveLength(1);
    expect(stops[0]).toHaveAccessibleName('Sunday, March 15, no events');
  });

  it('moves focus with the arrow keys, Home and End', async () => {
    renderMonth('/month/2026-03');
    const start = await screen.findByRole('gridcell', { name: 'Sunday, March 15, no events' });
    start.focus();

    fireEvent.keyDown(start, { key: 'ArrowRight' });
    expect(document.activeElement).toHaveAccessibleName('Monday, March 16, no events');

    fireEvent.keyDown(document.activeElement ?? start, { key: 'ArrowDown' });
    expect(document.activeElement).toHaveAccessibleName('Monday, March 23, no events');

    fireEvent.keyDown(document.activeElement ?? start, { key: 'ArrowLeft' });
    expect(document.activeElement).toHaveAccessibleName('Sunday, March 22, no events');

    fireEvent.keyDown(document.activeElement ?? start, { key: 'ArrowUp' });
    expect(document.activeElement).toHaveAccessibleName('Sunday, March 15, no events');

    fireEvent.keyDown(document.activeElement ?? start, { key: 'End' });
    expect(document.activeElement).toHaveAccessibleName('Saturday, March 21, no events');

    fireEvent.keyDown(document.activeElement ?? start, { key: 'Home' });
    expect(document.activeElement).toHaveAccessibleName('Sunday, March 15, no events');
  });

  it('moves the tab stop with focus and stops at the edges of the grid', async () => {
    renderMonth('/month/2026-03');
    const first = await screen.findByRole('gridcell', { name: 'Sunday, March 1, no events' });
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(screen.getByRole('gridcell', { name: 'Monday, March 2, no events' })).toHaveAttribute(
      'tabindex',
      '0',
    );
    expect(first).toHaveAttribute('tabindex', '-1');
  });

  it('selects the focused day with Enter', async () => {
    const { router } = renderMonth('/month/2026-03');
    const cell = await screen.findByRole('gridcell', { name: 'Thursday, March 12, 1 event' });
    cell.focus();
    fireEvent.keyDown(cell, { key: 'Enter' });
    expect(router.state.location.search).toBe('?day=2026-03-12');
    expect(cell).toHaveAttribute('aria-selected', 'true');
  });

  it('leaves keys pressed on a chip to the chip', async () => {
    const { router } = renderMonth('/month/2026-03');
    const chip = await screen.findByRole('link', { name: /Trivia/ });
    fireEvent.keyDown(chip, { key: 'Enter' });
    expect(router.state.location.search).toBe('');
  });
});

describe('MonthView states', () => {
  beforeEach(() => stubViewport(true));

  it('shows a grid-shaped skeleton while the session loads, then the grid', async () => {
    renderMonth('/month/2026-03', {
      initialSession: undefined,
      tables: { events: { data: EVENTS, error: null } },
    });
    const skeleton = screen.getByRole('status', { name: 'Loading events' });
    expect(skeleton).toHaveAttribute('aria-busy', 'true');
    // Header row plus five weeks of seven cells.
    expect(skeleton.querySelectorAll('.grid.grid-cols-7')).toHaveLength(6);
    expect(screen.queryByRole('grid')).not.toBeInTheDocument();
  });

  it('shows "No events this month" under an intact grid', async () => {
    renderMonth('/month/2026-03', {
      initialSession: null,
      tables: { events: { data: [], error: null } },
    });
    expect(await screen.findByText('No events this month')).toBeInTheDocument();
    expect(screen.getByRole('grid')).toBeInTheDocument();
    expect(screen.getAllByRole('gridcell')).toHaveLength(35);
  });

  it('does not say the month is empty when it has events', async () => {
    renderMonth('/month/2026-03');
    await screen.findByRole('grid');
    expect(screen.queryByText('No events this month')).not.toBeInTheDocument();
  });

  it('suggests checking the connection when the network is down', async () => {
    renderMonth('/month/2026-03', {
      initialSession: null,
      tables: { events: { data: null, error: { message: 'Failed to fetch' } } },
    });
    // A dropped connection is retried once before the error shows.
    expect(await screen.findByRole('alert', {}, { timeout: 4000 })).toHaveTextContent(
      "Couldn't load events. Check your connection and try again.",
    );
  }, 8000);

  it('shows an error with Retry, which loads again', async () => {
    const { mock } = renderMonth('/month/2026-03', {
      initialSession: null,
      tables: { events: { data: null, error: { message: 'boom' } } },
    });
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent("Couldn't load events.");
    expect(screen.queryByRole('grid')).not.toBeInTheDocument();
    expect(mock.fromCalls.filter((table) => table === 'events')).toHaveLength(1);

    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await waitFor(() =>
      expect(mock.fromCalls.filter((table) => table === 'events')).toHaveLength(2),
    );
  });

  it('says so when access is denied', async () => {
    renderMonth('/month/2026-03', {
      initialSession: null,
      tables: { events: { data: null, error: { message: 'denied', code: '42501' } } },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "You don't have access to these events.",
    );
  });
});
