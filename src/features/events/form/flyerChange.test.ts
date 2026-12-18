import { describe, expect, it } from 'vitest';
import { createSupabaseMock } from '../../../test/supabaseMock';
import type { SupabaseMockOptions } from '../../../test/supabaseMock';
import { applyFlyerChange } from './flyerChange';
import type { FlyerChange } from './flyerChange';

const ORG = 'org-1';
const EVENT = 'e1';
const OLD = 'org-1/e1/old.webp';

const REPLACE: FlyerChange = {
  kind: 'replace',
  blob: new Blob(['x'], { type: 'image/webp' }),
  width: 1200,
  height: 800,
  previewUrl: 'blob:preview',
};

function setup(flyerPath: string | null, supabase: SupabaseMockOptions = {}) {
  const mock = createSupabaseMock({
    files: flyerPath ? [flyerPath] : [],
    ...supabase,
    rows: { events: { data: { flyer_path: flyerPath }, error: null } },
  });
  const apply = (change: FlyerChange) =>
    applyFlyerChange(mock.client, { eventId: EVENT, organizationId: ORG, change });
  return { mock, apply };
}

describe('applyFlyerChange', () => {
  it('does nothing to keep the flyer', async () => {
    const { mock, apply } = setup(OLD);
    await apply({ kind: 'keep' });
    expect(mock.fromCalls).toEqual([]);
    expect(mock.storageCalls).toEqual([]);
  });

  it('uploads to <organization_id>/<event_id>/<random>.webp as WebP', async () => {
    const { mock, apply } = setup(null);
    await apply(REPLACE);
    const upload = mock.storageCalls.find(({ method }) => method === 'upload');
    expect(upload?.args[0]).toMatch(/^org-1\/e1\/[0-9a-f-]{36}\.webp$/);
    expect(upload?.args[1]).toBe(REPLACE.kind === 'replace' ? REPLACE.blob : null);
    expect(upload?.args[2]).toMatchObject({ contentType: 'image/webp' });
  });

  it('stores the path, width and height on the event', async () => {
    const { mock, apply } = setup(null);
    await apply(REPLACE);
    const [uploaded] = [...mock.storageState.files];
    expect(mock.updateCalls).toEqual([
      ['events', { flyer_path: uploaded, flyer_width: 1200, flyer_height: 800 }],
    ]);
    expect(mock.eqCalls).toContainEqual(['id', EVENT]);
  });

  it('deletes the previous file when the flyer is replaced', async () => {
    const { mock, apply } = setup(OLD);
    await apply(REPLACE);
    expect(mock.storageState.files.has(OLD)).toBe(false);
    expect(mock.storageState.files.size).toBe(1);
  });

  it('removes the flyer from the event and deletes its file', async () => {
    const { mock, apply } = setup(OLD);
    await apply({ kind: 'remove' });
    expect(mock.updateCalls).toEqual([
      ['events', { flyer_path: null, flyer_width: null, flyer_height: null }],
    ]);
    expect([...mock.storageState.files]).toEqual([]);
  });

  it('removing from an event without a flyer changes nothing', async () => {
    const { mock, apply } = setup(null);
    await apply({ kind: 'remove' });
    expect(mock.updateCalls).toEqual([]);
    expect(mock.storageCalls).toEqual([]);
  });

  it('keeps the old file and fails when the upload fails', async () => {
    const { mock, apply } = setup(OLD);
    mock.storageState.failUpload = true;
    await expect(apply(REPLACE)).rejects.toMatchObject({ message: 'Storage failed' });
    expect(mock.updateCalls).toEqual([]);
    expect([...mock.storageState.files]).toEqual([OLD]);
  });

  it('removes the new file and keeps the old one when the event cannot be updated', async () => {
    const { mock, apply } = setup(OLD, {
      updates: { events: { data: null, error: { message: 'boom' } } },
    });
    await expect(apply(REPLACE)).rejects.toMatchObject({ message: 'boom' });
    expect([...mock.storageState.files]).toEqual([OLD]);
  });

  it('keeps the old file on the event when the update fails while removing', async () => {
    const { mock, apply } = setup(OLD, {
      updates: { events: { data: null, error: { message: 'boom' } } },
    });
    await expect(apply({ kind: 'remove' })).rejects.toMatchObject({ message: 'boom' });
    expect([...mock.storageState.files]).toEqual([OLD]);
  });

  it('still succeeds when the previous file cannot be deleted', async () => {
    const { mock, apply } = setup(OLD);
    mock.storageState.failRemove = true;
    await expect(apply(REPLACE)).resolves.toBeUndefined();
    expect(mock.updateCalls).toHaveLength(1);
  });
});
