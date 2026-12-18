import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../../test/renderWithProviders';
import { makeSession, makeUser } from '../../test/supabaseMock';
import type { SupabaseMockOptions } from '../../test/supabaseMock';
import { EditDisplayName } from './EditDisplayName';

const signedIn = makeSession(makeUser({ id: 'user-7' }));

async function openEditor(supabase: SupabaseMockOptions = { initialSession: signedIn }) {
  const view = renderWithProviders(<EditDisplayName displayName="Ada" />, { supabase });
  fireEvent.click(await screen.findByRole('button', { name: 'Edit name' }));
  return view;
}

function type(value: string) {
  fireEvent.change(screen.getByLabelText('Display name'), { target: { value } });
}

describe('EditDisplayName', () => {
  it('shows the saved name and no form until Edit name is pressed', () => {
    renderWithProviders(<EditDisplayName displayName="Ada" />, {
      supabase: { initialSession: signedIn },
    });

    expect(screen.getByText('Ada')).toBeInTheDocument();
    expect(screen.queryByLabelText('Display name')).not.toBeInTheDocument();
  });

  it.each([
    ['one character', 'A', 'Use at least 2 characters.'],
    ['only spaces', '   ', 'Use at least 2 characters.'],
    ['41 characters', 'a'.repeat(41), 'Use 40 characters or fewer.'],
    ['a tab', 'Ada\tLovelace', 'Remove line breaks and tabs.'],
  ])('rejects %s without saving', async (_label, value, message) => {
    const { mock } = await openEditor();

    type(value);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByLabelText('Display name')).toHaveAccessibleDescription(message);
    expect(mock.updateCalls).toEqual([]);
  });

  it('accepts the shortest and longest allowed names', async () => {
    const { mock } = await openEditor();

    type('Al');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mock.updateCalls).toHaveLength(1));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit name' }));

    type('b'.repeat(40));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mock.updateCalls).toHaveLength(2));
  });

  it('saves the trimmed name for the signed-in user and closes the form', async () => {
    const { mock } = await openEditor();

    type('  Ada L.  ');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('button', { name: 'Edit name' })).toBeInTheDocument();
    expect(mock.updateCalls).toEqual([['profiles', { display_name: 'Ada L.' }]]);
    expect(mock.eqCalls).toContainEqual(['id', 'user-7']);
  });

  it('closes without writing when the name did not change', async () => {
    const { mock } = await openEditor();

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('button', { name: 'Edit name' })).toBeInTheDocument();
    expect(mock.updateCalls).toEqual([]);
  });

  it('keeps the form open and says so when saving fails', async () => {
    await openEditor({
      initialSession: signedIn,
      updates: { profiles: { data: null, error: { message: 'boom' } } },
    });

    type('Grace');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save your name");
    expect(screen.getByLabelText('Display name')).toHaveValue('Grace');
  });

  it('discards the edit on Cancel', async () => {
    const { mock } = await openEditor();

    type('Grace');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.getByText('Ada')).toBeInTheDocument();
    expect(mock.updateCalls).toEqual([]);
  });
});
