import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../../test/renderWithProviders';
import type { QueryResult, SupabaseMockOptions, WriteResult } from '../../test/supabaseMock';
import { searchPattern } from './queries';
import { UsersPage } from './UsersPage';

const COUNCIL = '00000000-0000-4000-8000-000000000001';
const CHESS = '00000000-0000-4000-8000-000000000002';
const CHOIR = '00000000-0000-4000-8000-000000000003';

function organization(id: string, name: string, archived = false) {
  return {
    id,
    name,
    label: name.slice(0, 4),
    color_key: 'teal',
    is_archived: archived,
    created_at: '2026-01-01T00:00:00Z',
    memberships: [{ count: 1 }],
  };
}

const ORGANIZATIONS = [
  organization(COUNCIL, 'Resident Council'),
  organization(CHESS, 'Chess Club'),
  organization(CHOIR, 'Old Choir', true),
];

function user(id: string, name: string, orgs: string[] = []) {
  return {
    id,
    display_name: name,
    email: `${name.split(' ')[0]?.toLowerCase() ?? id}@example.com`,
    memberships: orgs.map((organization_id) => ({ organization_id })),
  };
}

const ADA = user('u1', 'Ada Lovelace', [COUNCIL, CHESS]);
const GRACE = user('u2', 'Grace Hopper');
const ALAN = user('u3', 'Alan Turing', [CHOIR]);

function ok(data: unknown, count?: number): QueryResult {
  return { data, error: null, count: count ?? (Array.isArray(data) ? data.length : null) };
}

/** `users` can be a function, so a test can answer differently once a search has been sent. */
function renderPage(
  users: QueryResult | (() => QueryResult),
  { path = '/admin/users', supabase = {} }: { path?: string; supabase?: SupabaseMockOptions } = {},
) {
  const router = createMemoryRouter([{ path: '/admin/users', element: <UsersPage /> }], {
    initialEntries: [path],
  });
  const view = renderWithProviders(<RouterProvider router={router} />, {
    supabase: {
      initialSession: null,
      ...supabase,
      tables: {
        get profiles() {
          return typeof users === 'function' ? users() : users;
        },
        organizations: ok(ORGANIZATIONS),
        ...supabase.tables,
      },
    },
  });
  return { ...view, router };
}

async function findList() {
  return screen.findByRole('list');
}

function rowOf(name: string): HTMLElement {
  // Hidden too: an open dialog marks the page behind it as hidden from assistive technology.
  const item = within(screen.getByRole('list', { hidden: true }))
    .getAllByRole('listitem', { hidden: true })
    .find((candidate) => candidate.textContent.includes(name));
  if (!item) throw new Error(`No row for ${name}`);
  return item;
}

/** A write that stays open until the test lets it finish. */
function heldWrite() {
  const control: { finish: (result: QueryResult) => void } = { finish: () => undefined };
  const write: WriteResult = () =>
    new Promise<QueryResult>((resolve) => {
      control.finish = resolve;
    });
  return { write, control };
}

