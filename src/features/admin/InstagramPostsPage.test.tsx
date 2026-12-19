import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../../test/renderWithProviders';
import type { QueryResult, SupabaseMockOptions } from '../../test/supabaseMock';
import { InstagramPostsPage } from './InstagramPostsPage';

function post(n: number, sortOrder = n - 1) {
  return { id: `post-${n}`, url: `https://www.instagram.com/p/Code${n}/`, sort_order: sortOrder };
}

function renderPage(result: QueryResult, supabase: SupabaseMockOptions = {}) {
  return renderWithProviders(<InstagramPostsPage />, {
    supabase: { initialSession: null, ...supabase, tables: { instagram_posts: result } },
  });
}

function add(address: string) {
  fireEvent.change(screen.getByLabelText('Post address'), { target: { value: address } });
  fireEvent.click(screen.getByRole('button', { name: 'Add post' }));
}

describe('InstagramPostsPage states', () => {
  it('shows a loading skeleton while the posts load', () => {
    renderPage({ data: [post(1)], error: null });
    expect(screen.getByRole('status', { name: 'Loading posts' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
  });

  it('says so when there are no posts', async () => {
    renderPage({ data: [], error: null });
    expect(await screen.findByText('No posts yet.')).toBeInTheDocument();
  });

  it('shows an error with a retry when the posts cannot be loaded', async () => {
    renderPage({ data: null, error: { message: 'boom' } });
    expect(await screen.findByText("Couldn't load the posts.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('lists the posts in order and marks the ones past the sixth as not shown', async () => {
    renderPage({ data: [1, 2, 3, 4, 5, 6, 7].map((n) => post(n)), error: null });
    const items = within(await screen.findByRole('list')).getAllByRole('listitem');
    expect(items).toHaveLength(7);
    expect(items[0]).toHaveTextContent('https://www.instagram.com/p/Code1/');
    expect(items[5]).not.toHaveTextContent('Not shown');
    expect(items[6]).toHaveTextContent('Not shown');
  });
});

describe('InstagramPostsPage adding', () => {
  it('saves the canonical address after the last place and clears the field', async () => {
    const { mock } = renderPage({ data: [post(1), post(2)], error: null });
    await screen.findByRole('list');

    add('https://instagram.com/reel/NewReel/?igsh=abc');

    await waitFor(() => {
      expect(mock.insertCalls).toEqual([
        ['instagram_posts', { url: 'https://www.instagram.com/reel/NewReel/', sort_order: 2 }],
      ]);
    });
    await waitFor(() => {
      expect(screen.getByLabelText('Post address')).toHaveValue('');
    });
  });

  it.each([
    ['nothing', '', 'Paste the address of an Instagram post or reel.'],
    ['an account', 'https://www.instagram.com/someone/', /single post or reel/],
    ['another site', 'https://example.com/p/Abc123/', 'That address is not on instagram.com.'],
    [
      'a post already listed',
      'https://www.instagram.com/p/Code1/',
      'That post is already on the list.',
    ],
  ])('refuses %s without saving', async (_name, address, message) => {
    const { mock } = renderPage({ data: [post(1)], error: null });
    await screen.findByRole('list');

    add(address);

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByLabelText('Post address')).toHaveAttribute('aria-invalid', 'true');
    expect(mock.insertCalls).toEqual([]);
  });

  it('says so when the database already has the post', async () => {
    renderPage(
      { data: [], error: null },
      { inserts: { instagram_posts: { data: null, error: { message: 'dup', code: '23505' } } } },
    );
    await screen.findByText('No posts yet.');

    add('https://www.instagram.com/p/Abc123/');

    expect(await screen.findByText('That post is already on the list.')).toBeInTheDocument();
  });
});

describe('InstagramPostsPage reordering and removing', () => {
  it('moves a post down by rewriting only the places that changed', async () => {
    const { mock } = renderPage({ data: [post(1), post(2), post(3)], error: null });
    await screen.findByRole('list');

    fireEvent.click(screen.getByRole('button', { name: 'Move post 1 down' }));

    await waitFor(() => {
      expect(mock.updateCalls).toEqual([
        ['instagram_posts', { sort_order: 0 }],
        ['instagram_posts', { sort_order: 1 }],
      ]);
    });
    expect(mock.eqCalls).toEqual([
      ['id', 'post-2'],
      ['id', 'post-1'],
    ]);
  });

  it('cannot move the first post up or the last one down', async () => {
    renderPage({ data: [post(1), post(2)], error: null });
    await screen.findByRole('list');
    expect(screen.getByRole('button', { name: 'Move post 1 up' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move post 2 down' })).toBeDisabled();
  });

  it('removes a post by its id', async () => {
    const { mock } = renderPage({ data: [post(1), post(2)], error: null });
    await screen.findByRole('list');

    fireEvent.click(screen.getByRole('button', { name: 'Remove post 2' }));

    await waitFor(() => {
      expect(mock.deleteCalls).toEqual([{ table: 'instagram_posts', filters: [['id', 'post-2']] }]);
    });
  });

  it('says so when a post cannot be removed', async () => {
    renderPage(
      { data: [post(1)], error: null },
      { deletes: { instagram_posts: { data: null, error: { message: 'no', code: '42501' } } } },
    );
    await screen.findByRole('list');

    fireEvent.click(screen.getByRole('button', { name: 'Remove post 1' }));

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't remove this post.");
  });
});
