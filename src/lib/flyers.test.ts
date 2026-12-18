import { describe, expect, it } from 'vitest';
import { createSupabaseMock } from '../test/supabaseMock';
import {
  eventFlyerFolder,
  listFlyerFiles,
  newFlyerPath,
  removeFlyerFiles,
  removeFlyerFolder,
} from './flyers';

const ORG = '00000000-0000-0000-0000-0000000000f1';
const OTHER_ORG = '00000000-0000-0000-0000-0000000000f2';
const EVENT = '00000000-0000-0000-0000-0000000000e1';
const OTHER_EVENT = '00000000-0000-0000-0000-0000000000e2';

function many(folder: string, count: number): string[] {
  return Array.from(
    { length: count },
    (_, index) => `${folder}/${String(index).padStart(4, '0')}.webp`,
  );
}

describe('paths', () => {
  it('builds <organization_id>/<event_id>/<random>.webp', () => {
    expect(newFlyerPath(ORG, EVENT, 'abc')).toBe(`${ORG}/${EVENT}/abc.webp`);
    expect(eventFlyerFolder(ORG, EVENT)).toBe(`${ORG}/${EVENT}`);
  });

  it('makes a different random name each time', () => {
    const pattern = new RegExp(`^${ORG}/${EVENT}/[0-9a-f-]{36}\\.webp$`);
    const first = newFlyerPath(ORG, EVENT);
    expect(first).toMatch(pattern);
    expect(newFlyerPath(ORG, EVENT)).not.toBe(first);
  });
});

describe('listFlyerFiles', () => {
  it('reads every page of a folder', async () => {
    const files = many(`${ORG}/${EVENT}`, 250);
    const mock = createSupabaseMock({ files });
    expect(await listFlyerFiles(mock.client, `${ORG}/${EVENT}`)).toEqual(files);
    expect(mock.storageCalls.filter(({ method }) => method === 'list')).toHaveLength(3);
  });

  it('asks again after a page that is exactly full', async () => {
    const files = many(`${ORG}/${EVENT}`, 100);
    const mock = createSupabaseMock({ files });
    expect(await listFlyerFiles(mock.client, `${ORG}/${EVENT}`)).toEqual(files);
    expect(mock.storageCalls.filter(({ method }) => method === 'list')).toHaveLength(2);
  });

  it('goes into subfolders, so an organization folder yields every event file', async () => {
    const files = [...many(`${ORG}/${EVENT}`, 120), ...many(`${ORG}/${OTHER_EVENT}`, 3)];
    const mock = createSupabaseMock({ files });
    expect(await listFlyerFiles(mock.client, ORG)).toEqual(files);
  });

  it('finds nothing in a folder without files', async () => {
    const mock = createSupabaseMock({ files: [`${OTHER_ORG}/${EVENT}/a.webp`] });
    expect(await listFlyerFiles(mock.client, ORG)).toEqual([]);
  });

  it('does not treat a folder with a longer name as the same folder', async () => {
    const mock = createSupabaseMock({
      files: [`${ORG}/${EVENT}x/a.webp`, `${ORG}/${EVENT}/b.webp`],
    });
    expect(await listFlyerFiles(mock.client, `${ORG}/${EVENT}`)).toEqual([
      `${ORG}/${EVENT}/b.webp`,
    ]);
  });

  it('throws when the listing fails', async () => {
    const mock = createSupabaseMock({ files: many(ORG, 1) });
    mock.storageState.failList = true;
    await expect(listFlyerFiles(mock.client, ORG)).rejects.toMatchObject({
      message: 'Storage failed',
    });
  });
});

describe('removeFlyerFolder', () => {
  it('removes every file under the folder, over several pages, and no others', async () => {
    const mine = many(`${ORG}/${EVENT}`, 230);
    const others = [
      ...many(`${ORG}/${OTHER_EVENT}`, 5),
      ...many(`${OTHER_ORG}/${EVENT}`, 5),
      `${ORG}/${EVENT}x/a.webp`,
    ];
    const mock = createSupabaseMock({ files: [...mine, ...others] });

    await removeFlyerFolder(mock.client, `${ORG}/${EVENT}`);

    expect([...mock.storageState.files].sort()).toEqual([...others].sort());
  });

  it('removes a whole organization: every event folder, and nothing of another', async () => {
    const mine = [...many(`${ORG}/${EVENT}`, 150), ...many(`${ORG}/${OTHER_EVENT}`, 150)];
    const others = many(`${OTHER_ORG}/${EVENT}`, 3);
    const mock = createSupabaseMock({ files: [...mine, ...others] });

    await removeFlyerFolder(mock.client, ORG);

    expect([...mock.storageState.files]).toEqual(others);
  });

  it('removes in batches of at most 100', async () => {
    const mock = createSupabaseMock({ files: many(`${ORG}/${EVENT}`, 250) });
    await removeFlyerFolder(mock.client, `${ORG}/${EVENT}`);
    const sizes = mock.storageCalls
      .filter(({ method }) => method === 'remove')
      .map(({ args }) => (args[0] as string[]).length);
    expect(sizes).toEqual([100, 100, 50]);
  });

  it('does nothing for an empty folder', async () => {
    const mock = createSupabaseMock();
    await removeFlyerFolder(mock.client, ORG);
    expect(mock.storageCalls.map(({ method }) => method)).toEqual(['list']);
  });

  it('throws when the storage refuses the removal', async () => {
    const mock = createSupabaseMock({ files: many(`${ORG}/${EVENT}`, 2) });
    mock.storageState.failRemove = true;
    await expect(removeFlyerFolder(mock.client, ORG)).rejects.toMatchObject({
      message: 'Storage failed',
    });
  });

  it('throws when some files were skipped without an error', async () => {
    const mock = createSupabaseMock({ files: many(`${ORG}/${EVENT}`, 2) });
    await expect(
      removeFlyerFiles(mock.client, [`${ORG}/${EVENT}/0000.webp`, `${ORG}/${EVENT}/missing.webp`]),
    ).rejects.toThrow('Some flyer files were not removed.');
  });
});
