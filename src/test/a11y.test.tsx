/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureAxe } from 'vitest-axe';
// `vitest-axe/matchers` declares its exports as types only; the dist entry declares the matcher as a value.
import { toHaveNoViolations } from 'vitest-axe/dist/matchers';
import { routes } from '../app/router';
import { makeEventDetail, makeEventListItem } from './eventFixtures';
import { renderWithProviders } from './renderWithProviders';
import { makeSession, makeUser } from './supabaseMock';
import type { QueryResult, SupabaseMockOptions } from './supabaseMock';

/**
 * jsdom does no layout and the tests load no CSS, so axe cannot measure contrast here. Contrast is
 * fixed by the token pairs in DESIGN.md, which `tokens.test.ts` holds `tokens.css` to.
 */
const axe = configureAxe({ rules: { 'color-contrast': { enabled: false } } });

/**
 * Runs axe over the whole document, so dialogs in portals are included, and fails with axe's
 * report. The matcher is called directly: registering it with `expect.extend` would need an
 * `any` in the type augmentation, because the package types it for an older Vitest.
 */
async function expectNoAxeViolations() {
  const outcome = toHaveNoViolations(await axe(document.body));
  expect(outcome.pass, outcome.message()).toBe(true);
}

// Monday March 9, 2026, noon in Detroit (EDT, UTC-4): the fixture events on March 10 are upcoming.
const NOW = new Date('2026-03-09T16:00:00Z');

const ok = (data: unknown, count?: number): QueryResult =>
  count === undefined ? { data, error: null } : { data, error: null, count };

const PROFILE = {
  id: 'user-1',
  display_name: 'Ada Lovelace',
  email: 'student@example.com',
  role: 'user',
  show_attended: false,
  created_at: '2026-01-01T00:00:00Z',
};
const ADMIN_PROFILE = { ...PROFILE, role: 'admin' };

const SIGNED_IN = makeSession(
  makeUser({ id: 'user-1', user_metadata: { display_name_confirmed: true } }),
);

const MOVIE = makeEventListItem();
const TRIVIA = makeEventListItem({
  id: 'e2',
  title: 'Trivia',
  starts_at: '2026-03-12T23:00:00Z',
  ends_at: '2026-03-13T00:00:00Z',
  status: 'cancelled',
  organization: { label: 'BSU event', color_key: 'purple' },
});

const ORGANIZATION = {
  id: 'org-1',
  name: 'Residence Association',
  label: 'RA event',
  color_key: 'teal',
  is_archived: false,
  created_at: '2026-01-01T00:00:00Z',
  memberships: [{ count: 2 }],
};

/** Signed in, going to Trivia but not yet to Movie night. */
const CALENDAR: SupabaseMockOptions = {
  initialSession: SIGNED_IN,
  tables: { events: ok([MOVIE, TRIVIA]), rsvps: ok([{ event_id: 'e2' }]) },
  rows: { profiles: ok(PROFILE), events: ok(makeEventDetail()), rsvps: ok(null) },
};

const ADMIN: SupabaseMockOptions = {
  initialSession: SIGNED_IN,
  rows: { profiles: ok(ADMIN_PROFILE), events: ok(makeEventDetail()) },
  tables: {
    organizations: ok([ORGANIZATION]),
    profiles: ok(
      [
        {
          id: 'user-2',
          display_name: 'Grace Hopper',
          email: 'grace@example.com',
          memberships: [{ organization_id: 'org-1' }],
        },
      ],
      1,
    ),
    events: ok(
      [
        {
          ...makeEventListItem(),
          organization: { name: 'Residence Association', label: 'RA event', color_key: 'teal' },
        },
      ],
      1,
    ),
    categories: ok([{ id: 'c1', name: 'Social' }]),
    memberships: ok([
      { user_id: 'h1', profile: { display_name: 'Ada Lovelace' } },
      { user_id: 'h2', profile: { display_name: 'Grace Hopper' } },
    ]),
  },
};

