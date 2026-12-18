import type { Tables } from '../../lib/database.types';

export type OrganizationRow = Tables<'organizations'>;

/** An organization with how many people belong to it, for the admin list. */
export type AdminOrganization = OrganizationRow & { member_count: number };

/** What the admin form writes. Mirrors the columns the `authenticated` role may insert and update. */
export interface OrganizationInput {
  name: string;
  label: string;
  color_key: string;
}

/** A person in the admin user list, with the ids of the organizations they belong to. */
export interface AdminUser {
  id: string;
  display_name: string;
  email: string;
  organization_ids: string[];
}

/** One page of the user list and how many users match in all. */
export interface AdminUsersPage {
  users: AdminUser[];
  total: number;
}

/** What the user list is showing: a search, an optional organization, and a 1-based page. */
export interface UsersFilter {
  search: string;
  organizationId: string | null;
  page: number;
}

/** One person joining or leaving one organization. */
export interface MembershipChange {
  userId: string;
  organizationId: string;
}

/** The statuses an event can have, as the list filter offers them. */
export const EVENT_STATUSES = ['draft', 'published', 'cancelled'] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

/** One row of the admin event list: any status, any organization. */
export interface AdminEvent {
  id: string;
  title: string;
  starts_at: string;
  ends_at: string;
  status: string;
  location: string;
  organization: { name: string; label: string; color_key: string };
}

/** One page of the event list and how many events match in all. */
export interface AdminEventsPage {
  events: AdminEvent[];
  total: number;
}

/** What the event list is showing: an optional organization and status, and a 1-based page. */
export interface EventsFilter {
  organizationId: string | null;
  status: EventStatus | null;
  page: number;
}

/** One open report in the admin queue, with the event it is about and who sent it. */
export interface AdminReport {
  id: string;
  reason: string;
  created_at: string;
  event: {
    id: string;
    title: string;
    starts_at: string;
    ends_at: string;
    organization: { name: string; label: string; color_key: string };
  };
  /** Null once the reporter's account is gone. */
  reporter: { display_name: string } | null;
}

export type AdminErrorKind = 'duplicate-name' | 'permission' | 'network' | 'unknown';

/** Every failure from the admin queries and writes, so views can render a specific message. */
export class AdminQueryError extends Error {
  readonly kind: AdminErrorKind;

  constructor(kind: AdminErrorKind, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'AdminQueryError';
    this.kind = kind;
  }
}

interface ErrorLike {
  message?: unknown;
  code?: unknown;
}

/** Postgres "unique violation": here, another organization already has the name. */
const UNIQUE_VIOLATION = '23505';
const INSUFFICIENT_PRIVILEGE = '42501';

/** Turns anything thrown or returned by Supabase into an `AdminQueryError`. */
export function toAdminQueryError(error: unknown): AdminQueryError {
  if (error instanceof AdminQueryError) return error;
  const { message, code }: ErrorLike = typeof error === 'object' && error !== null ? error : {};
  const text = typeof message === 'string' && message !== '' ? message : 'Unknown error';
  if (code === UNIQUE_VIOLATION)
    return new AdminQueryError('duplicate-name', text, { cause: error });
  if (code === INSUFFICIENT_PRIVILEGE) {
    return new AdminQueryError('permission', text, { cause: error });
  }
  if (/failed to fetch|network|load failed/i.test(text)) {
    return new AdminQueryError('network', text, { cause: error });
  }
  return new AdminQueryError('unknown', text, { cause: error });
}
