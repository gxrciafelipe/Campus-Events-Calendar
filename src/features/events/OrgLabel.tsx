import { orgColorClasses } from './orgColors';

interface OrgLabelProps {
  organization: { label: string; color_key: string };
}

/** The organization's label ("RA event") in its color, with the chip's 6px dot. The text always names the organization. */
export function OrgLabel({ organization }: OrgLabelProps) {
  const colors = orgColorClasses(organization.color_key);

  return (
    <span className="inline-flex items-center gap-2 text-secondary font-medium">
      <span
        aria-hidden="true"
        className={['size-(--dot-size) shrink-0 rounded-full', colors.dot].join(' ')}
      />
      <span className={colors.text}>{organization.label}</span>
    </span>
  );
}
