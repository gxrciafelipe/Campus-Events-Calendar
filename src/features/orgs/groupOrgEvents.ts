import type { OrgEvent, OrgEventGroups } from './types';

function byStartAscending(a: OrgEvent, b: OrgEvent): number {
  return a.starts_at.localeCompare(b.starts_at) || a.id.localeCompare(b.id);
}

function byStartDescending(a: OrgEvent, b: OrgEvent): number {
  return b.starts_at.localeCompare(a.starts_at) || a.id.localeCompare(b.id);
}

/**
 * Puts each event in exactly one group. Status wins over time: a draft is a draft and a cancelled
 * event is cancelled whatever the date. A published event is upcoming until it ends, then past.
 * Upcoming events and drafts run soonest first; past and cancelled events, most recent first.
 */
export function groupOrgEvents(events: readonly OrgEvent[], now: Date): OrgEventGroups {
  const groups: OrgEventGroups = { upcoming: [], drafts: [], past: [], cancelled: [] };
  const nowMs = now.getTime();

  for (const event of events) {
    if (event.status === 'draft') {
      groups.drafts.push(event);
    } else if (event.status === 'cancelled') {
      groups.cancelled.push(event);
    } else if (new Date(event.ends_at).getTime() > nowMs) {
      groups.upcoming.push(event);
    } else {
      groups.past.push(event);
    }
  }

  groups.upcoming.sort(byStartAscending);
  groups.drafts.sort(byStartAscending);
  groups.past.sort(byStartDescending);
  groups.cancelled.sort(byStartDescending);
  return groups;
}
