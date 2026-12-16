/** Organization colors are a fixed key set (DESIGN.md). Class names are spelled out so Tailwind sees them. */
interface OrgColorClasses {
  dot: string;
  text: string;
}

const ORG_COLORS = {
  teal: { dot: 'bg-label-teal', text: 'text-label-teal' },
  green: { dot: 'bg-label-green', text: 'text-label-green' },
  purple: { dot: 'bg-label-purple', text: 'text-label-purple' },
  magenta: { dot: 'bg-label-magenta', text: 'text-label-magenta' },
  orange: { dot: 'bg-label-orange', text: 'text-label-orange' },
  olive: { dot: 'bg-label-olive', text: 'text-label-olive' },
  brown: { dot: 'bg-label-brown', text: 'text-label-brown' },
  slate: { dot: 'bg-label-slate', text: 'text-label-slate' },
} satisfies Record<string, OrgColorClasses>;

function isOrgColorKey(key: string): key is keyof typeof ORG_COLORS {
  return Object.hasOwn(ORG_COLORS, key);
}

/** Classes for an organization's color key; an unknown key falls back to slate. */
export function orgColorClasses(key: string): OrgColorClasses {
  return isOrgColorKey(key) ? ORG_COLORS[key] : ORG_COLORS.slate;
}
