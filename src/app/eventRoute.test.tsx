import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { act } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { makeEventDetail, makeEventListItem } from '../test/eventFixtures';
import { renderWithProviders } from '../test/renderWithProviders';
import { routes } from './router';

function renderAt(path: string, detail: unknown = makeEventDetail()) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const view = renderWithProviders(<RouterProvider router={router} />, {
    supabase: {
      initialSession: null,
      tables: { events: { data: [makeEventListItem()], error: null } },
      rows: { events: { data: detail, error: null } },
    },
  });
  return { router, ...view };
}

describe('/event/:id', () => {
  it('shows the dialog over the month the event is in when opened directly', async () => {
    const { router } = renderAt('/event/e1');

    expect(await screen.findByRole('dialog', { name: 'Movie night' })).toBeInTheDocument();
    // The calendar behind the dialog is hidden from assistive tech, but it is there.
    expect(
      await screen.findByRole('heading', { level: 1, name: 'March 2026', hidden: true }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/event/e1');
  });

  it('shows a skeleton first, with nothing behind it until the event says where it is', () => {
    renderAt('/event/e1');

    expect(screen.getByRole('dialog', { name: 'Loading event' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, hidden: true })).not.toBeInTheDocument();
  });

  it('says the event does not exist, over the current month', async () => {
    renderAt('/event/missing', null);

    expect(await screen.findByText("This event doesn't exist or was removed")).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 1, hidden: true })).toBeInTheDocument();
  });

  it('opens from an agenda row over the same view, and Esc closes it and returns focus to the row', async () => {
    const { router } = renderAt('/day/2026-03-10');
    const link = await screen.findByRole('link', { name: /Movie night/ });
    expect(link).toHaveAttribute('href', '/event/e1');
    link.focus();

    fireEvent.click(link);

    expect(await screen.findByRole('dialog', { name: 'Movie night' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/event/e1');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Tuesday, March 10, 2026', hidden: true }),
    ).toBeInTheDocument();

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(router.state.location.pathname).toBe('/day/2026-03-10');
    await waitFor(() => {
      expect(screen.getByRole('link', { name: /Movie night/ })).toHaveFocus();
    });
  });

  it('keeps the week view behind the dialog', async () => {
    renderAt('/week/2026-03-10');
    fireEvent.click(await screen.findByRole('link', { name: /Movie night/ }));

    await screen.findByRole('dialog', { name: 'Movie night' });

    expect(
      screen.getByRole('heading', { level: 1, name: 'March 8 – 14, 2026', hidden: true }),
    ).toBeInTheDocument();
  });

  it('closes on browser Back and stays on the calendar view', async () => {
    const { router } = renderAt('/day/2026-03-10');
    fireEvent.click(await screen.findByRole('link', { name: /Movie night/ }));
    await screen.findByRole('dialog', { name: 'Movie night' });

    await act(() => router.navigate(-1));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(router.state.location.pathname).toBe('/day/2026-03-10');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Tuesday, March 10, 2026' }),
    ).toBeInTheDocument();
  });

  it('closes by replacing the URL with the event month when it was opened directly', async () => {
    const { router } = renderAt('/event/e1');
    const dialog = await screen.findByRole('dialog', { name: 'Movie night' });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/month/2026-03');
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(router.state.historyAction).toBe('REPLACE');
  });
});
