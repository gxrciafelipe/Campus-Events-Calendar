import type { AppSupabaseClient } from '../../../lib/supabase';
import { toEventsQueryError } from '../types';
import type { EventsErrorKind } from '../types';
import type { EventContent } from './eventSchema';
import { applyFlyerChange } from './flyerChange';
import type { FlyerChange } from './flyerChange';

/**
 * What the person asked for: keep a draft a draft, publish it, or save whatever the event is
 * now (published and cancelled events keep their status).
 */
export type SaveIntent = 'draft' | 'publish' | 'keep';

export interface SaveEventInput {
  /** The event to edit; null creates one. */
  eventId: string | null;
  content: EventContent;
  hostIds: string[];
  intent: SaveIntent;
  /** What to do with the flyer once the event is saved. Leave out to keep it as it is. */
  flyer?: FlyerChange;
}

/** Where a save stopped: writing the event, its hosts, its status, or last of all its flyer. */
export type SaveStage = 'event' | 'hosts' | 'status' | 'flyer';

/** A save that stopped midway. The fields say what the database holds now. */
export class SaveEventError extends Error {
  readonly kind: EventsErrorKind;
  readonly stage: SaveStage;
  /** Set when this save created the event, so a retry edits it instead of creating another. */
  readonly createdEventId: string | null;
  /** The event is a draft because of this save (just created, or taken off the calendar to move it). */
  readonly savedAsDraft: boolean;

  constructor(
    kind: EventsErrorKind,
    stage: SaveStage,
    state: { createdEventId: string | null; savedAsDraft: boolean },
    options?: { cause?: unknown },
  ) {
    super(`Saving the event stopped at ${stage}.`, options);
    this.name = 'SaveEventError';
    this.kind = kind;
    this.stage = stage;
    this.createdEventId = state.createdEventId;
    this.savedAsDraft = state.savedAsDraft;
  }
}

/**
 * What to tell the person: what failed and what is already saved. `permissionMessage` words a
 * refused write for the screen it happens on.
 */
export function saveErrorMessage(
  error: SaveEventError,
  permissionMessage = "You don't have permission to do that.",
): string {
  if (error.kind === 'permission') return permissionMessage;
  switch (error.stage) {
    case 'event':
      return error.savedAsDraft
        ? "Couldn't finish saving. The event is a draft until you publish it. Try again."
        : "Couldn't save the event. Try again.";
    case 'hosts':
      return error.savedAsDraft
        ? "Saved the event as a draft, but couldn't save its hosts. Try again."
        : "Saved the event's details, but couldn't save its hosts. Try again.";
    case 'status':
      return "Saved the event as a draft, but couldn't publish it. Try again.";
    case 'flyer':
      return "Saved the event, but couldn't save its flyer. Try again.";
  }
}

interface CurrentEvent {
  organization_id: string;
  status: string;
  hostIds: string[];
}

async function fetchCurrent(client: AppSupabaseClient, eventId: string): Promise<CurrentEvent> {
  const event = await client
    .from('events')
    .select('organization_id, status')
    .eq('id', eventId)
    .single();
  if (event.error) throw event.error;
  const hosts = await client.from('event_hosts').select('user_id').eq('event_id', eventId);
  if (hosts.error) throw hosts.error;
  return { ...event.data, hostIds: hosts.data.map((host) => host.user_id) };
}

async function addHosts(client: AppSupabaseClient, eventId: string, userIds: string[]) {
  if (userIds.length === 0) return;
  const { error } = await client
    .from('event_hosts')
    .insert(userIds.map((user_id) => ({ event_id: eventId, user_id })));
  if (error) throw error;
}

async function removeHosts(client: AppSupabaseClient, eventId: string, userIds: string[]) {
  for (const userId of userIds) {
    const { error } = await client
      .from('event_hosts')
      .delete()
      .eq('event_id', eventId)
      .eq('user_id', userId);
    if (error) throw error;
  }
}

async function setStatus(client: AppSupabaseClient, eventId: string, status: string) {
  const { error } = await client.from('events').update({ status }).eq('id', eventId);
  if (error) throw error;
}

async function updateContent(
  client: AppSupabaseClient,
  eventId: string,
  content: Partial<EventContent>,
) {
  const { error } = await client.from('events').update(content).eq('id', eventId);
  if (error) throw error;
}

/**
 * Writes an event and its hosts in the order the database rules need. A new event is written as
 * a draft, then its hosts, and only then published, because publishing needs a host. When an
 * admin moves an event to another organization, a published one is taken back to draft first:
 * its old hosts cannot stay, its last host cannot leave, and its new ones cannot join before the
 * move. Anything that fails midway stops there and says what is already saved.
 */
export async function saveEvent(
  client: AppSupabaseClient,
  input: SaveEventInput,
): Promise<{ eventId: string }> {
  const { eventId, content, hostIds, intent, flyer = { kind: 'keep' } } = input;
  let stage: SaveStage = 'event';
  let createdEventId: string | null = null;
  let savedAsDraft = false;

  try {
    if (eventId === null) {
      const created = await client
        .from('events')
        .insert({ ...content, status: 'draft' })
        .select('id')
        .single();
      if (created.error) throw created.error;
      createdEventId = created.data.id;
      savedAsDraft = true;

      stage = 'hosts';
      await addHosts(client, createdEventId, hostIds);
      if (intent === 'publish') {
        stage = 'status';
        await setStatus(client, createdEventId, 'published');
      }
      stage = 'flyer';
      await applyFlyerChange(client, {
        eventId: createdEventId,
        organizationId: content.organization_id,
        change: flyer,
      });
      return { eventId: createdEventId };
    }

    const current = await fetchCurrent(client, eventId);
    const wanted = new Set(hostIds);
    const present = new Set(current.hostIds);
    const toAdd = hostIds.filter((id) => !present.has(id));
    const toRemove = current.hostIds.filter((id) => !wanted.has(id));
    const targetStatus =
      intent === 'publish' ? 'published' : intent === 'draft' ? 'draft' : current.status;
    let statusNow = current.status;

    if (content.organization_id !== current.organization_id) {
      if (current.status === 'published') {
        await setStatus(client, eventId, 'draft');
        statusNow = 'draft';
        savedAsDraft = true;
      }
      stage = 'hosts';
      await removeHosts(client, eventId, toRemove);
      stage = 'event';
      await updateContent(client, eventId, content);
      stage = 'hosts';
      await addHosts(client, eventId, toAdd);
    } else {
      // The organization is left out: writing it, even unchanged, trips the archived check.
      const { title, description, category_id, location, starts_at, ends_at } = content;
      await updateContent(client, eventId, {
        title,
        description,
        category_id,
        location,
        starts_at,
        ends_at,
      });
      stage = 'hosts';
      // Add before removing, so a published event is never left without a host.
      await addHosts(client, eventId, toAdd);
      await removeHosts(client, eventId, toRemove);
    }

    if (targetStatus !== statusNow) {
      stage = 'status';
      await setStatus(client, eventId, targetStatus);
    }
    stage = 'flyer';
    await applyFlyerChange(client, {
      eventId,
      organizationId: content.organization_id,
      change: flyer,
    });
    return { eventId };
  } catch (error) {
    throw new SaveEventError(
      toEventsQueryError(error).kind,
      stage,
      { createdEventId, savedAsDraft },
      { cause: error },
    );
  }
}
