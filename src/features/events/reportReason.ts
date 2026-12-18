export const REPORT_REASON_MIN = 10;
export const REPORT_REASON_MAX = 500;

export type ReportReasonValidation = { ok: true; value: string } | { ok: false; error: string };

/**
 * Trims and checks a report's reason. Mirrors `event_reports_reason_length` and
 * `event_reports_reason_trimmed`. Counts characters the way the database does, so an emoji is one.
 */
export function validateReportReason(input: string): ReportReasonValidation {
  const value = input.trim();
  const length = [...value].length;
  if (length === 0) return { ok: false, error: "Say what's wrong with this event." };
  if (length < REPORT_REASON_MIN) {
    return { ok: false, error: `Use at least ${REPORT_REASON_MIN} characters.` };
  }
  if (length > REPORT_REASON_MAX) {
    return { ok: false, error: `Use ${REPORT_REASON_MAX} characters or fewer.` };
  }
  return { ok: true, value };
}
