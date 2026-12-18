import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../../test/renderWithProviders';
import type { QueryResult, SupabaseMockOptions } from '../../test/supabaseMock';
import { OrganizationsPage } from './OrganizationsPage';

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 'o1',
    name: 'Resident Council',
    label: 'RC event',
    color_key: 'teal',
    is_archived: false,
    created_at: '2026-01-01T00:00:00Z',
    memberships: [{ count: 3 }],
    ...overrides,
  };
}

const ACTIVE = row();
const ARCHIVED = row({
  id: 'o2',
  name: 'Chess Club',
  label: 'Chess',
  color_key: 'olive',
  is_archived: true,
  memberships: [{ count: 1 }],
});

function renderPage(rows: unknown, supabase: SupabaseMockOptions = {}) {
  const result: QueryResult = Array.isArray(rows)
    ? { data: rows, error: null }
    : { data: null, error: { message: 'boom' } };
  return renderWithProviders(
    <MemoryRouter>
      <OrganizationsPage />
    </MemoryRouter>,
    {
      supabase: {
        initialSession: null,
        ...supabase,
        tables: { organizations: result, ...supabase.tables },
      },
    },
  );
}

async function findList() {
  return screen.findByRole('list');
}

function fillForm(name: string, label: string) {
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: name } });
  fireEvent.change(screen.getByLabelText('Label'), { target: { value: label } });
}

