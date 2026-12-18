import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeEventDetail } from '../../../test/eventFixtures';
import { renderWithProviders } from '../../../test/renderWithProviders';
import type { QueryResult, SupabaseMockOptions, WriteResult } from '../../../test/supabaseMock';
import type { EventDetail } from '../types';
import { EventForm } from './EventForm';

const ORG_A = 'org-1';
const ORG_B = 'org-2';
const ORGANIZATIONS = [
  { id: ORG_A, name: 'Residence Association' },
  { id: ORG_B, name: 'Chess Club' },
];

const MEMBERS: Record<string, unknown[]> = {
  [ORG_A]: [
    { user_id: 'ada', profile: { display_name: 'Ada Lovelace' } },
    { user_id: 'grace', profile: { display_name: 'Grace Hopper' } },
  ],
  [ORG_B]: [{ user_id: 'alan', profile: { display_name: 'Alan Turing' } }],
};

const CATEGORIES = [
  { id: 'c1', name: 'Social' },
  { id: 'c2', name: 'Wellness' },
];

function ok(data: unknown): QueryResult {
  return { data, error: null };
}

function failure(): QueryResult {
  return { data: null, error: { message: 'boom' } };
}

interface RenderOptions {
  event?: EventDetail;
  canDelete?: boolean;
  notice?: string;
  supabase?: SupabaseMockOptions;
  /** Whose members the host picker will find next. Change it before choosing another organization. */
  members?: { current: string };
}

function renderForm({ event, canDelete, notice, supabase = {}, members }: RenderOptions = {}) {
  const onDone = vi.fn();
  const onPartialCreate = vi.fn();
  const view = renderWithProviders(
    <EventForm
      organizations={ORGANIZATIONS}
      event={event}
      canDelete={canDelete}
      notice={notice}
      onDone={onDone}
      onPartialCreate={onPartialCreate}
    />,
    {
      supabase: {
        initialSession: null,
        ...supabase,
        tables: {
          categories: ok(CATEGORIES),
          get memberships() {
            return ok(MEMBERS[members?.current ?? ORG_A]);
          },
          ...supabase.tables,
        },
      },
    },
  );
  return { ...view, onDone, onPartialCreate };
}

function existing(overrides: Record<string, unknown> = {}): EventDetail {
  // The fixture is shaped like what the query returns; the overrides stay plain data.
  return makeEventDetail(overrides) as unknown as EventDetail;
}

async function findForm() {
  return screen.findByLabelText('Title');
}

