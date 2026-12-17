import { fireEvent, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '../../app/router';
import { renderWithProviders } from '../../test/renderWithProviders';

// Sunday, March 15, 2026, noon in the campus zone.
const NOW = new Date('2026-03-15T16:00:00Z');

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const rendered = renderWithProviders(<RouterProvider router={router} />, {
    supabase: { initialSession: null, tables: { events: { data: [], error: null } } },
  });
  return { router, ...rendered };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.stubGlobal(
    'matchMedia',
    (query: string) =>
      ({
        matches: true,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }) as unknown,
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('CalendarNav', () => {
  it.each([
    ['/month/2026-03', 'March 2026', 'month'],
    ['/week/2026-03-10', 'March 8 – 14, 2026', 'week'],
    ['/day/2026-03-10', 'Tuesday, March 10, 2026', 'day'],
  ])('at %s titles the page "%s" and presses %s', (path, title, view) => {
    renderAt(path);
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    for (const name of ['Month', 'Week', 'Day']) {
      expect(screen.getByRole('button', { name })).toHaveAttribute(
        'aria-pressed',
        String(name.toLowerCase() === view),
      );
    }
  });

  it.each([
    ['/month/2026-03', 'month'],
    ['/week/2026-03-10', 'week'],
    ['/day/2026-03-10', 'day'],
  ])('at %s names the step buttons for the %s', (path, view) => {
    renderAt(path);
    expect(screen.getByRole('button', { name: `Previous ${view}` })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Next ${view}` })).toBeInTheDocument();
  });

  it('steps to the next and previous period and back with the browser', async () => {
    const { router } = renderAt('/month/2026-03');
    fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(router.state.location.pathname).toBe('/month/2026-04');
    expect(screen.getByRole('heading', { level: 1, name: 'April 2026' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(router.state.location.pathname).toBe('/month/2026-02');

    await router.navigate(-1);
    expect(router.state.location.pathname).toBe('/month/2026-03');
    await router.navigate(1);
    expect(router.state.location.pathname).toBe('/month/2026-02');
  });

  it('goes to today in the current view from anywhere', () => {
    const { router } = renderAt('/week/2025-01-08');
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(router.state.location.pathname).toBe('/week/2026-03-15');

    fireEvent.click(screen.getByRole('button', { name: 'Month' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(router.state.location.pathname).toBe('/month/2026-03');
  });

  it('keeps the focused date when switching view', () => {
    const { router } = renderAt('/day/2026-04-02');
    fireEvent.click(screen.getByRole('button', { name: 'Week' }));
    expect(router.state.location.pathname).toBe('/week/2026-04-02');
    fireEvent.click(screen.getByRole('button', { name: 'Month' }));
    expect(router.state.location.pathname).toBe('/month/2026-04');
  });

  it("lands on the selected day's week when leaving the month view", () => {
    const { router } = renderAt('/month/2026-03?day=2026-03-10');
    fireEvent.click(screen.getByRole('button', { name: 'Week' }));
    expect(router.state.location.pathname).toBe('/week/2026-03-10');
  });

  it('prefetches the previous and next ranges of the view it shows', async () => {
    const { mock } = renderAt('/day/2026-03-10');
    // Range queries filter on the exclusive end and start of each day in the campus zone.
    await waitFor(() => {
      const ends = mock.queryCalls
        .filter((call) => call.method === 'lt' && call.args[0] === 'starts_at')
        .map((call) => call.args[1]);
      expect(ends).toEqual(
        expect.arrayContaining([
          '2026-03-11T04:00:00.000Z', // the day itself
          '2026-03-10T04:00:00.000Z', // previous day
          '2026-03-12T04:00:00.000Z', // next day
        ]),
      );
    });
  });

  it.each(['/month/not-a-month', '/month/2026-13', '/week/garbage', '/day/2026-02-30'])(
    'redirects the invalid %s to the current month',
    (path) => {
      const { router } = renderAt(path);
      expect(router.state.location.pathname).toBe('/month/2026-03');
      expect(screen.getByRole('heading', { level: 1, name: 'March 2026' })).toBeInTheDocument();
    },
  );

  it('keeps view and date on reload', () => {
    const { router, unmount } = renderAt('/week/2026-03-10');
    unmount();
    renderAt(router.state.location.pathname);
    expect(
      screen.getByRole('heading', { level: 1, name: 'March 8 – 14, 2026' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Week' })).toHaveAttribute('aria-pressed', 'true');
  });
});
