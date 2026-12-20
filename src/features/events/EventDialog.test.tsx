import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeEventDetail } from '../../test/eventFixtures';
import { renderWithProviders } from '../../test/renderWithProviders';
import { makeSession, makeUser } from '../../test/supabaseMock';
import { EventDialog } from './EventDialog';

const makeDetail = makeEventDetail;

function renderDialog(
  detail: unknown,
  {
    error = null,
    onClose = vi.fn(),
  }: { error?: { message: string } | null; onClose?: () => void } = {},
) {
  return {
    onClose,
    ...renderWithProviders(
      <MemoryRouter>
        <EventDialog id="e1" onClose={onClose} />
      </MemoryRouter>,
      {
        supabase: { initialSession: null, tables: { events: { data: detail, error } } },
      },
    ),
  };
}

function follows(first: Element, second: Element) {
  return Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
}

function renderDialogAs(canManage: boolean | null, detail: unknown = makeDetail()) {
  return renderWithProviders(
    <MemoryRouter>
      <EventDialog id="e1" onClose={vi.fn()} />
    </MemoryRouter>,
    {
      supabase: {
        initialSession: canManage === null ? null : makeSession(makeUser({ id: 'user-1' })),
        tables: { events: { data: detail, error: null } },
        rpcs: { can_manage_event: { data: canManage ?? false, error: null } },
      },
    },
  );
}

