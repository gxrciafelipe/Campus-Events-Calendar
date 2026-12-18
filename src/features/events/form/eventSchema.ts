import { z } from 'zod';
import { campusInstant, isValidDayKey, isValidTimeKey } from '../../../lib/dates';

export const EVENT_TITLE_MIN = 3;
export const EVENT_TITLE_MAX = 100;
export const EVENT_DESCRIPTION_MAX = 4000;
export const EVENT_LOCATION_MAX = 120;

const NO_CONTROL_CHARACTERS = (value: string) => !/\p{Cc}/u.test(value);

/** What the form holds: every field is text, as typed. Dates and times are in campus time. */
export interface EventFormValues {
  organization_id: string;
  title: string;
  description: string;
  category_id: string;
  /** `yyyy-mm-dd` */
  date: string;
  /** `HH:mm` */
  start_time: string;
  /** `HH:mm`, later than the start on the same day. */
  end_time: string;
  location: string;
  host_ids: string[];
}

export type EventFieldName = keyof EventFormValues;
export type EventFieldErrors = Partial<Record<EventFieldName, string>>;

/** What gets written to `events`: instants instead of a date and two times. Mirrors the table's constraints. */
export interface EventContent {
  organization_id: string;
  title: string;
  description: string;
  category_id: string;
  location: string;
  starts_at: string;
  ends_at: string;
}

export interface ValidEvent {
  content: EventContent;
  host_ids: string[];
}

export type EventValidation =
  { ok: true; value: ValidEvent } | { ok: false; errors: EventFieldErrors };

/** Mirrors `events_title_length` and `events_title_format`. */
const titleSchema = z
  .string()
  .trim()
  .min(EVENT_TITLE_MIN, `Use at least ${EVENT_TITLE_MIN} characters.`)
  .max(EVENT_TITLE_MAX, `Use ${EVENT_TITLE_MAX} characters or fewer.`)
  .refine(NO_CONTROL_CHARACTERS, 'Remove line breaks and tabs.');

/** Mirrors `events_description_length`. Line breaks are fine: it is plain text. */
const descriptionSchema = z
  .string()
  .trim()
  .max(
    EVENT_DESCRIPTION_MAX,
    `Use ${EVENT_DESCRIPTION_MAX.toLocaleString('en-US')} characters or fewer.`,
  );

/** Mirrors `events_location_length` and `events_location_format`. */
const locationSchema = z
  .string()
  .trim()
  .min(1, 'Enter a place.')
  .max(EVENT_LOCATION_MAX, `Use ${EVENT_LOCATION_MAX} characters or fewer.`)
  .refine(NO_CONTROL_CHARACTERS, 'Remove line breaks and tabs.');

const eventSchema = z
  .object({
    organization_id: z.string().min(1, 'Choose an organization.'),
    title: titleSchema,
    description: descriptionSchema,
    category_id: z.string().min(1, 'Choose a category.'),
    date: z.string().refine(isValidDayKey, 'Enter a date.'),
    start_time: z.string().refine(isValidTimeKey, 'Enter a start time.'),
    end_time: z.string().refine(isValidTimeKey, 'Enter an end time.'),
    location: locationSchema,
    host_ids: z.array(z.string()),
  })
  .superRefine((value, context) => {
    if (!isValidDayKey(value.date) || !isValidTimeKey(value.start_time)) return;
    if (!isValidTimeKey(value.end_time)) return;
    const start = campusInstant(value.date, value.start_time);
    const end = campusInstant(value.date, value.end_time);
    if (start && end && end <= start) {
      context.addIssue({
        code: 'custom',
        path: ['end_time'],
        message: 'End time must be after the start time.',
      });
    }
  });

/**
 * Trims and checks the form values. On failure, the first message for each field. A host is
 * required only when the event will be published; a draft may have none yet.
 */
export function validateEvent(
  input: EventFormValues,
  { requireHost }: { requireHost: boolean },
): EventValidation {
  const result = eventSchema.safeParse(input);
  const errors: EventFieldErrors = {};

  if (!result.success) {
    for (const issue of result.error.issues) {
      const field = issue.path[0];
      if (typeof field === 'string' && field in input) {
        errors[field as EventFieldName] ??= issue.message;
      }
    }
  }
  if (requireHost && input.host_ids.length === 0) {
    errors.host_ids = 'Choose at least one host to publish.';
  }
  if (!result.success || Object.keys(errors).length > 0) return { ok: false, errors };

  const { date, start_time, end_time, host_ids, ...rest } = result.data;
  const start = campusInstant(date, start_time);
  const end = campusInstant(date, end_time);
  // Both were checked above; this only narrows the types.
  if (!start || !end) return { ok: false, errors: { date: 'Enter a date.' } };

  return {
    ok: true,
    value: {
      content: { ...rest, starts_at: start.toISOString(), ends_at: end.toISOString() },
      host_ids,
    },
  };
}
