// Plain module with no DOM access: `vite.config.ts` imports it at build time.

/** The marker in `public/_headers` that the build replaces with the Supabase project's origin. */
export const SUPABASE_ORIGIN_PLACEHOLDER = '__SUPABASE_ORIGIN__';

/**
 * Turns the Supabase URL into the origin the Content-Security-Policy allows, or null if there is
 * none to allow. The project URL is not known to the repo, so `_headers` carries a marker and the
 * build fills it in from the same variable the app reads.
 */
export function supabaseOrigin(url: string | undefined): string | null {
  if (url === undefined || url.trim() === '') return null;
  try {
    const { origin } = new URL(url.trim());
    return origin === 'null' ? null : origin;
  } catch {
    return null;
  }
}

/**
 * Fills in the Supabase origin. With no origin the marker is dropped, so the file stays valid and
 * the policy then allows only the site itself.
 */
export function fillSupabaseOrigin(headers: string, origin: string | null): string {
  return headers
    .replaceAll(` ${SUPABASE_ORIGIN_PLACEHOLDER}`, origin === null ? '' : ` ${origin}`)
    .replaceAll(SUPABASE_ORIGIN_PLACEHOLDER, origin ?? '');
}

/** The value of one directive in a policy, as a list of sources; empty if the directive is absent. */
export function cspSources(policy: string, directive: string): string[] {
  for (const part of policy.split(';')) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name === directive) return sources;
  }
  return [];
}
