import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { renderWithProviders } from '../../test/renderWithProviders';
import type { QueryResult } from '../../test/supabaseMock';
import { PostEmbeds } from './PostEmbeds';

function posts(count: number): QueryResult {
  return {
    data: Array.from({ length: count }, (_, index) => ({
      id: `post-${index + 1}`,
      url: `https://www.instagram.com/p/Code${index + 1}/`,
      sort_order: index,
    })),
    error: null,
  };
}

function renderEmbeds(result: QueryResult) {
  return renderWithProviders(<PostEmbeds />, {
    supabase: { initialSession: null, tables: { instagram_posts: result } },
  });
}

const embedScript = () => document.querySelector('script[src*="instagram.com"]');

afterEach(() => {
  document.getElementById('instagram-embed-script')?.remove();
});

describe('PostEmbeds', () => {
  it('shows plain links and loads nothing from Instagram until "Show posts" is tapped', async () => {
    renderEmbeds(posts(2));

    const links = await screen.findAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      'https://www.instagram.com/p/Code1/',
      'https://www.instagram.com/p/Code2/',
    ]);
    links.forEach((link) => {
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    });
    expect(embedScript()).toBeNull();
    expect(document.querySelector('blockquote.instagram-media')).toBeNull();
  });

  it("loads Instagram's script and renders the embeds after the tap, keeping each link", async () => {
    renderEmbeds(posts(2));

    fireEvent.click(await screen.findByRole('button', { name: 'Show posts' }));

    expect(embedScript()).toHaveAttribute('src', 'https://www.instagram.com/embed.js');
    const embeds = document.querySelectorAll('blockquote.instagram-media');
    expect([...embeds].map((embed) => embed.getAttribute('data-instgrm-permalink'))).toEqual([
      'https://www.instagram.com/p/Code1/',
      'https://www.instagram.com/p/Code2/',
    ]);
    expect(within(embeds[0] as HTMLElement).getByRole('link')).toHaveAttribute(
      'href',
      'https://www.instagram.com/p/Code1/',
    );
    expect(screen.queryByRole('button', { name: 'Show posts' })).not.toBeInTheDocument();
  });

  it("keeps the links and says so when Instagram's script does not load", async () => {
    renderEmbeds(posts(1));

    fireEvent.click(await screen.findByRole('button', { name: 'Show posts' }));
    const script = embedScript();
    if (!script) throw new Error('The script was not added');
    fireEvent.error(script);

    expect(await screen.findByRole('alert')).toHaveTextContent(/links still work/);
    expect(screen.getByRole('link')).toHaveAttribute('href', 'https://www.instagram.com/p/Code1/');
  });

  it('shows at most six posts', async () => {
    renderEmbeds(posts(8));
    expect(await screen.findAllByRole('link')).toHaveLength(6);
  });

  it('renders nothing when there are no posts', async () => {
    const { container } = renderEmbeds(posts(0));
    await waitFor(() => {
      expect(container).toBeEmptyDOMElement();
    });
  });

  it('shows an error with a retry when the posts cannot be loaded', async () => {
    renderEmbeds({ data: null, error: { message: 'boom' } });
    expect(await screen.findByText("Couldn't load the posts.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(embedScript()).toBeNull();
  });
});