describe('UsersPage states', () => {
  it('shows a loading skeleton while users load', () => {
    renderPage(ok([ADA]));
    expect(screen.getByRole('status', { name: 'Loading users' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
  });

  it('shows the empty state when nobody has an account', async () => {
    renderPage(ok([]));
    expect(await screen.findByText('No users yet.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('shows an error with a Retry button that refetches', async () => {
    const { mock } = renderPage({ data: null, error: { message: 'boom' } });
    expect(await screen.findByText("Couldn't load users.")).toBeInTheDocument();
    const before = mock.fromCalls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(mock.fromCalls.length).toBeGreaterThan(before);
    });
  });

  it('lists name, email and every organization of each user', async () => {
    renderPage(ok([ADA, GRACE, ALAN]));
    await findList();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(rowOf('Ada Lovelace')).toHaveTextContent('ada@example.com');
    expect(rowOf('Ada Lovelace')).toHaveTextContent('Resident Council, Chess Club');
    expect(rowOf('Grace Hopper')).toHaveTextContent('No organizations');
    expect(rowOf('Alan Turing')).toHaveTextContent('Old Choir');
  });

  it('asks for the member link and lists in name order, 50 to a page', async () => {
    const { mock } = renderPage(ok([ADA]));
    await findList();
    expect(mock.queryCalls).toContainEqual({
      table: 'profiles',
      method: 'select',
      args: [
        'id, display_name, email, memberships!memberships_user_id_fkey(organization_id)',
        { count: 'exact' },
      ],
    });
    expect(mock.queryCalls).toContainEqual({
      table: 'profiles',
      method: 'order',
      args: ['display_name', { ascending: true }],
    });
    expect(mock.queryCalls).toContainEqual({ table: 'profiles', method: 'range', args: [0, 49] });
  });
});

describe('searching', () => {
  it('searches names and emails after a pause, keeps the term in the URL and filters the list', async () => {
    const searched = { value: false };
    const { mock, router } = renderPage(() => (searched.value ? ok([GRACE]) : ok([ADA, GRACE])));
    await findList();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search users' }), {
      target: { value: 'gra' },
    });
    // Nothing is sent while typing; the search waits for a pause.
    expect(mock.queryCalls.some(({ method }) => method === 'or')).toBe(false);
    searched.value = true;

    await waitFor(() => {
      expect(screen.getAllByRole('listitem')).toHaveLength(1);
    });
    expect(mock.queryCalls).toContainEqual({
      table: 'profiles',
      method: 'or',
      args: ['display_name.ilike."%gra%",email.ilike."%gra%"'],
    });
    expect(rowOf('Grace Hopper')).toBeInTheDocument();
    expect(router.state.location.search).toBe('?q=gra');
  });

  it('starts from the term in the URL', async () => {
    const { mock } = renderPage(ok([ADA]), { path: '/admin/users?q=ada' });
    await findList();
    expect(screen.getByRole('searchbox', { name: 'Search users' })).toHaveValue('ada');
    expect(mock.queryCalls).toContainEqual({
      table: 'profiles',
      method: 'or',
      args: ['display_name.ilike."%ada%",email.ilike."%ada%"'],
    });
  });

  it('says so when nothing matches', async () => {
    renderPage(ok([]), { path: '/admin/users?q=zzz' });
    expect(await screen.findByText('No users match "zzz".')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it.each([
    ['plain', '"%plain%"'],
    ['  padded  ', '"%padded%"'],
    ['a,b (c)', '"%a,b (c)%"'],
    ['100%', '"%100%"'],
    ['say "hi"\\', '"%say hi%"'],
    ['jo_hn@example.com', '"%jo_hn@example.com%"'],
  ])('turns %j into the filter pattern %s', (term, pattern) => {
    expect(searchPattern(term)).toBe(pattern);
  });
});

describe('paging', () => {
  it('shows no page controls when everything fits on one page', async () => {
    renderPage(ok([ADA], 50));
    await findList();
    expect(screen.queryByRole('navigation', { name: 'Pages' })).not.toBeInTheDocument();
  });

  it('moves between pages of 50 and keeps the page in the URL', async () => {
    const { mock, router } = renderPage(ok([ADA], 120));
    await findList();
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => {
      expect(screen.getByText('Page 2 of 3')).toBeInTheDocument();
    });
    expect(router.state.location.search).toBe('?page=2');
    expect(mock.queryCalls).toContainEqual({ table: 'profiles', method: 'range', args: [50, 99] });

    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    await waitFor(() => {
      expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();
    });
    expect(router.state.location.search).toBe('');
  });

  it('opens the last page with the right window and disables Next there', async () => {
    const { mock } = renderPage(ok([ADA], 120), { path: '/admin/users?page=3' });
    await findList();
    expect(mock.queryCalls).toContainEqual({
      table: 'profiles',
      method: 'range',
      args: [100, 149],
    });
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  });
});

describe('members of one organization', () => {
  it('lists only that organization and says so in the heading', async () => {
    const { mock } = renderPage(ok([ADA]), { path: `/admin/users?org=${CHESS}` });
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Members of Chess Club' }),
    ).toBeInTheDocument();
    await findList();
    expect(mock.eqCalls).toContainEqual(['member_of.organization_id', CHESS]);
    // Everyone's other organizations are still shown.
    expect(rowOf('Ada Lovelace')).toHaveTextContent('Resident Council, Chess Club');
    expect(screen.getByRole('link', { name: 'Show all users' })).toHaveAttribute(
      'href',
      '/admin/users',
    );
  });

  it('says so when the organization has no members', async () => {
    renderPage(ok([]), { path: `/admin/users?org=${CHESS}` });
    expect(await screen.findByText('This organization has no members yet.')).toBeInTheDocument();
  });

  it('ignores an organization in the URL that is not an id', async () => {
    const { mock } = renderPage(ok([ADA]), { path: '/admin/users?org=banana' });
    await findList();
    expect(mock.eqCalls).toEqual([]);
    expect(screen.getByRole('heading', { level: 2, name: 'Users' })).toBeInTheDocument();
  });
});

describe('editing memberships', () => {
  async function openEditor(name: string, supabase: SupabaseMockOptions = {}) {
    const view = renderPage(ok([ADA, GRACE, ALAN]), { supabase });
    await findList();
    fireEvent.click(screen.getByRole('button', { name: `Edit organizations for ${name}` }));
    const dialog = await screen.findByRole('dialog', { name: `Organizations for ${name}` });
    return { ...view, dialog };
  }

  it('offers every non-archived organization, ticked where the person belongs', async () => {
    const { dialog } = await openEditor('Ada Lovelace');
    expect(within(dialog).getByRole('checkbox', { name: 'Resident Council' })).toBeChecked();
    expect(within(dialog).getByRole('checkbox', { name: 'Chess Club' })).toBeChecked();
    // Nobody can be added to an archived organization.
    expect(within(dialog).queryByRole('checkbox', { name: /Old Choir/ })).not.toBeInTheDocument();
  });

  it('shows an archived membership but cannot change it', async () => {
    const { dialog } = await openEditor('Alan Turing');
    const archived = within(dialog).getByRole('checkbox', { name: 'Old Choir (archived)' });
    expect(archived).toBeChecked();
    expect(archived).toBeDisabled();
  });

  it('adds a membership at once, before the database answers', async () => {
    const { write } = heldWrite();
    const { mock, dialog } = await openEditor('Grace Hopper', {
      inserts: { memberships: write },
    });
    const box = within(dialog).getByRole('checkbox', { name: 'Chess Club' });
    expect(box).not.toBeChecked();

    fireEvent.click(box);

    await waitFor(() => {
      expect(box).toBeChecked();
    });
    expect(mock.insertCalls).toEqual([['memberships', { organization_id: CHESS, user_id: 'u2' }]]);
    // The list behind the dialog already shows it too.
    expect(rowOf('Grace Hopper')).toHaveTextContent('Chess Club');
  });

  it('puts the box back and says so when adding fails', async () => {
    const { dialog } = await openEditor('Grace Hopper', {
      inserts: { memberships: { data: null, error: { message: 'kaboom' } } },
    });
    const box = within(dialog).getByRole('checkbox', { name: 'Chess Club' });

    fireEvent.click(box);

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      "Couldn't add Grace Hopper to Chess Club. Nothing was changed.",
    );
    expect(box).not.toBeChecked();
    expect(rowOf('Grace Hopper')).toHaveTextContent('No organizations');
  });

  it('treats a membership that already exists as added', async () => {
    const view = await openEditor('Grace Hopper', {
      inserts: {
        memberships: { data: null, error: { message: 'duplicate key', code: '23505' } },
      },
    });
    const { dialog, mock } = view;
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Chess Club' }));
    await waitFor(() => {
      expect(mock.insertCalls).toHaveLength(1);
    });
    // The list is refetched once the write has settled; only then is "no message" meaningful.
    await waitFor(() => {
      expect(mock.fromCalls.filter((table) => table === 'profiles').length).toBeGreaterThan(1);
    });
    // No rollback and no message: the person is in the organization, as asked.
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('can add a person to several organizations', async () => {
    const { write } = heldWrite();
    const { mock, dialog } = await openEditor('Grace Hopper', {
      inserts: { memberships: write },
    });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Chess Club' }));
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Resident Council' }));

    await waitFor(() => {
      expect(mock.insertCalls).toHaveLength(2);
    });
    expect(rowOf('Grace Hopper')).toHaveTextContent('Resident Council, Chess Club');
  });

  describe('removing', () => {
    async function askToRemove() {
      const view = await openEditor('Ada Lovelace', {
        deletes: { memberships: { data: null, error: null } },
      });
      fireEvent.click(within(view.dialog).getByRole('checkbox', { name: 'Chess Club' }));
      const confirm = await screen.findByRole('alertdialog', {
        name: 'Remove Ada Lovelace from Chess Club?',
      });
      return { ...view, confirm };
    }

    it('warns about upcoming events and removes nothing yet', async () => {
      const { mock, confirm } = await askToRemove();
      expect(confirm).toHaveAccessibleDescription(
        /removed as host from Chess Club's upcoming events/,
      );
      expect(mock.deleteCalls).toEqual([]);
      expect(within(confirm).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    });

    it('does nothing on Cancel', async () => {
      const { mock, dialog, confirm } = await askToRemove();
      fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
      await waitFor(() => {
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      });
      expect(mock.deleteCalls).toEqual([]);
      expect(within(dialog).getByRole('checkbox', { name: 'Chess Club' })).toBeChecked();
    });

    it('removes the membership of that person from that organization on Remove', async () => {
      const { write } = heldWrite();
      const { mock, dialog, confirm } = await (async () => {
        const view = await openEditor('Ada Lovelace', { deletes: { memberships: write } });
        fireEvent.click(within(view.dialog).getByRole('checkbox', { name: 'Chess Club' }));
        const found = await screen.findByRole('alertdialog');
        return { ...view, confirm: found };
      })();
      fireEvent.click(within(confirm).getByRole('button', { name: 'Remove' }));

      await waitFor(() => {
        expect(within(dialog).getByRole('checkbox', { name: 'Chess Club' })).not.toBeChecked();
      });
      expect(mock.deleteCalls).toEqual([
        {
          table: 'memberships',
          filters: [
            ['organization_id', CHESS],
            ['user_id', 'u1'],
          ],
        },
      ]);
      expect(rowOf('Ada Lovelace')).not.toHaveTextContent('Chess Club');
      expect(rowOf('Ada Lovelace')).toHaveTextContent('Resident Council');
    });

    it('puts the box back and says so when removing fails', async () => {
      const view = await openEditor('Ada Lovelace', {
        deletes: { memberships: { data: null, error: { message: 'kaboom' } } },
      });
      fireEvent.click(within(view.dialog).getByRole('checkbox', { name: 'Chess Club' }));
      fireEvent.click(
        within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Remove' }),
      );

      expect(await within(view.dialog).findByRole('alert')).toHaveTextContent(
        "Couldn't remove Ada Lovelace from Chess Club. Nothing was changed.",
      );
      expect(within(view.dialog).getByRole('checkbox', { name: 'Chess Club' })).toBeChecked();
      expect(rowOf('Ada Lovelace')).toHaveTextContent('Resident Council, Chess Club');
    });
  });
});
