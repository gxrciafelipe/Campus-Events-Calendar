import { Check } from 'lucide-react';
import { Icon } from '../../components/ui';

/** The one place yellow appears: a small accent square with a check, plus a text label for screen readers. */
export function GoingMarker() {
  return (
    <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-control bg-accent text-on-accent outline outline-1 outline-accent-edge">
      <Icon icon={Check} size={16} aria-hidden="true" />
      <span className="sr-only">Going</span>
    </span>
  );
}
