import { useEffect, useState } from 'react';
import { Button, ErrorState, Skeleton } from '../../components/ui';
import { INSTAGRAM_POSTS_SHOWN } from './postUrl';
import { useInstagramPosts } from './queries';

const EMBED_SCRIPT_ID = 'instagram-embed-script';
const EMBED_SCRIPT_SRC = 'https://www.instagram.com/embed.js';

declare global {
  interface Window {
    instgrm?: { Embeds: { process: () => void } };
  }
}

/**
 * Loads Instagram's embed script once the person asks for it, and asks it to turn the posts on the
 * page into embeds. Returns true if the script could not be loaded.
 */
function useEmbedScript(active: boolean): boolean {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!active) return;
    const existing = document.getElementById(EMBED_SCRIPT_ID);
    if (existing) {
      window.instgrm?.Embeds.process();
      return;
    }
    const script = document.createElement('script');
    script.id = EMBED_SCRIPT_ID;
    script.src = EMBED_SCRIPT_SRC;
    script.async = true;
    script.onload = () => {
      window.instgrm?.Embeds.process();
    };
    script.onerror = () => {
      script.remove();
      setFailed(true);
    };
    document.body.append(script);
  }, [active]);

  return active && failed;
}

/**
 * The posts the admin picked. They are plain links until the person taps "Show posts"; only then
 * does the page ask Instagram for anything. If an embed does not load, its link stays.
 */
export function PostEmbeds() {
  const query = useInstagramPosts();
  const [shown, setShown] = useState(false);
  const failed = useEmbedScript(shown);

  if (query.isPending) {
    return (
      <div
        role="status"
        aria-label="Loading posts"
        aria-busy="true"
        className="flex flex-col gap-2"
      >
        <Skeleton className="h-6 w-1/2" />
        <Skeleton className="h-12 w-full" />
      </div>
    );
  }
  if (query.isError) {
    return (
      <ErrorState
        message="Couldn't load the posts."
        onRetry={() => {
          void query.refetch();
        }}
      />
    );
  }

  const posts = query.data.slice(0, INSTAGRAM_POSTS_SHOWN);
  // Nothing picked yet: the account links above are all there is to show.
  if (posts.length === 0) return null;

  return (
    <div className="flex flex-col gap-4">
      <h3 className="text-body font-semibold">Recent posts</h3>
      {shown ? null : (
        <div className="flex flex-col items-start gap-2">
          <p className="text-body text-pretty">
            Showing the posts loads Instagram&apos;s own code, and Instagram can then see your
            visit.
          </p>
          <Button
            variant="secondary"
            onClick={() => {
              setShown(true);
            }}
          >
            Show posts
          </Button>
        </div>
      )}
      {failed ? (
        <p role="alert" className="m-0 text-secondary text-danger">
          Couldn&apos;t load the posts from Instagram. The links still work.
        </p>
      ) : null}
      <ul className="m-0 flex list-none flex-col gap-4 p-0">
        {posts.map((post, index) => {
          const link = (
            <a
              href={post.url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-body text-primary underline underline-offset-2"
            >
              {`View post ${index + 1} on Instagram`}
            </a>
          );
          return (
            <li key={post.id}>
              {shown ? (
                <blockquote
                  className="instagram-media m-0 w-full"
                  data-instgrm-permalink={post.url}
                  data-instgrm-version="14"
                >
                  {link}
                </blockquote>
              ) : (
                link
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