function type(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

/** Fills every required field of a new event, choosing the organization first. */
async function fillNewEvent() {
  await findForm();
  type('Organization', ORG_A);
  type('Title', 'Movie night');
  type('Category', 'c1');
  type('Date', '2026-03-10');
  type('Start time', '10:00');
  type('End time', '11:30');
  type('Place', 'Student Center');
}

async function tickHost(name: string) {
  fireEvent.click(await screen.findByRole('checkbox', { name }));
}

function heldWrite() {
  const control: { finish: (result: QueryResult) => void } = { finish: () => undefined };
  const write: WriteResult = () =>
    new Promise<QueryResult>((resolve) => {
      control.finish = resolve;
    });
  return { write, control };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('EventForm states', () => {
  it('shows a loading skeleton while the categories load', () => {
    renderForm();
    expect(screen.getByRole('status', { name: 'Loading form' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
  });

  it('shows an error with a Retry button that asks again', async () => {
    const { mock } = renderForm({ supabase: { tables: { categories: failure() } } });
    expect(await screen.findByText("Couldn't load the categories.")).toBeInTheDocument();
    const before = mock.fromCalls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(mock.fromCalls.length).toBeGreaterThan(before);
    });
  });

  it('offers the organizations it was given and the categories', async () => {
    renderForm();
    await findForm();
    const names = (label: string) =>
      within(screen.getByLabelText(label))
        .getAllByRole('option')
        .map((option) => option.textContent);
    expect(names('Organization')).toEqual([
      'Choose an organization',
      'Residence Association',
      'Chess Club',
    ]);
    expect(names('Category')).toEqual(['Choose a category', 'Social', 'Wellness']);
  });

  it('shows a message carried over from an earlier attempt', async () => {
    renderForm({ notice: "Saved the event as a draft, but couldn't publish it. Try again." });
    await findForm();
    expect(screen.getByRole('alert')).toHaveTextContent(
      "Saved the event as a draft, but couldn't publish it. Try again.",
    );
  });
});

describe('EventForm times', () => {
  it('starts a new event at the next full hour on campus, lasting one hour', async () => {
    // 10:20 AM in Detroit (EDT).
    vi.setSystemTime(new Date('2026-03-10T14:20:00Z'));
    renderForm();
    await findForm();
    expect(screen.getByLabelText('Date')).toHaveValue('2026-03-10');
    expect(screen.getByLabelText('Start time')).toHaveValue('11:00');
    expect(screen.getByLabelText('End time')).toHaveValue('12:00');
  });

  it('names the campus time zone', async () => {
    renderForm();
    await findForm();
    expect(screen.getByText(/^Times are in Eastern (Daylight|Standard) Time/)).toBeInTheDocument();
  });

  it('moves the end with the start until the end is typed', async () => {
    renderForm();
    await findForm();
    type('Start time', '14:30');
    expect(screen.getByLabelText('End time')).toHaveValue('15:30');
    type('End time', '17:00');
    type('Start time', '15:00');
    expect(screen.getByLabelText('End time')).toHaveValue('17:00');
  });

  it("shows an existing event in campus time, not the viewer's", async () => {
    renderForm({ event: existing() });
    await findForm();
    // 14:00 to 15:30 UTC on March 10, 2026 is 10:00 to 11:30 in Detroit.
    expect(screen.getByLabelText('Date')).toHaveValue('2026-03-10');
    expect(screen.getByLabelText('Start time')).toHaveValue('10:00');
    expect(screen.getByLabelText('End time')).toHaveValue('11:30');
  });

  it('keeps the end of an existing event when its start moves', async () => {
    renderForm({ event: existing() });
    await findForm();
    type('Start time', '09:00');
    expect(screen.getByLabelText('End time')).toHaveValue('11:30');
  });

  it('rejects an end that is not after the start', async () => {
    renderForm();
    await fillNewEvent();
    type('End time', '09:00');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('End time must be after the start time.')).toBeInTheDocument();
    expect(screen.getByLabelText('End time')).toBeInvalid();
  });
});

describe('EventForm validation', () => {
  it('names every missing field and writes nothing', async () => {
    const { mock } = renderForm();
    await findForm();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Choose an organization.')).toBeInTheDocument();
    expect(screen.getByText('Use at least 3 characters.')).toBeInTheDocument();
    expect(screen.getByText('Choose a category.')).toBeInTheDocument();
    expect(screen.getByText('Enter a place.')).toBeInTheDocument();
    expect(mock.insertCalls).toEqual([]);
  });

  it('puts the cursor on the first field that needs fixing', async () => {
    renderForm();
    await findForm();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => {
      expect(screen.getByLabelText('Organization')).toHaveFocus();
    });
  });

  it('clears a message once the field is edited', async () => {
    renderForm();
    await findForm();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Enter a place.')).toBeInTheDocument();
    type('Place', 'Hall');
    expect(screen.queryByText('Enter a place.')).not.toBeInTheDocument();
  });

  it('blocks publishing without a host, and writes nothing', async () => {
    const { mock } = renderForm();
    await fillNewEvent();
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    expect(await screen.findByText('Choose at least one host to publish.')).toBeInTheDocument();
    expect(mock.insertCalls).toEqual([]);
  });

  it('allows a draft without a host', async () => {
    const { mock, onDone } = renderForm({
      supabase: { inserts: { events: ok({ id: 'new1' }) } },
    });
    await fillNewEvent();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => {
      expect(onDone).toHaveBeenCalledTimes(1);
    });
    expect(mock.insertCalls).toEqual([
      [
        'events',
        {
          organization_id: ORG_A,
          title: 'Movie night',
          description: '',
          category_id: 'c1',
          location: 'Student Center',
          starts_at: '2026-03-10T14:00:00.000Z',
          ends_at: '2026-03-10T15:30:00.000Z',
          status: 'draft',
        },
      ],
    ]);
    expect(mock.updateCalls).toEqual([]);
  });

  it('does not submit when Enter is pressed in a field', async () => {
    const { mock } = renderForm();
    await fillNewEvent();
    fireEvent.submit(screen.getByLabelText('Title'));
    expect(mock.insertCalls).toEqual([]);
  });
});

