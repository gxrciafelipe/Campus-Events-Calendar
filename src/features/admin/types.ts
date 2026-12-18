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
