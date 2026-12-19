import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { APP_NAME, CONTACT_EMAIL, INDEPENDENCE_NOTICE } from '../lib/config';
import { makeEventDetail } from '../test/eventFixtures';
import { renderWithProviders } from '../test/renderWithProviders';
import { makeSession, makeUser } from '../test/supabaseMock';
import type { SupabaseMockOptions } from '../test/supabaseMock';
import { routes } from './router';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return renderWithProviders(<RouterProvider router={router} />, {
    supabase: { initialSession: null },
  });
}

describe('app shell', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  describe.each([
    ['/month/2026-03', 'March 2026'],
    ['/about', `About ${APP_NAME}`],
    ['/privacy', 'Privacy'],
    ['/no-such-page', 'Page not found'],
  ])('at %s', (path, heading) => {
    it('renders the page heading', () => {
      renderAt(path);
      expect(screen.getByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
    });

    it('shows the independence notice and links to About and Privacy in the footer', () => {
      renderAt(path);
      const footer = screen.getByRole('contentinfo');
      expect(within(footer).getByText(INDEPENDENCE_NOTICE)).toBeInTheDocument();
      expect(within(footer).getByRole('link', { name: 'About' })).toHaveAttribute('href', '/about');
      expect(within(footer).getByRole('link', { name: 'Privacy' })).toHaveAttribute(
        'href',
        '/privacy',
      );
    });

    it('has a header with only the app name and an account entry point, and no images', async () => {
      renderAt(path);
      const header = screen.getByRole('banner');
      await within(header).findByRole('link', { name: 'Sign in' });
      const links = within(header).getAllByRole('link');
      expect(links.map((link) => link.textContent)).toEqual([APP_NAME, 'Sign in']);
      expect(header.querySelector('img, svg, picture')).toBeNull();
    });
  });

  it('keeps the footer notice after the first-visit notice is dismissed', () => {
    renderAt('/');
    expect(screen.getAllByText(INDEPENDENCE_NOTICE)).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(screen.getAllByText(INDEPENDENCE_NOTICE)).toHaveLength(1);
  });

  it('navigates from the footer to the About page', () => {
    renderAt('/');
    fireEvent.click(within(screen.getByRole('contentinfo')).getByRole('link', { name: 'About' }));
    expect(
      screen.getByRole('heading', { level: 1, name: `About ${APP_NAME}` }),
    ).toBeInTheDocument();
  });

  it('routes /day/:ymd to the day view', () => {
    renderAt('/day/2026-03-10');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Tuesday, March 10, 2026' }),
    ).toBeInTheDocument();
  });

  it('redirects / to the current month', () => {
    const router = createMemoryRouter(routes, { initialEntries: ['/'] });
    renderWithProviders(<RouterProvider router={router} />, { supabase: { initialSession: null } });
    expect(router.state.location.pathname).toMatch(/^\/month\/\d{4}-\d{2}$/);
  });

  it('About states the independence wording from config and a contact address', () => {
    renderAt('/about');
    const main = screen.getByRole('main');
    expect(within(main).getByText(INDEPENDENCE_NOTICE)).toBeInTheDocument();
    expect(within(main).getByRole('link', { name: CONTACT_EMAIL })).toHaveAttribute(
      'href',
      `mailto:${CONTACT_EMAIL}`,
    );
  });

  it('Privacy states the independence wording, what is stored and how to request deletion', () => {
    renderAt('/privacy');
    const main = screen.getByRole('main');
    expect(within(main).getByText(INDEPENDENCE_NOTICE)).toBeInTheDocument();
    expect(within(main).getByText(/email address/i)).toBeInTheDocument();
    expect(within(main).getByText(/display name/i)).toBeInTheDocument();
    expect(within(main).getByText(/RSVPs/)).toBeInTheDocument();
    expect(within(main).getByRole('link', { name: CONTACT_EMAIL })).toBeInTheDocument();
  });

  it('offers a way back to the calendar from the not-found page', () => {
    renderAt('/no-such-page');
    expect(screen.getByRole('link', { name: 'Back to the calendar' })).toHaveAttribute('href', '/');
  });
});