describe('EventForm hosts', () => {
  it('lists only the members of the chosen organization', async () => {
    renderForm();
    await findForm();
    expect(screen.getByText('Choose an organization to pick hosts.')).toBeInTheDocument();
    type('Organization', ORG_A);
    expect(await screen.findByRole('checkbox', { name: 'Ada Lovelace' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Grace Hopper' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Alan Turing' })).not.toBeInTheDocument();
  });

  it('clears the chosen hosts when the organization changes, and lists the new members', async () => {
    const members = { current: ORG_A };
    const { mock } = renderForm({ members });
    await findForm();
    type('Organization', ORG_A);
    await tickHost('Ada Lovelace');
    expect(screen.getByRole('checkbox', { name: 'Ada Lovelace' })).toBeChecked();

    members.current = ORG_B;
    type('Organization', ORG_B);
    expect(await screen.findByRole('checkbox', { name: 'Alan Turing' })).not.toBeChecked();
    expect(screen.queryByRole('checkbox', { name: 'Ada Lovelace' })).not.toBeInTheDocument();
    expect(mock.eqCalls).toContainEqual(['organization_id', ORG_B]);

    // Back again: the earlier choice was not remembered.
    members.current = ORG_A;
    type('Organization', ORG_A);
    expect(await screen.findByRole('checkbox', { name: 'Ada Lovelace' })).not.toBeChecked();
  });

  it('removes a stale host error when the organization changes', async () => {
    renderForm();
    await fillNewEvent();
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    expect(await screen.findByText('Choose at least one host to publish.')).toBeInTheDocument();
    type('Organization', ORG_B);
    expect(screen.queryByText('Choose at least one host to publish.')).not.toBeInTheDocument();
  });
});

describe('EventForm saving a new event', () => {
  it('writes a draft, then its hosts, then publishes, and leaves the form', async () => {
    const { mock, onDone } = renderForm({
      supabase: { inserts: { events: ok({ id: 'new1' }) } },
    });
    await fillNewEvent();
    await tickHost('Ada Lovelace');
    await tickHost('Grace Hopper');
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => {
      expect(onDone).toHaveBeenCalledTimes(1);
    });
    expect(mock.insertCalls.map(([table]) => table)).toEqual(['events', 'event_hosts']);
    expect(mock.insertCalls[0]?.[1]).toMatchObject({ status: 'draft' });
    expect(mock.insertCalls[1]).toEqual([
      'event_hosts',
      [
        { event_id: 'new1', user_id: 'ada' },
        { event_id: 'new1', user_id: 'grace' },
      ],
    ]);
    expect(mock.updateCalls).toEqual([['events', { status: 'published' }]]);
    expect(mock.eqCalls).toContainEqual(['id', 'new1']);
  });

  it('shows a busy button while saving and ignores a second click', async () => {
    const { write, control } = heldWrite();
    const { mock, onDone } = renderForm({ supabase: { inserts: { events: write } } });
    await fillNewEvent();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    const busy = screen.getByRole('button', { name: 'Save draft' });
    await waitFor(() => {
      expect(busy).toHaveAttribute('aria-busy', 'true');
    });
    expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled();
    fireEvent.click(busy);
    expect(mock.insertCalls).toHaveLength(1);
    control.finish(ok({ id: 'new1' }));
    await waitFor(() => {
      expect(onDone).toHaveBeenCalledTimes(1);
    });
  });

  it('stays on the form and says nothing was saved when the event cannot be written', async () => {
    const { onDone, onPartialCreate } = renderForm({
      supabase: { inserts: { events: failure() } },
    });
    await fillNewEvent();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Couldn't save the event. Try again.",
    );
    expect(onDone).not.toHaveBeenCalled();
    expect(onPartialCreate).not.toHaveBeenCalled();
  });

  it('hands over to editing, with a message, when the hosts fail after the draft was created', async () => {
    const { onDone, onPartialCreate } = renderForm({
      supabase: { inserts: { events: ok({ id: 'new1' }), event_hosts: failure() } },
    });
    await fillNewEvent();
    await tickHost('Ada Lovelace');
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => {
      expect(onPartialCreate).toHaveBeenCalledWith(
        'new1',
        "Saved the event as a draft, but couldn't save its hosts. Try again.",
      );
    });
    expect(onDone).not.toHaveBeenCalled();
  });

  it('hands over to editing when publishing fails after the draft and hosts were written', async () => {
    const { mock, onPartialCreate } = renderForm({
      supabase: {
        inserts: { events: ok({ id: 'new1' }) },
        updates: { events: failure() },
      },
    });
    await fillNewEvent();
    await tickHost('Ada Lovelace');
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => {
      expect(onPartialCreate).toHaveBeenCalledWith(
        'new1',
        "Saved the event as a draft, but couldn't publish it. Try again.",
      );
    });
    expect(mock.insertCalls.map(([table]) => table)).toEqual(['events', 'event_hosts']);
  });
});

