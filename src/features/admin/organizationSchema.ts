import { z } from 'zod';

export const ORGANIZATION_NAME_MIN = 2;
export const ORGANIZATION_NAME_MAX = 80;
export const ORGANIZATION_LABEL_MIN = 2;
export const ORGANIZATION_LABEL_MAX = 24;

/** The label palette keys in DESIGN.md, in the order the picker shows them. Mirrors `organizations_color_key_valid`. */
export const COLOR_SWATCHES = [
  { key: 'teal', name: 'Teal' },
  { key: 'green', name: 'Green' },
  { key: 'purple', name: 'Purple' },
  { key: 'magenta', name: 'Magenta' },
  { key: 'orange', name: 'Orange' },
  { key: 'olive', name: 'Olive' },
  { key: 'brown', name: 'Brown' },
  { key: 'slate', name: 'Slate' },
] as const;

export type ColorKey = (typeof COLOR_SWATCHES)[number]['key'];

const COLOR_KEYS = [
  'teal',
  'green',
  'purple',
  'magenta',
  'orange',
  'olive',
  'brown',
  'slate',
] as const satisfies readonly ColorKey[];

/** DESIGN.md names slate as the default. */
export const DEFAULT_COLOR_KEY: ColorKey = 'slate';

const NO_CONTROL_CHARACTERS = (value: string) => !/\p{Cc}/u.test(value);

/** Mirrors the `organizations_name_*` check constraints. */
export const organizationNameSchema = z
  .string()
  .trim()
  .min(ORGANIZATION_NAME_MIN, `Use at least ${ORGANIZATION_NAME_MIN} characters.`)
  .max(ORGANIZATION_NAME_MAX, `Use ${ORGANIZATION_NAME_MAX} characters or fewer.`)
  .refine(NO_CONTROL_CHARACTERS, 'Remove line breaks and tabs.');

/** Mirrors the `organizations_label_*` check constraints. */
export const organizationLabelSchema = z
  .string()
  .trim()
  .min(ORGANIZATION_LABEL_MIN, `Use at least ${ORGANIZATION_LABEL_MIN} characters.`)
  .max(ORGANIZATION_LABEL_MAX, `Use ${ORGANIZATION_LABEL_MAX} characters or fewer.`)
  .refine(NO_CONTROL_CHARACTERS, 'Remove line breaks and tabs.');

export const organizationSchema = z.object({
  name: organizationNameSchema,
  label: organizationLabelSchema,
  color_key: z.enum(COLOR_KEYS),
});

export interface OrganizationFieldErrors {
  name?: string;
  label?: string;
  color_key?: string;
}

export type OrganizationValidation =
  | { ok: true; value: z.infer<typeof organizationSchema> }
  | { ok: false; errors: OrganizationFieldErrors };

/** Trims and checks the form values. On failure, the first message for each field. */
export function validateOrganization(input: {
  name: string;
  label: string;
  color_key: string;
}): OrganizationValidation {
  const result = organizationSchema.safeParse(input);
  if (result.success) return { ok: true, value: result.data };
  const errors: OrganizationFieldErrors = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0];
    if (field === 'name' || field === 'label') errors[field] ??= issue.message;
    else if (field === 'color_key') errors.color_key ??= 'Choose a color.';
  }
  return { ok: false, errors };
}
