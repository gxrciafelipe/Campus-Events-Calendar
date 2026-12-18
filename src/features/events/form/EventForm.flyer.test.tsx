import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeEventDetail } from '../../../test/eventFixtures';
import { renderWithProviders } from '../../../test/renderWithProviders';
import type { QueryResult, SupabaseMockOptions } from '../../../test/supabaseMock';
import type { CompressedFlyer } from '../../../lib/image/compress';
import type { EventDetail } from '../types';
import { EventForm } from './EventForm';

const compress = vi.hoisted(() => ({ run: vi.fn() }));

vi.mock('../../../lib/image/compress', async (importActual) => {
  const actual = await importActual<typeof import('../../../lib/image/compress')>();
  return {
    ...actual,
    compressFlyer: (file: File) => {
      actual.checkFlyerFile(file);
      return compress.run(file) as Promise<CompressedFlyer>;
    },
  };
});

const ORGANIZATIONS = [
  { id: 'org-1', name: 'Residence Association' },
  { id: 'org-2', name: 'Chess Club' },
];

function ok(data: unknown): QueryResult {
  return { data, error: null };
}

function folder(prefix: string, count: number): string[] {
  return Array.from(
    { length: count },
    (_, index) => `${prefix}/${String(index).padStart(4, '0')}.webp`,
  );
}

function existing(overrides: Record<string, unknown> = {}): EventDetail {
  return makeEventDetail(overrides) as unknown as EventDetail;
}

function renderForm(event: EventDetail | undefined, supabase: SupabaseMockOptions = {}) {
  const onDone = vi.fn();
  const onPartialCreate = vi.fn();
  const view = renderWithProviders(
    <EventForm
      organizations={ORGANIZATIONS}
      event={event}
      canDelete
      onDone={onDone}
      onPartialCreate={onPartialCreate}
    />,
    {
      supabase: {
        initialSession: null,
        ...supabase,
        tables: {
          categories: ok([{ id: 'c1', name: 'Social' }]),
          memberships: ok([{ user_id: 'ada', profile: { display_name: 'Ada Lovelace' } }]),
          event_hosts: ok([]),
          ...supabase.tables,
        },
      },
    },
  );
  return { ...view, onDone, onPartialCreate };
}

function type(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

async function fillNewEvent() {
  await screen.findByLabelText('Title');
  type('Organization', 'org-1');
  type('Title', 'Movie night');
  type('Category', 'c1');
  type('Date', '2026-03-10');
  type('Start time', '10:00');
  type('End time', '11:30');
  type('Place', 'Student Center');
}

const jpeg = () => new File([new Uint8Array(2000)], 'poster.jpg', { type: 'image/jpeg' });

async function chooseFlyer() {
  fireEvent.change(screen.getByLabelText('Flyer image'), { target: { files: [jpeg()] } });
  await screen.findByRole('img', { name: 'Preview of the new flyer' });
}

beforeEach(() => {
  compress.run.mockReset();
  compress.run.mockResolvedValue({
    blob: new Blob([new Uint8Array(200 * 1024)], { type: 'image/webp' }),
    width: 1200,
    height: 800,
  });
  URL.createObjectURL = () => 'blob:preview';
  URL.revokeObjectURL = () => undefined;
});

describe('EventForm: the flyer', () => {
  it('uploads the chosen image into the new event folder after the event is saved', async () => {
    const { mock, onDone } = renderForm(undefined, {
      inserts: { events: ok({ id: 'new-id' }) },
      rows: { events: ok({ flyer_path: null }) },
    });
    await fillNewEvent();
    await chooseFlyer();
    // Nothing goes up before the person saves.
    expect(mock.storageCalls.map(({ method }) => method)).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => {
      expect(onDone).toHaveBeenCalledTimes(1);
    });

    const upload = mock.storageCalls.find(({ method }) => method === 'upload');
    expect(upload?.args[0]).toMatch(/^org-1\/new-id\/[0-9a-f-]{36}\.webp$/);
    expect(mock.updateCalls).toEqual([
      ['events', { flyer_path: upload?.args[0], flyer_width: 1200, flyer_height: 800 }],
    ]);
  });

  it('saves without touching storage when no image was chosen', async () => {
    const { mock, onDone } = renderForm(undefined, { inserts: { events: ok({ id: 'new-id' }) } });
    await fillNewEvent();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => {
      expect(onDone).toHaveBeenCalledTimes(1);
    });
    expect(mock.storageCalls).toEqual([]);
  });

  it('moves to the saved event and says so when only the flyer failed on a new event', async () => {
    const { mock, onPartialCreate, onDone } = renderForm(undefined, {
      inserts: { events: ok({ id: 'new-id' }) },
      rows: { events: ok({ flyer_path: null }) },
    });
    mock.storageState.failUpload = true;
    await fillNewEvent();
    await chooseFlyer();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => {
      expect(onPartialCreate).toHaveBeenCalledWith(
        'new-id',
        "Saved the event, but couldn't save its flyer. Try again.",
      );
    });
    expect(onDone).not.toHaveBeenCalled();
  });

  it('keeps the chosen image so Save can be tried again on an existing event', async () => {
    const { mock, onDone } = renderForm(
      existing({ flyer_path: null, flyer_width: null, flyer_height: null }),
      {
        rows: { events: ok({ organization_id: 'org-1', status: 'published', flyer_path: null }) },
      },
    );
    mock.storageState.failUpload = true;
    await screen.findByLabelText('Title');
    await chooseFlyer();
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Saved the event, but couldn't save its flyer. Try again.",
    );
    expect(screen.getByRole('img', { name: 'Preview of the new flyer' })).toBeInTheDocument();

    mock.storageState.failUpload = false;
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      expect(onDone).toHaveBeenCalledTimes(1);
    });
    expect(mock.storageState.files.size).toBe(1);
  });

  it('removes the flyer file and clears the event when Remove flyer is saved', async () => {
    const { mock, onDone } = renderForm(existing({ flyer_path: 'org-1/e1/old.webp' }), {
      rows: {
        events: ok({
          organization_id: 'org-1',
          status: 'published',
          flyer_path: 'org-1/e1/old.webp',
        }),
      },
      files: ['org-1/e1/old.webp'],
    });
    await screen.findByLabelText('Title');
    fireEvent.click(screen.getByRole('button', { name: 'Remove flyer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      expect(onDone).toHaveBeenCalledTimes(1);
    });
    expect(mock.updateCalls).toContainEqual([
      'events',
      { flyer_path: null, flyer_width: null, flyer_height: null },
    ]);
    expect(mock.storageState.files.size).toBe(0);
  });
});

