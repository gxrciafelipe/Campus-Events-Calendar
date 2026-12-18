import { describe, expect, it } from 'vitest';
import type { AppSupabaseClient } from '../../../lib/supabase';
import { createSupabaseMock } from '../../../test/supabaseMock';
import type { EventContent } from './eventSchema';
import { SaveEventError, saveErrorMessage, saveEvent } from './saveEvent';
import type { SaveEventInput } from './saveEvent';

const ORG_A = 'org-a';
const ORG_B = 'org-b';

const CONTENT: EventContent = {
  organization_id: ORG_A,
  title: 'Movie night',
  description: 'Popcorn.',
  category_id: 'cat-1',
  location: 'Student Center',
  starts_at: '2026-03-10T14:00:00.000Z',
  ends_at: '2026-03-10T15:30:00.000Z',
};

interface Existing {
  organization_id: string;
  status: string;
  hostIds: string[];
}

interface FakeOptions {
  existing?: Existing;
  /** Describes the write to fail with this error, e.g. `insert event_hosts`. */
  fail?: Record<string, { message: string; code?: string }>;
}

/** A client that logs every write, in order, as a short phrase, and can fail chosen ones. */
function fakeClient({ existing, fail = {} }: FakeOptions = {}) {
  const log: string[] = [];

  function write(phrase: string, data: unknown = null) {
    log.push(phrase);
    return Promise.resolve({ data, error: fail[phrase] ?? null });
  }

  const client = {
    from: (table: string) => ({
      select: () => ({
        eq: () => {
          const result = {
            data:
              table === 'events'
                ? { organization_id: existing?.organization_id, status: existing?.status }
                : (existing?.hostIds ?? []).map((user_id) => ({ user_id })),
            error: null,
          };
          return Object.assign(Promise.resolve(result), { single: () => Promise.resolve(result) });
        },
      }),
      insert: (values: unknown) => {
        const phrase =
          table === 'events'
            ? 'insert event'
            : `insert hosts ${(values as Array<{ user_id: string }>).map((v) => v.user_id).join(',')}`;
        // Nothing is written until the insert is awaited or asked for its row, as with the real builder.
        return {
          then: (
            onFulfilled: (value: unknown) => unknown,
            onRejected?: (reason: unknown) => unknown,
          ) => write(phrase).then(onFulfilled, onRejected),
          select: () => ({ single: () => write(phrase, { id: 'new-id' }) }),
        };
      },
      update: (values: Record<string, unknown>) => ({
        eq: () =>
          write(
            'status' in values && Object.keys(values).length === 1
              ? `status ${String(values.status)}`
              : `update event ${'organization_id' in values ? 'with' : 'without'} organization`,
          ),
      }),
      delete: () => {
        const filters: unknown[] = [];
        const chain = {
          eq: (_column: string, value: unknown) => {
            filters.push(value);
            return filters.length === 2 ? write(`remove host ${String(filters[1])}`) : chain;
          },
        };
        return chain;
      },
    }),
  } as unknown as AppSupabaseClient;

  return { client, log };
}

function input(overrides: Partial<SaveEventInput> = {}): SaveEventInput {
  return {
    eventId: null,
    content: CONTENT,
    hostIds: ['h1', 'h2'],
    intent: 'publish',
    ...overrides,
  };
}

/** The error a save throws, so a test can look at what it says about the database. */
async function failureOf(client: AppSupabaseClient, saved: SaveEventInput) {
  const error: unknown = await saveEvent(client, saved).then(
    () => null,
    (reason: unknown) => reason,
  );
  if (!(error instanceof SaveEventError)) throw new Error('Expected the save to fail');
  return error;
}

describe('saveEvent: a new event', () => {
  it('writes a draft, then the hosts, then publishes', async () => {
    const { client, log } = fakeClient();
    await expect(saveEvent(client, input())).resolves.toEqual({ eventId: 'new-id' });
    expect(log).toEqual(['insert event', 'insert hosts h1,h2', 'status published']);
  });

  it('stays a draft when asked to save a draft', async () => {
    const { client, log } = fakeClient();
    await saveEvent(client, input({ intent: 'draft' }));
    expect(log).toEqual(['insert event', 'insert hosts h1,h2']);
  });

  it('writes no host row for a draft without hosts', async () => {
    const { client, log } = fakeClient();
    await saveEvent(client, input({ intent: 'draft', hostIds: [] }));
    expect(log).toEqual(['insert event']);
  });

  it('writes nothing more when the event itself cannot be written', async () => {
    const { client, log } = fakeClient({ fail: { 'insert event': { message: 'boom' } } });
    const error = await failureOf(client, input());
    expect(log).toEqual(['insert event']);
    expect(error).toMatchObject({ stage: 'event', createdEventId: null, savedAsDraft: false });
    expect(saveErrorMessage(error)).toBe("Couldn't save the event. Try again.");
  });

  it('leaves a draft and says so when the hosts fail', async () => {
    const { client, log } = fakeClient({ fail: { 'insert hosts h1,h2': { message: 'boom' } } });
    const error = await failureOf(client, input());
    expect(log).toEqual(['insert event', 'insert hosts h1,h2']);
    expect(error).toMatchObject({ stage: 'hosts', createdEventId: 'new-id', savedAsDraft: true });
    expect(saveErrorMessage(error)).toBe(
      "Saved the event as a draft, but couldn't save its hosts. Try again.",
    );
  });

  it('leaves a draft and says so when publishing fails', async () => {
    const { client } = fakeClient({ fail: { 'status published': { message: 'boom' } } });
    const error = await failureOf(client, input());
    expect(error).toMatchObject({ stage: 'status', createdEventId: 'new-id', savedAsDraft: true });
    expect(saveErrorMessage(error)).toBe(
      "Saved the event as a draft, but couldn't publish it. Try again.",
    );
  });
});

