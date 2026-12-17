/**
 * Rows shaped like what the events queries return. Tuesday March 10, 2026, 10:00 to 11:30 AM in
 * Detroit (EDT, UTC-4). Organization names here are fixture data, not code.
 */
export function makeEventDetail(overrides: Record<string, unknown> = {}) {
  return {
    id: 'e1',
    title: 'Movie night',
    description: 'Popcorn provided.\nBring a blanket.',
    starts_at: '2026-03-10T14:00:00Z',
    ends_at: '2026-03-10T15:30:00Z',
    status: 'published',
    going_count: 3,
    location: 'Student Center',
    flyer_path: 'org-1/e1.webp',
    flyer_width: 800,
    flyer_height: 1000,
    organization_id: 'org-1',
    category_id: 'c1',
    created_by: null,
    created_at: '2026-03-01T00:00:00Z',
    updated_at: '2026-03-01T00:00:00Z',
    organization: {
      id: 'org-1',
      name: 'Residence Association',
      label: 'RA event',
      color_key: 'teal',
      is_archived: false,
    },
    category: { id: 'c1', slug: 'social', name: 'Social' },
    hosts: [
      { user_id: 'h1', display_name: 'Ada Lovelace' },
      { user_id: 'h2', display_name: 'Grace Hopper' },
    ],
    ...overrides,
  };
}

/** The same event as a calendar list row. */
export function makeEventListItem(overrides: Record<string, unknown> = {}) {
  return {
    id: 'e1',
    title: 'Movie night',
    starts_at: '2026-03-10T14:00:00Z',
    ends_at: '2026-03-10T15:30:00Z',
    status: 'published',
    going_count: 3,
    location: 'Student Center',
    organization: { label: 'RA event', color_key: 'teal' },
    ...overrides,
  };
}
