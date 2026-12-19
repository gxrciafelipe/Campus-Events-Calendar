import { isTodayKey } from '../../lib/dates';
import type { DayKey } from '../../lib/dates';

/** The tinted day in the month grid: the selected one, or today while nothing is selected. */
export function isHighlighted(key: DayKey, selectedKey: DayKey | null, now: Date): boolean {
  return selectedKey === null ? isTodayKey(key, now) : selectedKey === key;
}
