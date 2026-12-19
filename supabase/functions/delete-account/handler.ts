/** An upcoming published event the caller hosts alone, as account_deletion_blockers() returns it. */
export interface BlockingEvent {
  id: string;
  title: string;
  /** ISO 8601. */
  startsAt: string;
}

/** What the handler needs from Supabase. The real one is in store.ts. */
export interface AccountStore {
  /**
   * The account an access token belongs to, as the Auth server verifies it: signature, expiry and a
   * session that still exists. Null when the token is not one of a signed-in user. Throws only when
   * the Auth server cannot answer.
   */
  accountFromToken(token: string): Promise<string | null>;
  /** Upcoming published events where the account is the only host, soonest first. */
  blockingEvents(accountId: string): Promise<BlockingEvent[]>;
  /** Deletes the auth user. The database removes or keeps everything else (PLAN.md section 4). */
  deleteAccount(accountId: string): Promise<void>;
}

export interface HandlerOptions {
  /** Built only for a call that carries a token, so a bad setup fails there. */
  store: () => AccountStore | Promise<AccountStore>;
}

/**
 * The browser calls this function from the site's origin, and later from the store apps' own
 * origins. Every call proves who it is with a bearer token, never a cookie, so any origin may ask.
 */
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

/** The refusal the app shows, with the events to hand over or cancel first. */
function onlyHost(events: BlockingEvent[]): Response {
  const count = events.length === 1 ? 'an upcoming event' : `${events.length} upcoming events`;
  return json(409, {
    error: 'only_host',
    message: `You're the only host of ${count}. Add another host or cancel ${
      events.length === 1 ? 'it' : 'them'
    } first, then delete your account.`,
    events,
  });
}

/** The token from `Authorization: Bearer <token>`, or null. */
function bearerToken(request: Request): string | null {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(request.headers.get('Authorization') ?? '');
  return match?.[1] ?? null;
}

function logError(what: string, error: unknown): void {
  // No ids, names or tokens in the logs.
  console.error(`delete-account: ${what}:`, error instanceof Error ? error.message : 'error');
}

/**
 * The HTTP entry point. The account deleted is always the caller's own, taken from the verified
 * access token; the request body is never read.
 */
export function createHandler(options: HandlerOptions): (request: Request) => Promise<Response> {
  return async (request) => {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (request.method !== 'POST') return json(405, { error: 'method not allowed' });

    const token = bearerToken(request);
    if (token === null) return json(401, { error: 'unauthorized' });

    let store: AccountStore;
    try {
      store = await options.store();
    } catch (error) {
      logError('not configured', error);
      return json(500, { error: 'not configured' });
    }

    let accountId: string | null;
    try {
      accountId = await store.accountFromToken(token);
    } catch (error) {
      logError('could not check the token', error);
      return json(500, { error: 'delete failed' });
    }
    if (accountId === null) return json(401, { error: 'unauthorized' });

    try {
      const blocking = await store.blockingEvents(accountId);
      if (blocking.length > 0) return onlyHost(blocking);
    } catch (error) {
      logError('could not check hosted events', error);
      return json(500, { error: 'delete failed' });
    }

    try {
      await store.deleteAccount(accountId);
    } catch (error) {
      // The database refuses when someone made this person the only host of an upcoming event
      // after the check above. Ask again, so that case gets its own answer too.
      logError('delete failed', error);
      try {
        const blocking = await store.blockingEvents(accountId);
        if (blocking.length > 0) return onlyHost(blocking);
      } catch (recheckError) {
        logError('could not check hosted events again', recheckError);
      }
      return json(500, { error: 'delete failed' });
    }

    return json(200, { status: 'deleted' });
  };
}