describe('EventForm editing', () => {
  function editing(status: string, hosts = ['ada']): RenderOptions {
    return {
      event: existing({
        status,
        hosts: hosts.map((id) => ({
          user_id: id,
          display_name: id === 'ada' ? 'Ada Lovelace' : 'Grace Hopper',
        })),
      }),
      supabase: {
        rows: { events: ok({ organization_id: ORG_A, status }) },
        tables: { event_hosts: ok(hosts.map((user_id) => ({ user_id }))) },
      },
    };
  }

  it('fills the form from the event and ticks its hosts', async () => {
    renderForm(editing('published'));
    await findForm();
    expect(screen.getByLabelText('Title')).toHaveValue('Movie night');
    expect(screen.getByLabelText('Place')).toHaveValue('Student Center');
    expect(screen.getByLabelText('Organization')).toHaveValue(ORG_A);
    expect(screen.getByLabelText('Category')).toHaveValue('c1');
    expect(await screen.findByRole('checkbox', { name: 'Ada Lovelace' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Grace Hopper' })).not.toBeChecked();
  });

  it('offers Save draft and Publish for a draft, and only Save changes otherwise', async () => {
    const draft = renderForm(editing('draft'));
    await findForm();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publish' })).toBeInTheDocument();
    draft.unmount();

    renderForm(editing('published'));
    await findForm();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument();
  });

  it('saves changes to a published event and adds a host', async () => {
    const { mock, onDone } = renderForm(editing('published'));
    await findForm();
    type('Title', 'Movie night, outdoors');
    await tickHost('Grace Hopper');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      expect(onDone).toHaveBeenCalledTimes(1);
    });
    expect(mock.updateCalls).toEqual([
      ['events', expect.objectContaining({ title: 'Movie night, outdoors' })],
    ]);
    // The organization is not written when it did not change.
    expect(mock.updateCalls[0]?.[1]).not.toHaveProperty('organization_id');
    expect(mock.insertCalls).toEqual([['event_hosts', [{ event_id: 'e1', user_id: 'grace' }]]]);
  });

  it('blocks saving a published event with no host left', async () => {
    const { mock } = renderForm(editing('published'));
    await findForm();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Ada Lovelace' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Choose at least one host to publish.')).toBeInTheDocument();
    expect(mock.updateCalls).toEqual([]);
    expect(mock.deleteCalls).toEqual([]);
  });

  it('lets a draft lose its last host', async () => {
    const { mock, onDone } = renderForm(editing('draft'));
    await findForm();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Ada Lovelace' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => {
      expect(onDone).toHaveBeenCalledTimes(1);
    });
    expect(mock.deleteCalls).toEqual([
      {
        table: 'event_hosts',
        filters: [
          ['event_id', 'e1'],
          ['user_id', 'ada'],
        ],
      },
    ]);
  });

  it('stays on the form with a message when an edit stops midway', async () => {
    const options = editing('published');
    const { onDone, onPartialCreate } = renderForm({
      ...options,
      supabase: { ...options.supabase, inserts: { event_hosts: failure() } },
    });
    await findForm();
    await tickHost('Grace Hopper');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Saved the event's details, but couldn't save its hosts. Try again.",
    );
    expect(onDone).not.toHaveBeenCalled();
    expect(onPartialCreate).not.toHaveBeenCalled();
  });

  it('keeps an archived organization selectable for its own event', async () => {
    renderForm({
      event: existing({
        organization_id: 'org-old',
        organization: {
          id: 'org-old',
          name: 'Old Choir',
          label: 'Choir',
          color_key: 'teal',
          is_archived: true,
        },
      }),
    });
    await findForm();
    expect(screen.getByLabelText('Organization')).toHaveValue('org-old');
    expect(screen.getByRole('option', { name: 'Old Choir' })).toBeInTheDocument();
  });
});