describe('saveEvent: an existing event', () => {
  it('saves a draft without touching its status when asked to keep a draft', async () => {
    const { client, log } = fakeClient({
      existing: { organization_id: ORG_A, status: 'draft', hostIds: ['h1'] },
    });
    await saveEvent(client, input({ eventId: 'e1', intent: 'draft', hostIds: ['h1'] }));
    expect(log).toEqual(['update event without organization']);
  });

  it('adds new hosts and removes dropped ones, adding first', async () => {
    const { client, log } = fakeClient({
      existing: { organization_id: ORG_A, status: 'published', hostIds: ['h1', 'h3'] },
    });
    await saveEvent(client, input({ eventId: 'e1', intent: 'keep', hostIds: ['h1', 'h2'] }));
    expect(log).toEqual(['update event without organization', 'insert hosts h2', 'remove host h3']);
  });

  it('publishes a draft only after its hosts are written', async () => {
    const { client, log } = fakeClient({
      existing: { organization_id: ORG_A, status: 'draft', hostIds: [] },
    });
    await saveEvent(client, input({ eventId: 'e1', intent: 'publish', hostIds: ['h1'] }));
    expect(log).toEqual([
      'update event without organization',
      'insert hosts h1',
      'status published',
    ]);
  });

  it('keeps a cancelled event cancelled', async () => {
    const { client, log } = fakeClient({
      existing: { organization_id: ORG_A, status: 'cancelled', hostIds: ['h1'] },
    });
    await saveEvent(client, input({ eventId: 'e1', intent: 'keep', hostIds: ['h1'] }));
    expect(log).toEqual(['update event without organization']);
  });

  it('never writes the organization when it did not change, so an archived one does not block the save', async () => {
    const { client, log } = fakeClient({
      existing: { organization_id: ORG_A, status: 'draft', hostIds: [] },
    });
    await saveEvent(client, input({ eventId: 'e1', intent: 'draft', hostIds: [] }));
    expect(log).not.toContain('update event with organization');
  });

  it('moves a published event through draft: old hosts out, move, new hosts in, live again', async () => {
    const { client, log } = fakeClient({
      existing: { organization_id: ORG_A, status: 'published', hostIds: ['h1'] },
    });
    await saveEvent(
      client,
      input({
        eventId: 'e1',
        intent: 'keep',
        hostIds: ['h9'],
        content: { ...CONTENT, organization_id: ORG_B },
      }),
    );
    expect(log).toEqual([
      'status draft',
      'remove host h1',
      'update event with organization',
      'insert hosts h9',
      'status published',
    ]);
  });

  it('moves a draft without any status change', async () => {
    const { client, log } = fakeClient({
      existing: { organization_id: ORG_A, status: 'draft', hostIds: ['h1'] },
    });
    await saveEvent(
      client,
      input({
        eventId: 'e1',
        intent: 'draft',
        hostIds: [],
        content: { ...CONTENT, organization_id: ORG_B },
      }),
    );
    expect(log).toEqual(['remove host h1', 'update event with organization']);
  });

  it('says the event is a draft when a move stops after taking it off the calendar', async () => {
    const { client, log } = fakeClient({
      existing: { organization_id: ORG_A, status: 'published', hostIds: ['h1'] },
      fail: { 'update event with organization': { message: 'boom' } },
    });
    const error = await failureOf(
      client,
      input({
        eventId: 'e1',
        intent: 'keep',
        hostIds: ['h9'],
        content: { ...CONTENT, organization_id: ORG_B },
      }),
    );
    expect(log).toEqual(['status draft', 'remove host h1', 'update event with organization']);
    expect(error).toMatchObject({ stage: 'event', createdEventId: null, savedAsDraft: true });
    expect(saveErrorMessage(error)).toBe(
      "Couldn't finish saving. The event is a draft until you publish it. Try again.",
    );
  });

  it('says the details were saved when only the hosts failed', async () => {
    const { client } = fakeClient({
      existing: { organization_id: ORG_A, status: 'published', hostIds: ['h1'] },
      fail: { 'insert hosts h2': { message: 'boom' } },
    });
    const error = await failureOf(
      client,
      input({ eventId: 'e1', intent: 'keep', hostIds: ['h1', 'h2'] }),
    );
    expect(error).toMatchObject({ stage: 'hosts', createdEventId: null, savedAsDraft: false });
    expect(saveErrorMessage(error)).toBe(
      "Saved the event's details, but couldn't save its hosts. Try again.",
    );
  });
});

