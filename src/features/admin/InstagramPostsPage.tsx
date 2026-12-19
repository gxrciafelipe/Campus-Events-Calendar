import { ArrowDown, ArrowUp } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { Button, EmptyState, ErrorState, Field, Skeleton } from '../../components/ui';
import { INSTAGRAM_POSTS_SHOWN, parseInstagramPostUrl, useInstagramPosts } from '../instagram';
import type { InstagramPost } from '../instagram';
import { useAddInstagramPost, useRemoveInstagramPost, useReorderInstagramPosts } from './queries';

/** The Instagram posts the About page can show: add by address, reorder, remove. */
export function InstagramPostsPage() {
  const query = useInstagramPosts();
  const add = useAddInstagramPost();
  const remove = useRemoveInstagramPost();
  const reorder = useReorderInstagramPosts();
  const [address, setAddress] = useState('');
  const [addressError, setAddressError] = useState<string | undefined>();
  const [listError, setListError] = useState<string | null>(null);

  const posts = query.data ?? [];

  function handleAdd(event: FormEvent) {
    event.preventDefault();
    const parsed = parseInstagramPostUrl(address);
    if (!parsed.ok) {
      setAddressError(parsed.message);
      return;
    }
    if (posts.some((post) => post.url === parsed.url)) {
      setAddressError('That post is already on the list.');
      return;
    }
    setAddressError(undefined);
    const last = posts[posts.length - 1];
    add.mutate(
      { url: parsed.url, sortOrder: last ? last.sort_order + 1 : 0 },
      {
        onSuccess: () => {
          setAddress('');
        },
        onError: (error) => {
          setAddressError(
            error.kind === 'duplicate-name'
              ? 'That post is already on the list.'
              : "Couldn't add this post. Try again.",
          );
        },
      },
    );
  }

  function handleMove(index: number, direction: -1 | 1) {
    setListError(null);
    const next = [...posts];
    const [moved] = next.splice(index, 1);
    if (!moved) return;
    next.splice(index + direction, 0, moved);
    // Places are renumbered 0, 1, 2…, so the order is clear whatever it was before.
    const places = next
      .map((post, place) => ({ id: post.id, sortOrder: place, changed: post.sort_order !== place }))
      .filter((place) => place.changed)
      .map(({ id, sortOrder }) => ({ id, sortOrder }));
    reorder.mutate(places, {
      onError: () => {
        setListError("Couldn't change the order. Try again.");
      },
    });
  }

  function handleRemove(post: InstagramPost) {
    setListError(null);
    remove.mutate(
      { id: post.id },
      {
        onError: () => {
          setListError("Couldn't remove this post. Try again.");
        },
      },
    );
  }

  const busy = reorder.isPending || remove.isPending;

  return (
    <section aria-labelledby="instagram-heading" className="flex flex-col gap-6">
      <h2 id="instagram-heading" className="text-section font-semibold">
        Instagram posts
      </h2>
      <p className="m-0 max-w-prose text-body text-pretty">
        Paste the address of a public Instagram post or reel. The About page shows the first{' '}
        {INSTAGRAM_POSTS_SHOWN}, and only after a visitor taps &quot;Show posts&quot;.
      </p>

      <form noValidate onSubmit={handleAdd} className="flex max-w-prose flex-col items-start gap-4">
        <Field
          label="Post address"
          type="url"
          inputMode="url"
          autoComplete="off"
          placeholder="https://www.instagram.com/p/…"
          className="w-full"
          value={address}
          error={addressError}
          onChange={(event) => {
            setAddress(event.target.value);
          }}
        />
        <Button type="submit" loading={add.isPending}>
          Add post
        </Button>
      </form>

      {query.isPending ? (
        <div
          role="status"
          aria-label="Loading posts"
          aria-busy="true"
          className="flex flex-col gap-4"
        >
          {[0, 1, 2].map((row) => (
            <Skeleton key={row} className="h-12 w-full" />
          ))}
        </div>
      ) : query.isError ? (
        <ErrorState
          message="Couldn't load the posts."
          onRetry={() => {
            void query.refetch();
          }}
        />
      ) : posts.length === 0 ? (
        <EmptyState message="No posts yet." />
      ) : (
        <div className="flex flex-col gap-2">
          {listError ? (
            <p role="alert" className="m-0 text-secondary text-danger">
              {listError}
            </p>
          ) : null}
          <ol className="m-0 flex list-none flex-col gap-4 p-0">
            {posts.map((post, index) => (
              <li
                key={post.id}
                className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between"
              >
                <div className="flex min-w-0 flex-col gap-1">
                  <a
                    href={post.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-body break-all text-primary underline underline-offset-2"
                  >
                    {post.url}
                  </a>
                  {index >= INSTAGRAM_POSTS_SHOWN ? (
                    <span className="text-secondary text-text-muted">
                      Not shown: past the first {INSTAGRAM_POSTS_SHOWN}
                    </span>
                  ) : null}
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <Button
                    variant="quiet"
                    icon={ArrowUp}
                    disabled={index === 0 || busy}
                    aria-label={`Move post ${index + 1} up`}
                    onClick={() => {
                      handleMove(index, -1);
                    }}
                  >
                    Up
                  </Button>
                  <Button
                    variant="quiet"
                    icon={ArrowDown}
                    disabled={index === posts.length - 1 || busy}
                    aria-label={`Move post ${index + 1} down`}
                    onClick={() => {
                      handleMove(index, 1);
                    }}
                  >
                    Down
                  </Button>
                  <Button
                    variant="danger"
                    disabled={busy}
                    aria-label={`Remove post ${index + 1}`}
                    onClick={() => {
                      handleRemove(post);
                    }}
                  >
                    Remove
                  </Button>
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