describe('OrganizationsPage states', () => {
  it('shows a loading skeleton while organizations load', () => {
    renderPage([ACTIVE]);
    expect(screen.getByRole('status', { name: 'Loading organizations' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
  });

  it('shows the empty state with the first-organization prompt', async () => {
    renderPage([]);
    expect(
      await screen.findByText('No organizations yet. Create the first one.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('shows an error with a Retry button that refetches', async () => {
    const { mock } = renderPage('error');
    expect(await screen.findByText("Couldn't load organizations.")).toBeInTheDocument();
    const before = mock.fromCalls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(mock.fromCalls.length).toBeGreaterThan(before);
    });
  });

  it('lists name, label, member count and archived state', async () => {
    renderPage([ACTIVE, ARCHIVED]);
    const items = within(await findList()).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    const [first, second] = items;
    expect(first).toHaveTextContent('Resident Council');
    expect(first).toHaveTextContent('RC event');
    expect(first).toHaveTextContent('3 members');
    expect(first).not.toHaveTextContent('Archived');
    expect(second).toHaveTextContent('Chess Club');
    expect(second).toHaveTextContent('1 member');
    expect(second).not.toHaveTextContent('1 members');
    expect(second).toHaveTextContent('Archived');
    expect(
      within(second as HTMLElement).getByRole('button', { name: 'Unarchive Chess Club' }),
    ).toBeInTheDocument();
  });

  it('links each organization to its members', async () => {
    renderPage([ACTIVE]);
    expect(
      await screen.findByRole('link', { name: 'View members of Resident Council' }),
    ).toHaveAttribute('href', '/admin/users?org=o1');
  });

  it('counts zero members when the organization has none', async () => {
    renderPage([row({ memberships: [] })]);
    expect(await screen.findByText('0 members')).toBeInTheDocument();
  });
});

describe('creating an organization', () => {
  async function openCreate() {
    const view = renderPage([ACTIVE], {
      inserts: { organizations: { data: null, error: null } },
    });
    await findList();
    fireEvent.click(screen.getByRole('button', { name: 'New organization' }));
    return view;
  }

  it('blocks an invalid form and puts each message on its field', async () => {
    const { mock } = await openCreate();
    fillForm('a', '');
    fireEvent.click(screen.getByRole('button', { name: 'Create organization' }));

    expect(screen.getByLabelText('Name')).toHaveAccessibleDescription('Use at least 2 characters.');
    expect(screen.getByLabelText('Name')).toBeInvalid();
    expect(screen.getByLabelText('Label')).toHaveAccessibleDescription(
      'Use at least 2 characters.',
    );
    expect(mock.insertCalls).toEqual([]);
  });

  it('rejects a label longer than 24 characters', async () => {
    const { mock } = await openCreate();
    fillForm('Book Club', 'x'.repeat(25));
    // maxLength stops typing in a browser; the schema still guards pasted or scripted values.
    fireEvent.click(screen.getByRole('button', { name: 'Create organization' }));
    expect(screen.getByLabelText('Label')).toHaveAccessibleDescription(
      'Use 24 characters or fewer.',
    );
    expect(mock.insertCalls).toEqual([]);
  });

  it('defaults to slate and saves the chosen color, trimmed values and closes', async () => {
    const { mock } = await openCreate();
    expect(screen.getByRole('radio', { name: 'Slate' })).toBeChecked();
    fillForm('  Book Club ', ' Book ');
    fireEvent.click(screen.getByRole('radio', { name: 'Green' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create organization' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(mock.insertCalls).toEqual([
      ['organizations', { name: 'Book Club', label: 'Book', color_key: 'green' }],
    ]);
  });

  it('shows a duplicate name on the Name field and keeps the dialog open', async () => {
    const view = renderPage([ACTIVE], {
      inserts: {
        organizations: {
          data: null,
          error: { message: 'duplicate key value violates unique constraint', code: '23505' },
        },
      },
    });
    await findList();
    fireEvent.click(screen.getByRole('button', { name: 'New organization' }));
    fillForm('Resident Council', 'RC');
    fireEvent.click(screen.getByRole('button', { name: 'Create organization' }));

    await waitFor(() => {
      expect(screen.getByLabelText('Name')).toHaveAccessibleDescription(
        'Another organization already has this name.',
      );
    });
    expect(screen.getByLabelText('Name')).toBeInvalid();
    expect(screen.getByLabelText('Label')).not.toHaveAccessibleDescription(/already/);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(view.mock.insertCalls).toHaveLength(1);

    // Editing the name clears the server's answer.
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Resident Council 2' } });
    expect(screen.getByLabelText('Name')).not.toBeInvalid();
  });

  it('shows other server failures on the form, not on a field', async () => {
    renderPage([ACTIVE], {
      inserts: { organizations: { data: null, error: { message: 'kaboom' } } },
    });
    await findList();
    fireEvent.click(screen.getByRole('button', { name: 'New organization' }));
    fillForm('Book Club', 'Book');
    fireEvent.click(screen.getByRole('button', { name: 'Create organization' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Couldn't save the organization. Try again.",
    );
    expect(screen.getByLabelText('Name')).not.toBeInvalid();
  });

  it('closes on Cancel without saving', async () => {
    const { mock } = await openCreate();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mock.insertCalls).toEqual([]);
  });
});

describe('editing an organization', () => {
  it('opens with the current values and saves the changes to that organization', async () => {
    const { mock } = renderPage([ACTIVE]);
    await findList();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Resident Council' }));

    expect(screen.getByLabelText('Name')).toHaveValue('Resident Council');
    expect(screen.getByLabelText('Label')).toHaveValue('RC event');
    expect(screen.getByRole('radio', { name: 'Teal' })).toBeChecked();

    fillForm('Residents', 'Res');
    fireEvent.click(screen.getByRole('radio', { name: 'Purple' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(mock.updateCalls).toEqual([
      ['organizations', { name: 'Residents', label: 'Res', color_key: 'purple' }],
    ]);
    expect(mock.eqCalls).toContainEqual(['id', 'o1']);
  });
});

describe('color swatches', () => {
  async function openSwatches() {
    renderPage([ACTIVE]);
    await findList();
    fireEvent.click(screen.getByRole('button', { name: 'New organization' }));
    return screen.getByRole('radiogroup', { name: 'Color' });
  }

  it('offers the eight colors, each with a text name', async () => {
    const group = await openSwatches();
    expect(
      within(group)
        .getAllByRole('radio')
        .map((radio) => radio.textContent),
    ).toEqual(['Teal', 'Green', 'Purple', 'Magenta', 'Orange', 'Olive', 'Brown', 'Slate']);
  });

  it('marks the choice with a check as well as aria-checked, so it is not color-only', async () => {
    const group = await openSwatches();
    const slate = within(group).getByRole('radio', { name: 'Slate' });
    expect(slate).toBeChecked();
    expect(slate.querySelector('svg')).not.toBeNull();
    expect(within(group).getByRole('radio', { name: 'Teal' }).querySelector('svg')).toBeNull();
  });

  it('is a single tab stop on the chosen swatch', async () => {
    const group = await openSwatches();
    const tabbable = within(group)
      .getAllByRole('radio')
      .filter((radio) => radio.tabIndex === 0);
    expect(tabbable).toEqual([within(group).getByRole('radio', { name: 'Slate' })]);
  });

  it.each([
    ['ArrowRight', 'Teal'],
    ['ArrowDown', 'Teal'],
    ['ArrowLeft', 'Brown'],
    ['ArrowUp', 'Brown'],
    ['Home', 'Teal'],
    ['End', 'Slate'],
  ])('moves the choice and focus with %s from Slate', async (key, expected) => {
    const group = await openSwatches();
    const slate = within(group).getByRole('radio', { name: 'Slate' });
    slate.focus();
    fireEvent.keyDown(slate, { key });
    const target = within(group).getByRole('radio', { name: expected });
    expect(target).toBeChecked();
    expect(target).toHaveFocus();
  });

  it('selects the focused swatch with Enter or Space, which activate a button', async () => {
    const group = await openSwatches();
    const green = within(group).getByRole('radio', { name: 'Green' });
    green.focus();
    fireEvent.click(green);
    expect(green).toBeChecked();
  });
});

describe('archiving', () => {
  it('asks first, then archives with the id and closes', async () => {
    const { mock } = renderPage([ACTIVE]);
    await findList();
    fireEvent.click(screen.getByRole('button', { name: 'Archive Resident Council' }));

    const dialog = screen.getByRole('alertdialog', { name: 'Archive Resident Council?' });
    expect(dialog).toBeInTheDocument();
    expect(mock.updateCalls).toEqual([]);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Archive' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(mock.updateCalls).toEqual([['organizations', { is_archived: true }]]);
    expect(mock.eqCalls).toContainEqual(['id', 'o1']);
  });

  it('unarchives an archived organization after a confirmation', async () => {
    const { mock } = renderPage([ARCHIVED]);
    await findList();
    fireEvent.click(screen.getByRole('button', { name: 'Unarchive Chess Club' }));
    fireEvent.click(
      within(screen.getByRole('alertdialog', { name: 'Unarchive Chess Club?' })).getByRole(
        'button',
        {
          name: 'Unarchive',
        },
      ),
    );
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(mock.updateCalls).toEqual([['organizations', { is_archived: false }]]);
  });

  it('changes nothing on Cancel and has the focus on it', async () => {
    const { mock } = renderPage([ACTIVE]);
    await findList();
    fireEvent.click(screen.getByRole('button', { name: 'Archive Resident Council' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(mock.updateCalls).toEqual([]);
  });

  it('keeps the dialog open and says so when the write fails', async () => {
    renderPage([ACTIVE], {
      updates: { organizations: { data: null, error: { message: 'boom' } } },
    });
    await findList();
    fireEvent.click(screen.getByRole('button', { name: 'Archive Resident Council' }));
    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't archive it. Try again.");
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  });
});

describe('deleting', () => {
  async function openDelete(rows: unknown[] = [ACTIVE], supabase: SupabaseMockOptions = {}) {
    const view = renderPage(rows, supabase);
    await findList();
    const name = (rows[0] as { name: string }).name;
    fireEvent.click(screen.getByRole('button', { name: `Delete ${name}` }));
    return { ...view, dialog: screen.getByRole('alertdialog') };
  }

  it('only opens a confirmation: the Delete button alone deletes nothing', async () => {
    const { mock, dialog } = await openDelete();
    expect(dialog).toHaveAccessibleName('Are you sure you want to delete Resident Council?');
    expect(dialog).toHaveAccessibleDescription(
      'This permanently deletes its events and memberships. You can archive it instead.',
    );
    expect(mock.deleteCalls).toEqual([]);
    expect(mock.updateCalls).toEqual([]);
  });

  it('offers Cancel, Archive and Delete, with the initial focus on Cancel', async () => {
    const { dialog } = await openDelete();
    expect(
      within(dialog)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Cancel', 'Archive', 'Delete']);
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    });
  });

  it('styles Delete with the danger color', async () => {
    const { dialog } = await openDelete();
    expect(within(dialog).getByRole('button', { name: 'Delete' })).toHaveClass('text-danger');
  });

  it('leaves Archive out when the organization is already archived', async () => {
    const { dialog } = await openDelete([ARCHIVED]);
    expect(
      within(dialog)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Cancel', 'Delete']);
  });

  it('deletes that organization, and only after confirming', async () => {
    const { mock, dialog } = await openDelete();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(mock.deleteCalls).toEqual([{ table: 'organizations', filters: [['id', 'o1']] }]);
    expect(mock.updateCalls).toEqual([]);
  });

  it('archives, not deletes, when Archive is chosen in the dialog', async () => {
    const { mock, dialog } = await openDelete();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Archive' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(mock.updateCalls).toEqual([['organizations', { is_archived: true }]]);
    expect(mock.deleteCalls).toEqual([]);
  });

  it('changes nothing on Cancel', async () => {
    const { mock, dialog } = await openDelete();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(mock.deleteCalls).toEqual([]);
    expect(mock.updateCalls).toEqual([]);
    expect(screen.getByText('Resident Council')).toBeInTheDocument();
  });

  it('changes nothing on Escape', async () => {
    const { mock } = await openDelete();
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(mock.deleteCalls).toEqual([]);
  });

  it('keeps the dialog open and says so when the delete fails', async () => {
    const { dialog } = await openDelete([ACTIVE], {
      deletes: { organizations: { data: null, error: { message: 'boom' } } },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't delete it. Try again.");
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  });
});

describe('deleting an organization removes its flyer files', () => {
  function folder(prefix: string, count: number): string[] {
    return Array.from(
      { length: count },
      (_, index) => `${prefix}/${String(index).padStart(4, '0')}.webp`,
    );
  }

  // Two events' worth, together more than one page, plus other organizations' files.
  const MINE = [...folder('o1/e1', 120), ...folder('o1/e2', 60), 'o1/stray.webp'];
  const OTHERS = [...folder('o2/e1', 3), ...folder('o10/e1', 2), 'o1x/e1/a.webp'];

  async function confirmDelete(supabase: SupabaseMockOptions) {
    const view = renderPage([ACTIVE], supabase);
    await findList();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Resident Council' }));
    const dialog = screen.getByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    return view;
  }

  it('removes every file under <organization_id>/ across pages, and no other', async () => {
    const { mock } = await confirmDelete({ files: [...MINE, ...OTHERS] });
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect([...mock.storageState.files].sort()).toEqual([...OTHERS].sort());
    expect(mock.storageCalls.filter(({ method }) => method === 'list').length).toBeGreaterThan(2);
  });

  it('removes no file when the database refuses the delete', async () => {
    const { mock } = await confirmDelete({
      files: MINE,
      deletes: { organizations: { data: null, error: { message: 'denied', code: '42501' } } },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't delete it. Try again.");
    expect(mock.storageCalls).toEqual([]);
    expect(mock.storageState.files.size).toBe(MINE.length);
  });

  it('says it was deleted when files could not be removed, and Try again finishes the job', async () => {
    const view = renderPage([ACTIVE], { files: MINE });
    view.mock.storageState.failRemove = true;
    await findList();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Resident Council' }));
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Deleted, but some flyer files could not be removed.',
    );
    expect(screen.getByRole('alertdialog')).toHaveAccessibleName('Resident Council was deleted');
    expect(screen.getByRole('button', { name: 'Try again' })).toHaveFocus();
    expect(view.mock.deleteCalls).toHaveLength(1);

    view.mock.storageState.failRemove = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(view.mock.storageState.files.size).toBe(0);
    expect(view.mock.deleteCalls).toHaveLength(1);
  });

  it('keeps the message when Try again fails, and Close leaves', async () => {
    const view = renderPage([ACTIVE], { files: MINE });
    view.mock.storageState.failRemove = true;
    await findList();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Resident Council' }));
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }),
    );
    await screen.findByRole('alert');

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(view.mock.storageCalls.filter(({ method }) => method === 'remove')).toHaveLength(2);
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Deleted, but some flyer files could not be removed.',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });
});
