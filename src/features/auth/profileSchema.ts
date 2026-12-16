import { z } from 'zod';

export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 40;

/** What the database trigger stores when the Google name is missing or unusable. */
export const FALLBACK_DISPLAY_NAME = 'New member';

/** Mirrors the `profiles_display_name_*` check constraints. */
export const displayNameSchema = z
  .string()
  .trim()
  .min(DISPLAY_NAME_MIN, `Use at least ${DISPLAY_NAME_MIN} characters.`)
  .max(DISPLAY_NAME_MAX, `Use ${DISPLAY_NAME_MAX} characters or fewer.`)
  .refine((value) => !/\p{Cc}/u.test(value), 'Remove line breaks and tabs.');

export const profileSchema = z.object({ displayName: displayNameSchema });

export type ProfileInput = z.infer<typeof profileSchema>;

/** The first error message for a display name, or `null` when it is valid. */
export function validateDisplayName(value: string): string | null {
  const result = displayNameSchema.safeParse(value);
  return result.success ? null : (result.error.issues[0]?.message ?? 'Enter a valid name.');
}
