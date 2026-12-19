/** Header carrying the shared function secret. The daily job sends it on every call. */
export const SECRET_HEADER = 'x-function-secret';

/** Events (and folders without an event) handled in one run. The rest wait for the next day. */
export const MAX_EVENTS = 100;

/** Events handled at once. */
const CONCURRENCY = 4;

/** One piece of work, as flyer_cleanup_candidates() returns it. */
export interface Candidate {
  /** Null for a folder whose event no longer exists. */
  eventId: string | null;
  /** The event's flyer_path when the candidates were read; null when it has none. */
  flyerPath: string | null;
  /** Every file in the folder: `<organization_id>/<event_id>/<file>`. */
  paths: string[];
}

/** What the handler needs from Supabase. The real one is in store.ts. */
export interface FlyerStore {
  /** At most `limit` events and folders that are due, oldest first. */
  candidates(limit: number): Promise<Candidate[]>;
  /**
   * Takes the flyer off the event if flyer_path still holds `flyerPath`. False when it changed in
   * the meantime, or the event is no longer due.
   */
  clearFlyer(eventId: string, flyerPath: string): Promise<boolean>;
  /** Removes files through the Storage API. Returns how many it removed. */
  removeFiles(paths: readonly string[]): Promise<number>;
}

export interface HandlerOptions {
  functionSecret: string | undefined;
  /** Built only for an authorized call, so a bad setup fails there. */
  store: () => FlyerStore | Promise<FlyerStore>;
}

export interface RunSummary {
  /** Events and folders that were due, at most MAX_EVENTS. */
  candidates: number;
  /** Events whose flyer was taken off. */
  cleared: number;
  /** Files removed from storage. */
  removed: number;
  /** Events left alone because their flyer changed after it was read. */
  skipped: number;
  /** Events or folders where something went wrong. The next run tries them again. */
  failed: number;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const encoder = new TextEncoder();

/**
 * Compares two secrets without leaking, through timing, how much of them matched. The same check
 * as send-reminders: each function folder is deployed on its own, so it cannot share the file.
 */
async function sameSecret(given: string | null, expected: string | undefined): Promise<boolean> {
  if (given === null || expected === undefined || expected === '') return false;
  const [a, b] = await Promise.all(
    [given, expected].map(
      async (value) => new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))),
    ),
  );
  if (a === undefined || b === undefined) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= (a[index] ?? 0) ^ (b[index] ?? 0);
  return difference === 0;
}

const ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const FOLDER_FILE = new RegExp(`^${ID}/(${ID})/[^/]+$`);

/**
 * Only files in the candidate's own folder: `<organization_id>/<event_id>/<file>`, with the
 * event's id when it has one. The database already returns only these; this keeps a mistake there
 * from removing anything else.
 */
function ownFiles(candidate: Candidate): string[] {
  return candidate.paths.filter((path) => {
    const folderEventId = FOLDER_FILE.exec(path)?.[1];
    if (folderEventId === undefined) return false;
    return candidate.eventId === null || folderEventId === candidate.eventId;
  });
}

async function forEachLimited<T>(
  items: readonly T[],
  limit: number,
  run: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next];
      next += 1;
      if (item !== undefined) await run(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

/**
 * Removes the flyers that are due. For each event the flyer is taken off first, and only then are
 * its files removed, so the event never points at a missing file. If removing fails, the event
 * keeps its files and is a candidate again next run, which finishes the job.
 */
export async function removeOldFlyers(store: FlyerStore): Promise<RunSummary> {
  const candidates = (await store.candidates(MAX_EVENTS)).slice(0, MAX_EVENTS);
  const summary: RunSummary = {
    candidates: candidates.length,
    cleared: 0,
    removed: 0,
    skipped: 0,
    failed: 0,
  };

  await forEachLimited(candidates, CONCURRENCY, async (candidate) => {
    try {
      if (candidate.eventId !== null && candidate.flyerPath !== null) {
        if (!(await store.clearFlyer(candidate.eventId, candidate.flyerPath))) {
          // Its flyer changed after it was read: leave the folder, the new file is in it.
          summary.skipped += 1;
          return;
        }
        summary.cleared += 1;
      }
      const files = ownFiles(candidate);
      if (files.length > 0) {
        // Awaited first: `removed += await ...` would add to a total read before the wait.
        const removed = await store.removeFiles(files);
        summary.removed += removed;
      }
    } catch (error) {
      // One event's failure never stops the batch. No ids or paths in the logs.
      summary.failed += 1;
      console.error(
        'remove-old-flyers: one event failed:',
        error instanceof Error ? error.name : 'error',
      );
    }
  });

  return summary;
}

/** The HTTP entry point. Every call needs the shared function secret; the body is ignored. */
export function createHandler(options: HandlerOptions): (request: Request) => Promise<Response> {
  return async (request) => {
    if (!(await sameSecret(request.headers.get(SECRET_HEADER), options.functionSecret))) {
      return json(401, { error: 'unauthorized' });
    }
    if (request.method !== 'POST') return json(405, { error: 'method not allowed' });

    let store: FlyerStore;
    try {
      store = await options.store();
    } catch (error) {
      console.error(
        'remove-old-flyers: not configured:',
        error instanceof Error ? error.message : 'error',
      );
      return json(500, { error: 'not configured' });
    }

    try {
      const summary = await removeOldFlyers(store);
      return json(200, { status: 'done', ...summary });
    } catch (error) {
      console.error(
        'remove-old-flyers: run failed:',
        error instanceof Error ? error.message : 'error',
      );
      return json(500, { error: 'run failed' });
    }
  };
}