describe('EventForm: deleting an event removes its flyer files', () => {
  const MINE = folder('org-1/e1', 130);
  const OTHERS = [
    ...folder('org-1/e2', 3),
    ...folder('org-2/e1', 3),
    'org-1/e10/a.webp',
    'org-1/e1.webp',
  ];

  async function openAndConfirm(view: ReturnType<typeof renderForm>) {
    await screen.findByLabelText('Title');
    fireEvent.click(screen.getByRole('button', { name: 'Delete permanently' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.change(within(dialog).getByLabelText('Type the event title to confirm'), {
      target: { value: 'Movie night' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete permanently' }));
    return { ...view, dialog };
  }

  it('removes everything under <organization_id>/<event_id>/ across pages, and no other file', async () => {
    const view = await openAndConfirm(renderForm(existing(), { files: [...MINE, ...OTHERS] }));
    await waitFor(() => {
      expect(view.onDone).toHaveBeenCalledTimes(1);
    });
    expect([...view.mock.storageState.files].sort()).toEqual([...OTHERS].sort());
    expect(view.mock.storageCalls.filter(({ method }) => method === 'list').length).toBeGreaterThan(
      1,
    );
  });

  it('deletes the event row before it touches any file', async () => {
    const order: string[] = [];
    const view = renderForm(existing(), {
      files: MINE,
      deletes: {
        events: () => {
          order.push('delete row');
          return Promise.resolve(ok(null));
        },
      },
    });
    const original = view.mock.client.storage.from.bind(view.mock.client.storage);
    view.mock.client.storage.from = (bucket: string) => {
      const bucketClient = original(bucket);
      const list = bucketClient.list.bind(bucketClient);
      bucketClient.list = (...args: Parameters<typeof list>) => {
        order.push('list files');
        return list(...args);
      };
      return bucketClient;
    };
    await openAndConfirm(view);
    await waitFor(() => {
      expect(view.onDone).toHaveBeenCalledTimes(1);
    });
    expect(order.slice(0, 2)).toEqual(['delete row', 'list files']);
  });

  it('removes no file when the database refuses the delete', async () => {
    const view = await openAndConfirm(
      renderForm(existing(), {
        files: MINE,
        deletes: { events: { data: null, error: { message: 'denied', code: '42501' } } },
      }),
    );
    expect(await within(view.dialog).findByRole('alert')).toHaveTextContent(
      "Couldn't delete the event. Try again.",
    );
    expect(view.mock.storageCalls).toEqual([]);
    expect(view.mock.storageState.files.size).toBe(MINE.length);
    expect(view.onDone).not.toHaveBeenCalled();
  });

  it('says the event is deleted when files could not be removed, and Try again finishes the job', async () => {
    const mock = renderForm(existing(), { files: MINE });
    mock.mock.storageState.failRemove = true;
    const view = await openAndConfirm(mock);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Deleted, but some flyer files could not be removed.');
    expect(screen.getByRole('alertdialog')).toHaveAccessibleName('Movie night was deleted');
    expect(view.onDone).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Try again' })).toHaveFocus();
    expect(view.mock.deleteCalls).toHaveLength(1);

    // Still failing: the message stays and the event is not deleted a second time.
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(view.mock.storageCalls.filter(({ method }) => method === 'remove')).toHaveLength(2);
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Deleted, but some flyer files could not be removed.',
    );
    expect(view.onDone).not.toHaveBeenCalled();

    view.mock.storageState.failRemove = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(view.onDone).toHaveBeenCalledTimes(1);
    });
    expect(view.mock.storageState.files.size).toBe(0);
    expect(view.mock.deleteCalls).toHaveLength(1);
  });

  it('treats a listing failure the same way', async () => {
    const mock = renderForm(existing(), { files: MINE });
    mock.mock.storageState.failList = true;
    await openAndConfirm(mock);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Deleted, but some flyer files could not be removed.',
    );
  });

  it('leaves the dialog with Close, as the event is already gone', async () => {
    const mock = renderForm(existing(), { files: MINE });
    mock.mock.storageState.failRemove = true;
    const view = await openAndConfirm(mock);
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(view.onDone).toHaveBeenCalledTimes(1);
  });
});
