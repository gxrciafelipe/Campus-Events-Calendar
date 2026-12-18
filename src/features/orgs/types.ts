import type { Tables } from '../../lib/database.types';

/** An organization the signed-in user belongs to. */
export type Membership = Pick<
  Tables<'organizations'>,
  'id' | 'name' | 'label' | 'color_key' | 'is_archived'
>;

/** One row of an organization's event list, of any status. */
export type OrgEvent = Pick<
  Tables<'events'>,
  'id' | 'title' | 'starts_at' | 'ends_at' | 'status' | 'location'
>;

/** An organization's events sorted into the four groups the member area shows. */
export interface OrgEventGroups {
  upcoming: OrgEvent[];
  drafts: OrgEvent[];
  past: OrgEvent[];
  cancelled: OrgEvent[];
}

/** One person going to an event, as `event_attendees` returns them. */
export interface Attendee {
  user_id: string;
  display_name: string;
  created_at: string;
  /** A host has marked this person as attended. */
  verified: boolean;
}
