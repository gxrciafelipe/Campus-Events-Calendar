import type { AppSupabaseClient } from './supabase';

/** Flyer files live in this public bucket as `<organization_id>/<event_id>/<random>.webp`. */
export const FLYERS_BUCKET = 'flyers';

/** What the person sees when the database delete worked but some files stayed behind. */
export const FLYER_CLEANUP_MESSAGE = 'Deleted, but some flyer files could not be removed.';

const LIST_PAGE_SIZE = 100;
const REMOVE_BATCH_SIZE = 100;

export function eventFlyerFolder(organizationId: string, eventId: string): string {
  return `${organizationId}/${eventId}`;
}

/** A fresh path for a new flyer. The name is random, so a replaced flyer never hits a cached copy. */
export function newFlyerPath(
  organizationId: string,
  eventId: string,
  random: string = crypto.randomUUID(),
): string {
  return `${eventFlyerFolder(organizationId, eventId)}/${random}.webp`;
}

/**
 * Every file under a folder, at any depth, as full paths. It lists page by page until a page comes
 * back short, so folders with more than one page of files are covered. Folders appear in a
 * listing as entries without an id.
 */
export async function listFlyerFiles(client: AppSupabaseClient, folder: string): Promise<string[]> {
  const files: string[] = [];
  for (let offset = 0; ; offset += LIST_PAGE_SIZE) {
    const { data, error } = await client.storage.from(FLYERS_BUCKET).list(folder, {
      limit: LIST_PAGE_SIZE,
      offset,
      sortBy: { column: 'name', order: 'asc' },
    });
    if (error) throw error;
    for (const entry of data) {
      const path = `${folder}/${entry.name}`;
      if (entry.id === null) files.push(...(await listFlyerFiles(client, path)));
      else files.push(path);
    }
    if (data.length < LIST_PAGE_SIZE) return files;
  }
}

/** Removes exactly these files. Throws if the storage refuses, or silently skips, any of them. */
export async function removeFlyerFiles(client: AppSupabaseClient, paths: string[]): Promise<void> {
  for (let start = 0; start < paths.length; start += REMOVE_BATCH_SIZE) {
    const batch = paths.slice(start, start + REMOVE_BATCH_SIZE);
    const { data, error } = await client.storage.from(FLYERS_BUCKET).remove(batch);
    if (error) throw error;
    // Row-level security hides files it does not allow, so a short answer means some stayed.
    if (data.length < batch.length) throw new Error('Some flyer files were not removed.');
  }
}

/** Removes every file under a folder, found by listing it rather than from any event's `flyer_path`. */
export async function removeFlyerFolder(client: AppSupabaseClient, folder: string): Promise<void> {
  await removeFlyerFiles(client, await listFlyerFiles(client, folder));
}
