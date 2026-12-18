import { newFlyerPath, removeFlyerFiles, FLYERS_BUCKET } from '../../../lib/flyers';
import type { AppSupabaseClient } from '../../../lib/supabase';

/** What the form wants done with the event's flyer when it is saved. */
export type FlyerChange =
  /** Leave the flyer as it is. */
  | { kind: 'keep' }
  /** Take the flyer off the event. */
  | { kind: 'remove' }
  /** Upload this compressed image and make it the flyer. */
  | {
      kind: 'replace';
      blob: Blob;
      width: number;
      height: number;
      /** An object URL for the preview. Whoever drops the change revokes it. */
      previewUrl: string;
    };

const ONE_YEAR_SECONDS = '31536000';

/** Deleting the old file is tidying: the event already points at the new one, and deleting the event sweeps up leftovers. */
async function removeQuietly(client: AppSupabaseClient, paths: string[]) {
  try {
    await removeFlyerFiles(client, paths);
  } catch {
    // Nothing to do: a file nobody links to is harmless.
  }
}

async function setFlyer(
  client: AppSupabaseClient,
  eventId: string,
  flyer: { flyer_path: string | null; flyer_width: number | null; flyer_height: number | null },
) {
  const { error } = await client.from('events').update(flyer).eq('id', eventId);
  if (error) throw error;
}

/**
 * Applies the flyer part of a save to an event that already exists. A new file goes up first, then
 * the event is pointed at it, and only then is the previous file deleted, so the event never
 * points at a file that is gone. If pointing the event at the new file fails, the new file is
 * removed again.
 */
export async function applyFlyerChange(
  client: AppSupabaseClient,
  {
    eventId,
    organizationId,
    change,
  }: { eventId: string; organizationId: string; change: FlyerChange },
): Promise<void> {
  if (change.kind === 'keep') return;

  const current = await client.from('events').select('flyer_path').eq('id', eventId).single();
  if (current.error) throw current.error;
  const previous = current.data.flyer_path;

  if (change.kind === 'remove') {
    if (previous === null) return;
    await setFlyer(client, eventId, { flyer_path: null, flyer_width: null, flyer_height: null });
    await removeQuietly(client, [previous]);
    return;
  }

  const path = newFlyerPath(organizationId, eventId);
  const upload = await client.storage.from(FLYERS_BUCKET).upload(path, change.blob, {
    contentType: 'image/webp',
    cacheControl: ONE_YEAR_SECONDS,
  });
  if (upload.error) throw upload.error;

  try {
    await setFlyer(client, eventId, {
      flyer_path: path,
      flyer_width: change.width,
      flyer_height: change.height,
    });
  } catch (error) {
    await removeQuietly(client, [path]);
    throw error;
  }
  if (previous !== null) await removeQuietly(client, [previous]);
}