describe('calendar routes', () => {
  it('shows the month view at /month/:ym', async () => {
    const router = createMemoryRouter(routes, { initialEntries: ['/month/2026-03'] });
    renderWithProviders(<RouterProvider router={router} />, {
      supabase: { initialSession: null, tables: { events: { data: [], error: null } } },
    });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'March 2026' }),
    ).toBeInTheDocument();
    expect(await screen.findByRole('grid', { name: 'March 2026' })).toBeInTheDocument();
  });
});

describe('auth routes', () => {
  function renderWithSession(path: string) {
    const router = createMemoryRouter(routes, { initialEntries: [path] });
    return renderWithProviders(<RouterProvider router={router} />, {
      supabase: { initialSession: null },
    });
  }

  it('shows the Google sign-in page at /sign-in', async () => {
    renderWithSession('/sign-in');
    expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeInTheDocument();
  });

  it('redirects /sign-up to /sign-in', async () => {
    renderWithSession('/sign-up');
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeInTheDocument();
  });

  it('has a route for the Google callback', async () => {
    renderWithSession('/auth/callback');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('sends the header Sign in link back to the page it was clicked on', async () => {
    window.sessionStorage.clear();
    const { mock } = renderWithSession('/about');
    fireEvent.click(
      await within(screen.getByRole('banner')).findByRole('link', { name: 'Sign in' }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with Google' }));
    await waitFor(() => expect(mock.signInWithOAuth).toHaveBeenCalled());
    expect(window.sessionStorage.getItem('auth:return-to')).toBe('/about');
  });
});

describe('route guards', () => {
  const adminRow = { id: 'user-1', display_name: 'Ada', email: 'ada@example.com', role: 'admin' };
  const userRow = { ...adminRow, role: 'user' };

  function renderGuarded(path: string, supabase: SupabaseMockOptions) {
    const router = createMemoryRouter(routes, { initialEntries: [path] });
    renderWithProviders(<RouterProvider router={router} />, { supabase });
    return router;
  }

  it('sends a signed-out visitor from /profile to sign-in, remembering /profile', async () => {
    const router = renderGuarded('/profile', { initialSession: null });
    expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/sign-in');
    expect(router.state.location.state).toEqual({ from: '/profile' });
  });

  it('sends a signed-out visitor from another person’s profile to sign-in, remembering it', async () => {
    const router = renderGuarded('/people/p1', { initialSession: null });
    expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeInTheDocument();
    expect(router.state.location.state).toEqual({ from: '/people/p1' });
  });

  it('shows another person’s profile to a signed-in user', async () => {
    renderGuarded('/people/p1', {
      initialSession: makeSession(makeUser({ user_metadata: { display_name_confirmed: true } })),
      tables: { profiles: { data: userRow, error: null } },
      rpcs: {
        person_profile: {
          data: [{ id: 'p1', display_name: 'Grace Hopper', show_attended: false }],
          error: null,
        },
      },
    });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Grace Hopper' }),
    ).toBeInTheDocument();
  });

  it('shows the profile to a signed-in user', async () => {
    renderGuarded('/profile', {
      initialSession: makeSession(makeUser({ user_metadata: { display_name_confirmed: true } })),
      tables: { profiles: { data: userRow, error: null } },
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Profile' })).toBeInTheDocument();
  });

  describe('member area', () => {
    const MEMBER = {
      initialSession: makeSession(makeUser({ user_metadata: { display_name_confirmed: true } })),
      tables: {
        profiles: { data: userRow, error: null },
        memberships: {
          data: [
            {
              organization: {
                id: 'org-1',
                name: 'Resident Council',
                label: 'Resi event',
                color_key: 'teal',
                is_archived: false,
              },
            },
          ],
          error: null,
        },
        events: { data: [], error: null },
      },
    };

    it('sends a signed-out visitor from /orgs to sign-in, remembering /orgs', async () => {
      const router = renderGuarded('/orgs', { initialSession: null });
      expect(
        await screen.findByRole('button', { name: 'Continue with Google' }),
      ).toBeInTheDocument();
      expect(router.state.location.state).toEqual({ from: '/orgs' });
    });

    it('renders not-found at /orgs for a user with no membership', async () => {
      renderGuarded('/orgs', {
        ...MEMBER,
        tables: { ...MEMBER.tables, memberships: { data: [], error: null } },
      });
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Page not found' }),
      ).toBeInTheDocument();
    });

    it("opens a member's first organization from /orgs", async () => {
      const router = renderGuarded('/orgs', MEMBER);
      expect(
        await screen.findByRole('heading', { level: 1, name: 'My organizations' }),
      ).toBeInTheDocument();
      expect(await screen.findByText('No events yet. Create one.')).toBeInTheDocument();
      expect(router.state.location.pathname).toBe('/orgs/org-1/events');
    });

    it('renders not-found for an organization the member is not in', async () => {
      renderGuarded('/orgs/org-2/events', MEMBER);
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Page not found' }),
      ).toBeInTheDocument();
    });

    it('opens the new event form for a member, and not-found for another organization', async () => {
      renderGuarded('/orgs/org-1/events/new', {
        ...MEMBER,
        tables: { ...MEMBER.tables, categories: { data: [], error: null } },
      });
      expect(
        await screen.findByRole('heading', { level: 2, name: 'New event' }),
      ).toBeInTheDocument();
    });

    it('renders not-found for a new event in an organization the member is not in', async () => {
      renderGuarded('/orgs/org-2/events/new', MEMBER);
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Page not found' }),
      ).toBeInTheDocument();
    });

    it('opens the attendee list for a member, and not-found for another organization', async () => {
      const withEvent = {
        ...MEMBER,
        tables: { ...MEMBER.tables, events: { data: makeEventDetail(), error: null } },
        rpcs: {
          event_attendees: {
            data: [
              { user_id: 'u1', display_name: 'Grace Hopper', created_at: '2026-03-01T10:00:00Z' },
            ],
            error: null,
          },
        },
      };
      renderGuarded('/orgs/org-1/events/e1/attendees', withEvent);
      expect(
        await screen.findByRole('heading', { level: 2, name: "Who's going" }),
      ).toBeInTheDocument();
      expect(await screen.findByText('Grace Hopper')).toBeInTheDocument();
    });

    it('opens the attendee list for an admin who is in no organization', async () => {
      renderGuarded('/orgs/org-1/events/e1/attendees', {
        ...MEMBER,
        tables: {
          ...MEMBER.tables,
          profiles: { data: adminRow, error: null },
          memberships: { data: [], error: null },
          organizations: {
            data: [
              {
                id: 'org-1',
                name: 'Resident Council',
                label: 'Resi event',
                color_key: 'teal',
                is_archived: false,
              },
            ],
            error: null,
          },
          events: { data: makeEventDetail(), error: null },
        },
        rpcs: {
          event_attendees: {
            data: [
              { user_id: 'u1', display_name: 'Grace Hopper', created_at: '2026-03-01T10:00:00Z' },
            ],
            error: null,
          },
        },
      });
      expect(await screen.findByText('Grace Hopper')).toBeInTheDocument();
    });

    it('renders not-found for the attendee list of an organization the member is not in', async () => {
      renderGuarded('/orgs/org-2/events/e1/attendees', MEMBER);
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Page not found' }),
      ).toBeInTheDocument();
    });

    it('renders not-found for an unknown path under /orgs', async () => {
      renderGuarded('/orgs/org-1/nothing', MEMBER);
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Page not found' }),
      ).toBeInTheDocument();
    });
  });

  it('renders not-found under /admin for a signed-out visitor', async () => {
    renderGuarded('/admin/events', { initialSession: null });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Page not found' }),
    ).toBeInTheDocument();
  });

  it('renders not-found under /admin for a signed-in user who is not an admin', async () => {
    renderGuarded('/admin', {
      initialSession: makeSession(makeUser({ user_metadata: { display_name_confirmed: true } })),
      tables: { profiles: { data: userRow, error: null } },
    });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Page not found' }),
    ).toBeInTheDocument();
  });

  it('shows the admin area to an admin', async () => {
    renderGuarded('/admin/organizations', {
      initialSession: makeSession(makeUser({ user_metadata: { display_name_confirmed: true } })),
      tables: {
        profiles: { data: adminRow, error: null },
        organizations: { data: [], error: null },
      },
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Admin' })).toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Organizations' }),
    ).toBeInTheDocument();
  });

  it('shows the user list to an admin at /admin/users', async () => {
    renderGuarded('/admin/users', {
      initialSession: makeSession(makeUser({ user_metadata: { display_name_confirmed: true } })),
      // The signed-in profile is read as one row; the user list is read as many.
      rows: { profiles: { data: adminRow, error: null } },
      tables: {
        profiles: { data: [], error: null },
        organizations: { data: [], error: null },
      },
    });
    expect(await screen.findByRole('heading', { level: 2, name: 'Users' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Users' })).toHaveAttribute('aria-current', 'page');
  });

  const adminSupabase = (events: unknown = []): SupabaseMockOptions => ({
    initialSession: makeSession(makeUser({ user_metadata: { display_name_confirmed: true } })),
    // The signed-in profile is read as one row; the lists are read as many.
    rows: { profiles: { data: adminRow, error: null } },
    tables: {
      profiles: { data: adminRow, error: null },
      organizations: { data: [], error: null },
      categories: { data: [], error: null },
      events: { data: events, error: null, count: 0 },
    },
  });

  it('shows the event list to an admin at /admin/events', async () => {
    renderGuarded('/admin/events', adminSupabase());
    expect(await screen.findByRole('heading', { level: 2, name: 'Events' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Events' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'New event' })).toHaveAttribute(
      'href',
      '/admin/events/new',
    );
  });

  it('shows the event form to an admin at /admin/events/new, not the event with that id', async () => {
    renderGuarded('/admin/events/new', adminSupabase());
    expect(await screen.findByRole('heading', { level: 2, name: 'New event' })).toBeInTheDocument();
    expect(await screen.findByLabelText('Title')).toBeInTheDocument();
  });

  it('shows an event to edit to an admin at /admin/events/:id', async () => {
    renderGuarded('/admin/events/e1', {
      ...adminSupabase(),
      rows: {
        profiles: { data: adminRow, error: null },
        events: { data: makeEventDetail(), error: null },
      },
    });
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Edit event' }),
    ).toBeInTheDocument();
    expect(await screen.findByLabelText('Title')).toHaveValue('Movie night');
  });

  it('shows the open reports to an admin at /admin/reports', async () => {
    renderGuarded('/admin/reports', {
      ...adminSupabase(),
      tables: {
        ...adminSupabase().tables,
        event_reports: { data: [], error: null, count: 0 },
      },
    });
    expect(await screen.findByRole('heading', { level: 2, name: 'Reports' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Reports' })).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByText('No open reports.')).toBeInTheDocument();
  });

  it('shows the Instagram posts to an admin at /admin/instagram', async () => {
    renderGuarded('/admin/instagram', {
      ...adminSupabase(),
      tables: {
        ...adminSupabase().tables,
        instagram_posts: { data: [], error: null },
      },
    });
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Instagram posts' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Instagram' })).toHaveAttribute('aria-current', 'page');
  });

  it('renders not-found at /admin/reports for a user who is not an admin', async () => {
    renderGuarded('/admin/reports', {
      initialSession: makeSession(makeUser({ user_metadata: { display_name_confirmed: true } })),
      tables: { profiles: { data: userRow, error: null } },
    });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Page not found' }),
    ).toBeInTheDocument();
  });

  it('renders not-found at /admin/events/new for a user who is not an admin', async () => {
    renderGuarded('/admin/events/new', {
      initialSession: makeSession(makeUser({ user_metadata: { display_name_confirmed: true } })),
      tables: { profiles: { data: userRow, error: null } },
    });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Page not found' }),
    ).toBeInTheDocument();
  });

  it('sends an admin from /admin to the organizations page', async () => {
    const router = renderGuarded('/admin', {
      initialSession: makeSession(makeUser({ user_metadata: { display_name_confirmed: true } })),
      tables: {
        profiles: { data: adminRow, error: null },
        organizations: { data: [], error: null },
      },
    });
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Organizations' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/admin/organizations');
  });

  it('renders not-found for an unknown page under /admin, even for an admin', async () => {
    renderGuarded('/admin/nothing-here', {
      initialSession: makeSession(makeUser({ user_metadata: { display_name_confirmed: true } })),
      tables: { profiles: { data: adminRow, error: null } },
    });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Page not found' }),
    ).toBeInTheDocument();
  });

  it('does not render the organization manager for a signed-in user who is not an admin', async () => {
    renderGuarded('/admin/organizations', {
      initialSession: makeSession(makeUser({ user_metadata: { display_name_confirmed: true } })),
      tables: {
        profiles: { data: userRow, error: null },
        organizations: { data: [], error: null },
      },
    });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Page not found' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New organization' })).not.toBeInTheDocument();
  });
});