function stubViewport(wide: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: wide,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

function renderApp(path: string, supabase: SupabaseMockOptions) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return { router, ...renderWithProviders(<RouterProvider router={router} />, { supabase }) };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  window.localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

interface Screen {
  name: string;
  path: string;
  wide: boolean;
  supabase: SupabaseMockOptions;
  /** Resolves once the screen shows its loaded content. */
  loaded: () => Promise<unknown>;
}

const SCREENS: Screen[] = [
  {
    name: 'calendar month, wide (chips)',
    path: '/month/2026-03',
    wide: true,
    supabase: CALENDAR,
    loaded: () => screen.findByRole('link', { name: /Movie night/ }),
  },
  {
    name: 'calendar month, narrow (dots and the selected day)',
    path: '/month/2026-03?day=2026-03-10',
    wide: false,
    supabase: CALENDAR,
    loaded: () => screen.findByRole('link', { name: /Movie night/ }),
  },
  {
    name: 'calendar week',
    path: '/week/2026-03-10',
    wide: true,
    supabase: CALENDAR,
    loaded: () => screen.findByRole('link', { name: /Trivia/ }),
  },
  {
    name: 'calendar day',
    path: '/day/2026-03-10',
    wide: true,
    supabase: CALENDAR,
    loaded: () => screen.findByRole('link', { name: /Movie night/ }),
  },
  {
    name: 'event dialog',
    path: '/event/e1',
    wide: true,
    supabase: CALENDAR,
    loaded: async () => {
      const dialog = await screen.findByRole('dialog', { name: 'Movie night' });
      await waitFor(() =>
        expect(within(dialog).getByRole('button', { name: "I'm going" })).toBeEnabled(),
      );
    },
  },
  {
    name: 'sign in',
    path: '/sign-in',
    wide: false,
    supabase: { initialSession: null },
    loaded: () => screen.findByRole('button', { name: 'Continue with Google' }),
  },
  {
    name: 'confirm display name',
    path: '/auth/callback',
    wide: false,
    supabase: {
      initialSession: makeSession(makeUser({ id: 'user-1' })),
      rows: { profiles: ok(PROFILE) },
    },
    loaded: () => screen.findByRole('textbox', { name: 'Display name' }),
  },
  {
    name: 'profile',
    path: '/profile',
    wide: false,
    supabase: {
      initialSession: SIGNED_IN,
      rows: { profiles: ok(PROFILE) },
      tables: {
        rsvps: ok([{ event_id: 'e1', events: MOVIE }]),
        memberships: ok([{ organization: { id: 'org-1', label: 'RA event', color_key: 'teal' } }]),
        event_hosts: ok([{ event_id: 'e2', events: TRIVIA }]),
        events: ok([]),
      },
    },
    loaded: async () => {
      await screen.findByRole('link', { name: /Movie night/ });
      await screen.findByRole('link', { name: /Trivia/ });
      await screen.findByText('Ada Lovelace');
    },
  },
  {
    name: 'another person’s profile',
    path: '/people/p1',
    wide: false,
    supabase: {
      initialSession: SIGNED_IN,
      rows: { profiles: ok(PROFILE) },
      rpcs: {
        person_profile: ok([{ id: 'p1', display_name: 'Grace Hopper', show_attended: true }]),
        person_attended_events: ok([
          {
            event_id: 'e1',
            title: 'Movie night',
            starts_at: MOVIE.starts_at,
            ends_at: MOVIE.ends_at,
          },
        ]),
        person_badges: ok([
          { badge_id: 'b1', name: 'First event', threshold: 1, awarded_at: MOVIE.ends_at },
        ]),
      },
    },
    loaded: async () => {
      await screen.findByRole('link', { name: /Movie night/ });
      await screen.findByText('First event');
    },
  },
  {
    name: 'my organizations',
    path: '/orgs/org-1/events',
    wide: false,
    supabase: {
      initialSession: SIGNED_IN,
      rows: { profiles: ok(PROFILE) },
      tables: {
        memberships: ok([
          { organization: { ...ORGANIZATION } },
          {
            organization: {
              ...ORGANIZATION,
              id: 'org-2',
              name: 'Black Student Union',
            },
          },
        ]),
        events: ok([
          { ...MOVIE },
          { ...TRIVIA },
          { ...MOVIE, id: 'e3', title: 'Planning meeting', status: 'draft' },
        ]),
      },
    },
    loaded: () => screen.findByRole('link', { name: 'Edit Planning meeting' }),
  },
  {
    name: 'admin organizations',
    path: '/admin/organizations',
    wide: true,
    supabase: ADMIN,
    loaded: () => screen.findByRole('button', { name: 'Edit Residence Association' }),
  },
  {
    name: 'admin users',
    path: '/admin/users',
    wide: true,
    supabase: ADMIN,
    loaded: () => screen.findByRole('button', { name: 'Edit organizations for Grace Hopper' }),
  },
  {
    name: 'admin events',
    path: '/admin/events',
    wide: true,
    supabase: ADMIN,
    loaded: () => screen.findByRole('link', { name: 'Edit Movie night' }),
  },
  {
    name: 'admin event form',
    path: '/admin/events/e1',
    wide: true,
    supabase: ADMIN,
    loaded: () => screen.findByRole('checkbox', { name: 'Grace Hopper' }),
  },
  {
    name: 'about',
    path: '/about',
    wide: false,
    supabase: { initialSession: null },
    loaded: () => screen.findByRole('heading', { level: 1 }),
  },
  {
    name: 'privacy',
    path: '/privacy',
    wide: false,
    supabase: { initialSession: null },
    loaded: () => screen.findByRole('heading', { level: 1 }),
  },
  {
    name: 'page not found',
    path: '/nowhere',
    wide: false,
    supabase: { initialSession: null },
    loaded: () => screen.findByRole('heading', { level: 1 }),
  },
  {
    name: 'new organization event',
    path: '/orgs/org-1/events/new',
    wide: false,
    supabase: {
      initialSession: SIGNED_IN,
      rows: { profiles: ok(PROFILE) },
      tables: {
        memberships: ok([{ organization: { ...ORGANIZATION } }]),
        categories: ok([{ id: 'c1', name: 'Social' }]),
        events: ok([]),
      },
    },
    loaded: () => screen.findByRole('textbox', { name: /^Title/ }),
  },
  {
    name: 'attendees',
    path: '/orgs/org-1/events/e1/attendees',
    wide: false,
    supabase: {
      initialSession: SIGNED_IN,
      rows: { profiles: ok(PROFILE) },
      tables: {
        memberships: ok([{ organization: { ...ORGANIZATION } }]),
        events: ok(makeEventDetail()),
      },
      rpcs: {
        event_attendees: ok([
          { user_id: 'u1', display_name: 'Grace Hopper', created_at: '2026-03-01T10:00:00Z' },
        ]),
      },
    },
    loaded: () => screen.findByText('Grace Hopper'),
  },
  {
    name: 'check-in',
    path: '/orgs/org-1/events/e1/check-in',
    wide: false,
    supabase: {
      initialSession: SIGNED_IN,
      rows: { profiles: ok(PROFILE) },
      tables: {
        memberships: ok([{ organization: { ...ORGANIZATION } }]),
        events: ok(
          makeEventDetail({ starts_at: '2026-03-09T15:00:00Z', ends_at: '2026-03-09T17:00:00Z' }),
        ),
      },
      rpcs: {
        event_attendees: ok([
          {
            user_id: 'u1',
            display_name: 'Grace Hopper',
            created_at: '2026-03-01T10:00:00Z',
            verified: false,
          },
        ]),
        event_attendance_requests: ok([
          {
            user_id: 'w1',
            display_name: 'Wes Walkin',
            status: 'pending',
            created_at: '2026-03-09T15:10:00Z',
          },
        ]),
      },
    },
    loaded: () => screen.findByText('Grace Hopper'),
  },
  {
    name: 'admin reports',
    path: '/admin/reports',
    wide: true,
    supabase: {
      ...ADMIN,
      tables: {
        ...ADMIN.tables,
        event_reports: ok([
          {
            id: 'r1',
            reason: 'The time on this event is wrong.',
            created_at: '2026-03-02T15:00:00Z',
            event: { ...makeEventListItem(), organization: ORGANIZATION },
            reporter: { display_name: 'Ada Lovelace' },
          },
        ]),
      },
    },
    loaded: () => screen.findByText('The time on this event is wrong.'),
  },
  {
    name: 'admin Instagram posts',
    path: '/admin/instagram',
    wide: true,
    supabase: {
      ...ADMIN,
      tables: {
        ...ADMIN.tables,
        instagram_posts: ok([
          { id: 'p1', url: 'https://www.instagram.com/p/Code1/', sort_order: 0 },
        ]),
      },
    },
    loaded: () => screen.findByText('https://www.instagram.com/p/Code1/'),
  },
];

describe('axe, each main screen in its loaded state', () => {
  it.each(SCREENS)('$name has no violations', async ({ path, wide, supabase, loaded }) => {
    stubViewport(wide);
    renderApp(path, supabase);
    await loaded();

    await expectNoAxeViolations();
  });

  it('the organization form dialog has no violations', async () => {
    stubViewport(true);
    renderApp('/admin/organizations', ADMIN);
    fireEvent.click(await screen.findByRole('button', { name: 'New organization' }));
    await screen.findByRole('dialog', { name: 'New organization' });

    await expectNoAxeViolations();
  });
});

describe('axe, dialogs opened from a screen', () => {
  it('the report form in the event dialog has no violations', async () => {
    stubViewport(true);
    renderApp('/event/e1', CALENDAR);
    await screen.findByRole('dialog', { name: 'Movie night' });
    fireEvent.click(await screen.findByRole('button', { name: 'Report' }));
    await screen.findByRole('textbox', { name: "What's wrong with this event?" });

    await expectNoAxeViolations();
  });

  it('the delete account confirmation has no violations', async () => {
    stubViewport(false);
    renderApp('/profile', {
      initialSession: SIGNED_IN,
      rows: { profiles: ok(PROFILE) },
      tables: { rsvps: ok([]), memberships: ok([]), event_hosts: ok([]), events: ok([]) },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Delete account' }));
    await screen.findByRole('alertdialog', { name: 'Delete your account?' });

    await expectNoAxeViolations();
  });
});

describe('keyboard walkthrough', () => {
  /*
   * jsdom has no default actions for keys: Enter on a link or button does not click it, and Tab
   * does not move focus. So the walkthrough focuses what Tab would reach (the one element with
   * tabindex 0) and clicks what Enter would activate. Arrow keys and Escape are handled by the app
   * itself, so those are real key events.
   */
  it('opens the app, moves to a day, opens an event, toggles going, closes it and switches view', async () => {
    stubViewport(true);
    const { router, mock } = renderApp('/', CALENDAR);

    // Open the app: today is the grid's one tab stop.
    const grid = await screen.findByRole('grid', { name: 'March 2026' });
    await within(grid).findByRole('link', { name: /Movie night/ });
    const today = within(grid).getByRole('gridcell', { name: /^Monday, March 9/ });
    expect(today).toHaveAttribute('aria-current', 'date');
    expect(today).toHaveAttribute('tabindex', '0');
    today.focus();

    // Move to a day with the arrow keys, and select it with Enter.
    fireEvent.keyDown(today, { key: 'ArrowRight' });
    const tuesday = within(grid).getByRole('gridcell', { name: /^Tuesday, March 10/ });
    expect(tuesday).toHaveFocus();
    expect(today).toHaveAttribute('tabindex', '-1');
    fireEvent.keyDown(tuesday, { key: 'Enter' });
    expect(tuesday).toHaveAttribute('aria-selected', 'true');

    // Tab reaches the day's events; Enter opens one in a labelled modal dialog with focus inside.
    const chip = within(tuesday).getByRole('link', { name: /Movie night/ });
    expect(chip).toHaveAttribute('tabindex', '0');
    chip.focus();
    fireEvent.click(chip);
    const dialog = await screen.findByRole('dialog', { name: 'Movie night' });
    expect(router.state.location.pathname).toBe('/event/e1');
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));

    // Toggle going: the label changes, and the new count is in a polite live region.
    const going = within(dialog).getByRole('button', { name: "I'm going" });
    await waitFor(() => expect(going).toBeEnabled());
    going.focus();
    fireEvent.click(going);
    expect(await within(dialog).findByRole('button', { name: 'Going' })).toBeInTheDocument();
    const count = within(dialog).getByText('4 going');
    expect(count.closest('[aria-live="polite"]')).not.toBeNull();
    await waitFor(() =>
      expect(mock.insertCalls).toContainEqual(['rsvps', { event_id: 'e1', user_id: 'user-1' }]),
    );

    // Esc closes the dialog and returns focus to the event it was opened from.
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(router.state.location.pathname).toBe('/month/2026-03');
    await waitFor(() =>
      expect(within(grid).getByRole('link', { name: /Movie night/ })).toHaveFocus(),
    );

    // Switch view: the pressed state moves to Week and the week of the selected day shows.
    const week = screen.getByRole('button', { name: 'Week' });
    expect(week).toHaveAttribute('aria-pressed', 'false');
    week.focus();
    fireEvent.click(week);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'March 8 – 14, 2026' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toMatch(/^\/week\//);
    expect(screen.getByRole('button', { name: 'Week' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Month' })).toHaveAttribute('aria-pressed', 'false');
  });
});

describe('source scan: colors and spacing come from tokens', () => {
  const SRC = resolve(process.cwd(), 'src');

  function sourceFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return sourceFiles(path);
      return /\.(tsx?|css)$/.test(entry.name) ? [path] : [];
    });
  }

  const relativePath = (path: string) => relative(SRC, path).split(sep).join('/');

  // Test files are left out: they assert the token values themselves and feed invalid colors to validators.
  const files = sourceFiles(SRC)
    .filter((path) => !/\.test\.tsx?$/.test(path))
    .filter((path) => relativePath(path) !== 'styles/tokens.css')
    .map((path) => ({ path: relativePath(path), text: readFileSync(path, 'utf8') }));

  function findAll(pattern: RegExp): string[] {
    return files.flatMap(({ path, text }) =>
      [...text.matchAll(pattern)].map((match) => `${path}: ${match[0].trim()}`),
    );
  }

  /** Every whitespace- or quote-separated word, with Tailwind variants (`md:`, `dark:`, `!`, `-`) taken off. */
  function utilities(): Array<{ path: string; utility: string }> {
    return files.flatMap(({ path, text }) =>
      text
        .split(/[\s"'`]+/)
        .filter(Boolean)
        .map((word) => {
          let depth = 0;
          let start = 0;
          for (let index = 0; index < word.length; index += 1) {
            const character = word[index];
            if (character === '[' || character === '(') depth += 1;
            else if (character === ']' || character === ')') depth -= 1;
            else if (character === ':' && depth === 0) start = index + 1;
          }
          return { path, utility: word.slice(start).replace(/^!?-?/, '') };
        }),
    );
  }

  it('has no hex color literals outside tokens.css', () => {
    expect(findAll(/(?<![&\w])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/gi)).toEqual([]);
  });

  it('has no color functions outside tokens.css', () => {
    expect(findAll(/\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/g)).toEqual([]);
  });

  it('uses no Tailwind palette colors (the theme clears them, so they would do nothing)', () => {
    expect(
      findAll(
        /(?:^|[\s"'`:])(?:text|bg|border|outline|ring|fill|stroke|accent|decoration|divide|caret|placeholder)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/g,
      ),
    ).toEqual([]);
  });

  it('uses only the spacing scale (4, 8, 12, 16, 24, 32, 48) for spacing and sizes', () => {
    const SPACING =
      /^(?:p[xytrblse]?|m[xytrblse]?|gap(?:-[xy])?|space-[xy]|inset(?:-[xy])?|top|right|bottom|left|start|end|w|h|size|min-[wh]|max-[wh]|translate-[xy]|scroll-[mp][xytrblse]?|indent|basis)-(.+)$/;
    const SCALE = new Set(['0', '1', '2', '3', '4', '6', '8', '12']);

    function offScale(value: string): boolean {
      if (SCALE.has(value)) return false;
      if (/^\d+\/\d+$/.test(value)) return false; // a fraction of the parent
      if (value.startsWith('(')) return false; // a CSS variable, such as (--dot-size)
      if (value.startsWith('[')) return /\d(?:px|rem|em)\b/.test(value); // only raw lengths are off-scale
      if (/^\d*x[sl]$/.test(value)) return false; // a container width, such as 3xl or 2xs
      return /^\d/.test(value) || value === 'px';
    }

    const found = utilities()
      .filter(({ utility }) => {
        const value = SPACING.exec(utility)?.[1];
        return value !== undefined && offScale(value);
      })
      .map(({ path, utility }) => `${path}: ${utility}`);

    expect(found).toEqual([]);
  });

  it('uses only the radius tokens, or a nested radius built from them', () => {
    // Bare `rounded` is skipped: it is also an ordinary word in comments.
    const RADIUS = /^rounded(?:-(?:[trbl]|[tb][lr]|[se]|s[se]|e[se]))?-(.+)$/;
    const TOKENS = new Set(['control', 'container', 'dialog', 'full', 'none']);

    const found = utilities()
      .filter(({ utility }) => {
        const value = RADIUS.exec(utility)?.[1];
        if (value === undefined) return false;
        if (value.startsWith('[')) {
          return !value.includes('var(--corner-') || /\d(?:px|rem|em)\b/.test(value);
        }
        return !TOKENS.has(value);
      })
      .map(({ path, utility }) => `${path}: ${utility}`);

    expect(found).toEqual([]);
  });
});
