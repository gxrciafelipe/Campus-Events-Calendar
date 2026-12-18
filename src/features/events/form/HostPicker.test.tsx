import { fireEvent, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../../../test/renderWithProviders';
import type { QueryResult } from '../../../test/supabaseMock';
import { HostPicker } from './HostPicker';

function member(userId: string, name: string) {
  return { user_id: userId, profile: { display_name: name } };
}

function ok(data: unknown): QueryResult {
  return { data, error: null };
}

function Harness({
  organizationId,
  initial = [],
  current,
  error,
}: {
  organizationId: string;
  initial?: string[];
  current?: Array<{ user_id: string; display_name: string }>;
  error?: string;
}) {
  const [selected, setSelected] = useState(initial);
  return (
    <HostPicker
      organizationId={organizationId}
      selected={selected}
      onChange={setSelected}
      current={current}
      error={error}
    />
  );
}

function renderPicker(props: Parameters<typeof Harness>[0], members: QueryResult = ok([])) {
  return renderWithProviders(<Harness {...props} />, {
    supabase: { initialSession: null, tables: { memberships: members } },
  });
}

describe('HostPicker', () => {
  it('asks for an organization first and does not look anyone up', () => {
    const { mock } = renderPicker({ organizationId: '' });
    expect(screen.getByText('Choose an organization to pick hosts.')).toBeInTheDocument();
    expect(mock.fromCalls).not.toContain('memberships');
  });

  it('shows a loading state while members load', () => {
    renderPicker({ organizationId: 'org-1' }, ok([member('u1', 'Ada Lovelace')]));
    expect(screen.getByRole('status', { name: 'Loading members' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
  });

  it('lists only the members of the chosen organization, by name', async () => {
    const { mock } = renderPicker(
      { organizationId: 'org-1' },
      ok([member('u2', 'Grace Hopper'), member('u1', 'Ada Lovelace')]),
    );
    const boxes = await screen.findAllByRole('checkbox');
    expect(boxes.map((box) => box.closest('label')?.textContent)).toEqual([
      'Ada Lovelace',
      'Grace Hopper',
    ]);
    expect(mock.eqCalls).toContainEqual(['organization_id', 'org-1']);
  });

  it('ticks and unticks hosts', async () => {
    renderPicker(
      { organizationId: 'org-1', initial: ['u1'] },
      ok([member('u1', 'Ada Lovelace'), member('u2', 'Grace Hopper')]),
    );
    const ada = await screen.findByRole('checkbox', { name: 'Ada Lovelace' });
    const grace = screen.getByRole('checkbox', { name: 'Grace Hopper' });
    expect(ada).toBeChecked();
    expect(grace).not.toBeChecked();
    fireEvent.click(grace);
    expect(grace).toBeChecked();
    fireEvent.click(ada);
    expect(ada).not.toBeChecked();
  });

  it('says so when the organization has no members', async () => {
    renderPicker({ organizationId: 'org-1' }, ok([]));
    expect(
      await screen.findByText('This organization has no members yet. Add some on the Users page.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('shows an error with a Retry button that asks again', async () => {
    const { mock } = renderPicker(
      { organizationId: 'org-1' },
      { data: null, error: { message: 'boom' } },
    );
    expect(await screen.findByText("Couldn't load members.")).toBeInTheDocument();
    const before = mock.fromCalls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(mock.fromCalls.length).toBeGreaterThan(before);
    });
  });

  it('keeps a host who left the organization visible, and marks them', async () => {
    renderPicker(
      {
        organizationId: 'org-1',
        initial: ['gone'],
        current: [{ user_id: 'gone', display_name: 'Alan Turing' }],
      },
      ok([member('u1', 'Ada Lovelace')]),
    );
    const former = await screen.findByRole('checkbox', {
      name: 'Alan Turing (no longer a member)',
    });
    expect(former).toBeChecked();
  });

  it('does not list a current host twice when they are still a member', async () => {
    renderPicker(
      {
        organizationId: 'org-1',
        current: [{ user_id: 'u1', display_name: 'Ada Lovelace' }],
      },
      ok([member('u1', 'Ada Lovelace')]),
    );
    expect(await screen.findAllByRole('checkbox')).toHaveLength(1);
  });

  it('links an error message to the group', async () => {
    renderPicker(
      { organizationId: 'org-1', error: 'Choose at least one host to publish.' },
      ok([member('u1', 'Ada Lovelace')]),
    );
    await screen.findByRole('checkbox');
    expect(screen.getByRole('group', { name: 'Hosts' })).toHaveAccessibleDescription(
      'Choose at least one host to publish.',
    );
  });
});
