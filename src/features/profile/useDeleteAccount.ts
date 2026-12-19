import { FunctionsHttpError } from '@supabase/supabase-js';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSupabase } from '../auth';

/** An upcoming published event the person hosts alone, which stops the deletion. */
export interface BlockingEvent {
  id: string;
  title: string;
  /** ISO 8601. */
  startsAt: string;
}

export type DeleteAccountFailure =
  /** The only host of upcoming published events: hand them over or cancel them first. */
  | { kind: 'only-host'; events: BlockingEvent[] }
  /** The session is no longer valid. */
  | { kind: 'signed-out' }
  /** Anything else, a dropped connection included. Nothing was deleted. */
  | { kind: 'failed' };

export class DeleteAccountError extends Error {
  constructor(readonly failure: DeleteAccountFailure) {
    super(`Account not deleted: ${failure.kind}`);
    this.name = 'DeleteAccountError';
  }
}

function isBlockingEvent(value: unknown): value is BlockingEvent {
  if (typeof value !== 'object' || value === null) return false;
  const event = value as Record<string, unknown>;
  return (
    typeof event.id === 'string' &&
    typeof event.title === 'string' &&
    typeof event.startsAt === 'string'
  );
}

/** Reads the function's answer when it is not a 2xx. */
async function toFailure(error: unknown): Promise<DeleteAccountFailure> {
  if (!(error instanceof FunctionsHttpError)) return { kind: 'failed' };
  const response: unknown = error.context;
  if (!(response instanceof Response)) return { kind: 'failed' };
  if (response.status === 401) return { kind: 'signed-out' };
  if (response.status !== 409) return { kind: 'failed' };

  const body: unknown = await response.json().catch(() => null);
  const events =
    typeof body === 'object' && body !== null ? (body as Record<string, unknown>).events : null;
  if (!Array.isArray(events) || events.length === 0 || !events.every(isBlockingEvent)) {
    return { kind: 'failed' };
  }
  return { kind: 'only-host', events };
}

interface UseDeleteAccountOptions {
  /**
   * Runs once the account is gone, before the session on this device is dropped, so the page can
   * leave the signed-in area itself instead of being sent to sign-in.
   */
  onDeleted: () => void;
}

/**
 * Deletes the signed-in person's own account through the delete-account Edge Function, which takes
 * the account from the access token. Then signs out on this device only (the server has no session
 * left to end) and drops every cached query.
 */
export function useDeleteAccount({ onDeleted }: UseDeleteAccountOptions) {
  const client = useSupabase();
  const queryClient = useQueryClient();

  return useMutation<undefined, DeleteAccountError>({
    // Fail at once while offline instead of waiting for a connection.
    networkMode: 'always',
    mutationFn: async () => {
      const { error } = await client.functions.invoke('delete-account', { method: 'POST' });
      if (error) throw new DeleteAccountError(await toFailure(error));

      onDeleted();
      await client.auth.signOut({ scope: 'local' });
      queryClient.clear();
      return undefined;
    },
  });
}