describe('EventForm cancelling an event', () => {
  function published(): RenderOptions {
    return { event: existing({ status: 'published' }) };
  }

  it('offers Cancel event only for a published event', async () => {
    renderForm({ event: existing({ status: 'draft' }) });
    await findForm();
    expect(screen.queryByRole('button', { name: 'Cancel event' })).not.toBeInTheDocument();
  });

  it('asks first, with Keep event focused, and changes nothing when kept', async () => {
    const { mock, onDone } = renderForm(published());
    await findForm();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel event' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Cancel Movie night?' });
    expect(within(dialog).getByRole('button', { name: 'Keep event' })).toHaveFocus();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep event' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(mock.updateCalls).toEqual([]);
    expect(onDone).not.toHaveBeenCalled();
  });

  it('marks the event cancelled once confirmed, and leaves the form', async () => {
    const { mock, onDone } = renderForm(published());
    await findForm();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel event' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel event' }));
    await waitFor(() => {
      expect(onDone).toHaveBeenCalledTimes(1);
    });
    expect(mock.updateCalls).toEqual([['events', { status: 'cancelled' }]]);
    expect(mock.eqCalls).toContainEqual(['id', 'e1']);
  });

  it('keeps the dialog open and says so when cancelling fails', async () => {
    const { onDone } = renderForm({
      ...published(),
      supabase: { updates: { events: failure() } },
    });
    await findForm();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel event' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel event' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      "Couldn't cancel the event. Try again.",
    );
    expect(onDone).not.toHaveBeenCalled();
  });
});

describe('EventForm deleting an event', () => {
  it('does not offer Delete permanently unless it is allowed, nor on a new event', async () => {
    const withoutRight = renderForm({ event: existing() });
    await findForm();
    expect(screen.queryByRole('button', { name: 'Delete permanently' })).not.toBeInTheDocument();
    withoutRight.unmount();

    renderForm({ canDelete: true });
    await findForm();
    expect(screen.queryByRole('button', { name: 'Delete permanently' })).not.toBeInTheDocument();
  });

  it('keeps Delete off until the title is typed exactly, then deletes the event', async () => {
    const { mock, onDone } = renderForm({ event: existing(), canDelete: true });
    await findForm();
    fireEvent.click(screen.getByRole('button', { name: 'Delete permanently' }));
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Delete Movie night permanently?',
    });
    const input = within(dialog).getByLabelText('Type the event title to confirm');
    expect(input).toHaveFocus();
    const confirm = within(dialog).getByRole('button', { name: 'Delete permanently' });
    expect(confirm).toBeDisabled();

    fireEvent.change(input, { target: { value: 'movie night' } });
    expect(confirm).toBeDisabled();
    fireEvent.change(input, { target: { value: 'Movie nigh' } });
    expect(confirm).toBeDisabled();
    expect(mock.deleteCalls).toEqual([]);

    fireEvent.change(input, { target: { value: 'Movie night' } });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    await waitFor(() => {
      expect(onDone).toHaveBeenCalledTimes(1);
    });
    expect(mock.deleteCalls).toEqual([{ table: 'events', filters: [['id', 'e1']] }]);
  });

  it('deletes nothing when Enter is pressed before the title matches', async () => {
    const { mock } = renderForm({ event: existing(), canDelete: true });
    await findForm();
    fireEvent.click(screen.getByRole('button', { name: 'Delete permanently' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.submit(within(dialog).getByLabelText('Type the event title to confirm'));
    expect(mock.deleteCalls).toEqual([]);
  });

  it('closes without deleting when kept', async () => {
    const { mock, onDone } = renderForm({ event: existing(), canDelete: true });
    await findForm();
    fireEvent.click(screen.getByRole('button', { name: 'Delete permanently' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep event' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(mock.deleteCalls).toEqual([]);
    expect(onDone).not.toHaveBeenCalled();
  });

  it('keeps the dialog open and says so when deleting fails', async () => {
    const { onDone } = renderForm({
      event: existing(),
      canDelete: true,
      supabase: { deletes: { events: failure() } },
    });
    await findForm();
    fireEvent.click(screen.getByRole('button', { name: 'Delete permanently' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.change(within(dialog).getByLabelText('Type the event title to confirm'), {
      target: { value: 'Movie night' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete permanently' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      "Couldn't delete the event. Try again.",
    );
    expect(onDone).not.toHaveBeenCalled();
  });
});