describe('saveErrorMessage', () => {
  it('names a missing permission whatever the stage', async () => {
    const { client } = fakeClient({
      fail: { 'insert event': { message: 'denied', code: '42501' } },
    });
    const error = await failureOf(client, input());
    expect(error.kind).toBe('permission');
    expect(saveErrorMessage(error)).toBe("You don't have permission to do that.");
  });

  it('words a missing permission for the screen when it is told how', async () => {
    const { client } = fakeClient({
      fail: { 'insert event': { message: 'denied', code: '42501' } },
    });
    const error = await failureOf(client, input());
    expect(saveErrorMessage(error, 'You no longer have access to this organization')).toBe(
      'You no longer have access to this organization',
    );
  });

  it('keeps the usual wording for failures that are not about permission', async () => {
    const { client } = fakeClient({ fail: { 'insert event': { message: 'boom' } } });
    const error = await failureOf(client, input());
    expect(saveErrorMessage(error, 'You no longer have access to this organization')).toBe(
      "Couldn't save the event. Try again.",
    );
  });
});

describe('saveEvent: the flyer', () => {
  const REPLACE = {
    kind: 'replace',
    blob: new Blob(['x'], { type: 'image/webp' }),
    width: 1200,
    height: 800,
    previewUrl: 'blob:preview',
  } as const;

  function mockFor(existing?: { flyer_path: string | null }) {
    return createSupabaseMock({
      inserts: { events: { data: { id: 'new-id' }, error: null } },
      tables: { event_hosts: { data: [], error: null } },
      rows: {
        events: {
          data: {
            organization_id: ORG_A,
            status: 'draft',
            flyer_path: existing?.flyer_path ?? null,
          },
          error: null,
        },
      },
      files: existing?.flyer_path ? [existing.flyer_path] : [],
    });
  }

  it("uploads into the new event's folder once the event is saved", async () => {
    const mock = mockFor();
    await saveEvent(mock.client, input({ intent: 'draft', flyer: REPLACE }));
    const upload = mock.storageCalls.find(({ method }) => method === 'upload');
    expect(upload?.args[0]).toMatch(/^org-a\/new-id\/[0-9a-f-]{36}\.webp$/);
    expect(mock.updateCalls).toEqual([
      ['events', expect.objectContaining({ flyer_width: 1200, flyer_height: 800 })],
    ]);
  });

  it('touches no storage unless the flyer changed', async () => {
    const mock = mockFor({ flyer_path: 'org-a/e1/old.webp' });
    await saveEvent(mock.client, input({ eventId: 'e1', intent: 'draft', hostIds: [] }));
    await saveEvent(
      mock.client,
      input({ eventId: 'e1', intent: 'draft', hostIds: [], flyer: { kind: 'keep' } }),
    );
    expect(mock.storageCalls).toEqual([]);
  });

  it('replaces the flyer of an existing event and deletes the old file', async () => {
    const mock = mockFor({ flyer_path: 'org-a/e1/old.webp' });
    await saveEvent(
      mock.client,
      input({ eventId: 'e1', intent: 'keep', hostIds: [], flyer: REPLACE }),
    );
    expect(mock.storageState.files.has('org-a/e1/old.webp')).toBe(false);
    expect(mock.storageState.files.size).toBe(1);
  });

  it('keeps the new event and says the flyer failed when only the upload fails', async () => {
    const mock = mockFor();
    mock.storageState.failUpload = true;
    const error = await failureOf(mock.client, input({ intent: 'publish', flyer: REPLACE }));
    expect(error).toMatchObject({ stage: 'flyer', createdEventId: 'new-id' });
    expect(saveErrorMessage(error)).toBe(
      "Saved the event, but couldn't save its flyer. Try again.",
    );
  });

  it('says the same for an existing event, with nothing created', async () => {
    const mock = mockFor();
    mock.storageState.failUpload = true;
    const error = await failureOf(
      mock.client,
      input({ eventId: 'e1', intent: 'keep', hostIds: [], flyer: REPLACE }),
    );
    expect(error).toMatchObject({ stage: 'flyer', createdEventId: null });
  });
});