describe('EventDialog', () => {
  describe('attendee list link', () => {
    it('is shown to someone who can manage the event, pointing at the list', async () => {
      const { mock } = renderDialogAs(true);

      const link = await screen.findByRole('link', { name: "See who's going" });
      expect(link).toHaveAttribute('href', '/orgs/org-1/events/e1/attendees');
      expect(mock.rpcCalls).toContainEqual({ name: 'can_manage_event', args: { event_id: 'e1' } });
    });

    it('is not shown to a signed-in user who cannot manage the event, who still sees the count', async () => {
      renderDialogAs(false);
      const dialog = await screen.findByRole('dialog', { name: 'Movie night' });

      expect(await within(dialog).findByText('3 going')).toBeInTheDocument();
      await waitFor(() =>
        expect(screen.queryByRole('link', { name: "See who's going" })).toBeNull(),
      );
    });

    it('is not shown to a signed-out visitor, and the check is never made', async () => {
      const { mock } = renderDialogAs(null);
      await screen.findByRole('dialog', { name: 'Movie night' });

      expect(screen.queryByRole('link', { name: "See who's going" })).not.toBeInTheDocument();
      expect(mock.rpcCalls).toEqual([]);
    });
  });

  describe('attendance request', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('comes after the Going button and is quieter, during the event', async () => {
      // The fixture event runs 14:00 to 15:30 UTC on March 10, 2026.
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-03-10T14:30:00Z') });
      const none = { data: null, error: null };
      renderWithProviders(
        <MemoryRouter>
          <EventDialog id="e1" onClose={vi.fn()} />
        </MemoryRouter>,
        {
          supabase: {
            initialSession: makeSession(makeUser({ id: 'user-1' })),
            tables: {
              events: { data: makeDetail(), error: null },
              rsvps: none,
              attendance_requests: none,
              attendance_verifications: none,
            },
          },
        },
      );

      const request = await screen.findByRole('button', { name: 'I was there' });
      const going = await screen.findByRole('button', { name: "I'm going" });
      expect(follows(going, request)).toBe(true);
      expect(request.className).not.toContain('bg-primary');
    });
  });

  describe('report action', () => {
    it('sits at the very bottom of the dialog, after the add-to-calendar actions', async () => {
      renderDialogAs(false);
      const dialog = await screen.findByRole('dialog', { name: 'Movie night' });
      const report = await within(dialog).findByRole('button', { name: 'Report' });

      const exportSlot = dialog.querySelector('[data-slot="export"]');
      expect(exportSlot).not.toBeNull();
      if (exportSlot) expect(follows(exportSlot, report)).toBe(true);
      const article = within(dialog).getByRole('article');
      expect(article.lastElementChild?.lastElementChild).toBe(report);
    });

    it('is not offered to a signed-out visitor', async () => {
      renderDialogAs(null);
      await screen.findByRole('dialog', { name: 'Movie night' });

      expect(screen.queryByRole('button', { name: 'Report' })).not.toBeInTheDocument();
    });
  });

  it('shows a skeleton while the event loads', () => {
    renderDialog(makeDetail());

    const dialog = screen.getByRole('dialog', { name: 'Loading event' });
    expect(dialog.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByText('Movie night')).not.toBeInTheDocument();
  });

  it('is a labelled modal named after the event', async () => {
    renderDialog(makeDetail());

    expect(await screen.findByRole('dialog', { name: 'Movie night' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Movie night' })).toBeInTheDocument();
  });

  it('shows the content in order: flyer, title, organization, going slot, when, place, hosts, category, description, export slot', async () => {
    renderDialog(makeDetail());
    const dialog = await screen.findByRole('dialog', { name: 'Movie night' });

    const parts = [
      within(dialog).getByRole('img', { name: 'Flyer for Movie night' }),
      within(dialog).getByRole('heading', { name: 'Movie night' }),
      within(dialog).getByText('RA event'),
      dialog.querySelector('[data-slot="going"]'),
      within(dialog).getByText('When', { selector: 'dt' }),
      within(dialog).getByText('Place', { selector: 'dt' }),
      within(dialog).getByText('Hosts', { selector: 'dt' }),
      within(dialog).getByText('Category', { selector: 'dt' }),
      within(dialog).getByText(/Popcorn provided\./),
      dialog.querySelector('[data-slot="export"]'),
    ];

    parts.forEach((part, index) => {
      expect(part).not.toBeNull();
      const next = parts[index + 1];
      if (part && next) expect(follows(part, next)).toBe(true);
    });
  });

  it('formats the date, time, place, hosts and category', async () => {
    renderDialog(makeDetail());
    const dialog = await screen.findByRole('dialog', { name: 'Movie night' });

    expect(within(dialog).getByText('Tuesday, March 10, 2026')).toBeInTheDocument();
    expect(within(dialog).getByText('10:00 AM – 11:30 AM')).toBeInTheDocument();
    expect(within(dialog).getByText('Student Center')).toBeInTheDocument();
    expect(within(dialog).getByText('Ada Lovelace, Grace Hopper')).toBeInTheDocument();
    expect(within(dialog).getByText('Social')).toBeInTheDocument();
  });

  describe('host names', () => {
    it('link to each host’s profile for a signed-in user', async () => {
      renderDialogAs(false);
      const dialog = await screen.findByRole('dialog', { name: 'Movie night' });

      expect(await within(dialog).findByRole('link', { name: 'Ada Lovelace' })).toHaveAttribute(
        'href',
        '/people/h1',
      );
      expect(within(dialog).getByRole('link', { name: 'Grace Hopper' })).toHaveAttribute(
        'href',
        '/people/h2',
      );
    });

    it('are plain text for a visitor, who cannot open profiles', async () => {
      renderDialog(makeDetail());
      const dialog = await screen.findByRole('dialog', { name: 'Movie night' });

      expect(within(dialog).getByText('Ada Lovelace, Grace Hopper')).toBeInTheDocument();
      expect(within(dialog).queryByRole('link', { name: 'Ada Lovelace' })).not.toBeInTheDocument();
    });
  });

  it('leaves out place, hosts and description when the event has none', async () => {
    renderDialog(makeDetail({ location: '', hosts: [], description: '' }));
    const dialog = await screen.findByRole('dialog', { name: 'Movie night' });

    expect(within(dialog).queryByText('Place', { selector: 'dt' })).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Hosts', { selector: 'dt' })).not.toBeInTheDocument();
    expect(within(dialog).getByText('Category', { selector: 'dt' })).toBeInTheDocument();
  });

  describe('flyer', () => {
    it('reserves its aspect ratio, loads eagerly with high priority and has alt text from the title', async () => {
      renderDialog(makeDetail());
      const image = await screen.findByRole('img', { name: 'Flyer for Movie night' });

      expect(image).toHaveAttribute('loading', 'eager');
      expect(image).toHaveAttribute('fetchpriority', 'high');
      expect(image).toHaveAttribute('width', '800');
      expect(image).toHaveAttribute('height', '1000');
      expect(image).toHaveAttribute(
        'src',
        'https://storage.example.test/object/public/flyers/org-1/e1.webp',
      );
      expect(image.parentElement).toHaveStyle({ aspectRatio: '800 / 1000' });
    });

    it('appears once it has loaded, without a fade (only three things animate)', async () => {
      renderDialog(makeDetail());
      const image = await screen.findByRole('img', { name: 'Flyer for Movie night' });
      expect(image).toHaveClass('opacity-0');

      fireEvent.load(image);

      expect(image).toHaveClass('opacity-100');
      expect(image.className).not.toMatch(/transition|duration-/);
    });

    it('shows no image and no placeholder for an event without a flyer', async () => {
      renderDialog(makeDetail({ flyer_path: null, flyer_width: null, flyer_height: null }));
      const dialog = await screen.findByRole('dialog', { name: 'Movie night' });

      expect(within(dialog).queryByRole('img')).not.toBeInTheDocument();
      expect(dialog.querySelector('img')).toBeNull();
    });

    it('drops the flyer if the image cannot be loaded', async () => {
      renderDialog(makeDetail());
      fireEvent.error(await screen.findByRole('img', { name: 'Flyer for Movie night' }));

      expect(screen.queryByRole('img')).not.toBeInTheDocument();
    });
  });

  describe('description', () => {
    it('preserves line breaks', async () => {
      renderDialog(makeDetail());
      const description = await screen.findByText(/Popcorn provided\./);

      expect(description).toHaveClass('whitespace-pre-wrap');
      expect(description.textContent).toBe('Popcorn provided.\nBring a blanket.');
    });

    it('renders markup as text', async () => {
      const markup = '<b>Free pizza</b> <img src=x onerror=alert(1)> <script>alert(2)</script>';
      renderDialog(makeDetail({ description: markup }));
      const dialog = await screen.findByRole('dialog', { name: 'Movie night' });

      expect(within(dialog).getByText(markup)).toBeInTheDocument();
      expect(dialog.querySelector('b, script')).toBeNull();
      expect(within(dialog).getAllByRole('img')).toHaveLength(1);
    });
  });

  it('says so at the top when the event is cancelled', async () => {
    renderDialog(makeDetail({ status: 'cancelled' }));
    const dialog = await screen.findByRole('dialog', { name: 'Movie night' });

    const notice = within(dialog).getByText('This event was cancelled');
    expect(follows(notice, within(dialog).getByRole('heading', { name: 'Movie night' }))).toBe(
      true,
    );
    expect(follows(notice, within(dialog).getByRole('img', { name: /Flyer/ }))).toBe(true);
    expect(within(dialog).getByRole('heading', { name: 'Movie night' })).toHaveClass(
      'line-through',
    );
  });

  it('does not mention cancellation for a published event', async () => {
    renderDialog(makeDetail());
    await screen.findByRole('dialog', { name: 'Movie night' });

    expect(screen.queryByText(/cancelled/i)).not.toBeInTheDocument();
  });

  describe('not found', () => {
    it('says the event does not exist when no row is visible', async () => {
      const { onClose } = renderDialog(null);

      expect(
        await screen.findByText("This event doesn't exist or was removed"),
      ).toBeInTheDocument();
      expect(screen.getByRole('dialog', { name: 'Event not found' })).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Back to calendar' }));
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  describe('error', () => {
    it('shows what failed with a Retry that loads the event again', async () => {
      const { mock } = renderDialog(null, { error: { message: 'boom' } });

      expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load this event.");
      expect(screen.getByRole('dialog', { name: "Couldn't load event" })).toBeInTheDocument();

      expect(mock.fromCalls).toEqual(['events']);
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

      await waitFor(() => {
        expect(mock.fromCalls).toEqual(['events', 'events']);
      });
    });

    it('suggests checking the connection when the network is down', async () => {
      renderDialog(null, { error: { message: 'Failed to fetch' } });

      expect(await screen.findByRole('alert', {}, { timeout: 3000 })).toHaveTextContent(
        'Check your connection',
      );
    });
  });

  describe('closing', () => {
    it('closes on Esc', async () => {
      const { onClose } = renderDialog(makeDetail());
      await screen.findByRole('dialog', { name: 'Movie night' });

      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('closes from the close button', async () => {
      const { onClose } = renderDialog(makeDetail());
      await screen.findByRole('dialog', { name: 'Movie night' });

      fireEvent.click(screen.getByRole('button', { name: 'Close' }));

      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('closes when the backdrop is pressed', async () => {
      const { onClose } = renderDialog(makeDetail());
      await screen.findByRole('dialog', { name: 'Movie night' });
      const backdrop = document.body.querySelector('[data-state="open"].fixed.inset-0');
      expect(backdrop).not.toBeNull();

      // Radix starts listening for outside presses on the next tick.
      await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
      if (backdrop) {
        fireEvent.pointerDown(backdrop);
        fireEvent.pointerUp(backdrop);
        fireEvent.click(backdrop);
      }

      await waitFor(() => {
        expect(onClose).toHaveBeenCalledTimes(1);
      });
    });

    it('returns focus to the element that opened it', async () => {
      function Host() {
        const [open, setOpen] = useState(false);
        return (
          <>
            <button type="button" onClick={() => setOpen(true)}>
              Open event
            </button>
            {open ? (
              <EventDialog
                id="e1"
                onClose={() => {
                  setOpen(false);
                }}
              />
            ) : null}
          </>
        );
      }
      renderWithProviders(
        <MemoryRouter>
          <Host />
        </MemoryRouter>,
        {
          supabase: {
            initialSession: null,
            tables: { events: { data: makeDetail(), error: null } },
          },
        },
      );
      const opener = screen.getByRole('button', { name: 'Open event' });
      opener.focus();
      fireEvent.click(opener);
      await screen.findByRole('dialog', { name: 'Movie night' });
      expect(opener).not.toHaveFocus();

      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(opener).toHaveFocus();
      });
    });
  });
});
