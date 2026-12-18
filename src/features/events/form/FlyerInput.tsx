import { useEffect, useId, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { Button } from '../../../components/ui';
import { FlyerImageError, compressFlyer, formatBytes } from '../../../lib/image/compress';
import { useFlyerUrl } from '../queries';
import type { FlyerChange } from './flyerChange';

/** The flyer an event has now. */
export interface SavedFlyer {
  path: string;
  width: number;
  height: number;
}

interface FlyerInputProps {
  /** The flyer the event has in the database; null for a new event or one without. */
  saved: SavedFlyer | null;
  /** What the form will do with the flyer when it is saved. */
  change: FlyerChange;
  /** The form is saving, and the new image is on its way up. */
  uploading?: boolean;
  disabled?: boolean;
  onChange: (change: FlyerChange) => void;
}

// At most half the screen tall, so the buttons under the preview stay in reach.
const PICTURE = 'block h-auto max-h-[50dvh] w-auto max-w-full rounded-control bg-bg-subtle';

function releasePreview(change: FlyerChange) {
  if (change.kind === 'replace') URL.revokeObjectURL(change.previewUrl);
}

function errorMessage(error: unknown): string {
  if (error instanceof FlyerImageError) return error.message;
  return "Couldn't prepare this image. Try another one.";
}

/**
 * Picks, compresses and previews the event's flyer. Nothing is uploaded here: the chosen image is
 * handed to the form, which uploads it once the event has been saved.
 */
export function FlyerInput({
  saved,
  change,
  uploading = false,
  disabled = false,
  onChange,
}: FlyerInputProps) {
  const headingId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(change);
  const mounted = useRef(false);
  const savedUrl = useFlyerUrl(saved?.path ?? null);

  useEffect(() => {
    latest.current = change;
  }, [change]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      releasePreview(latest.current);
    };
  }, []);

  const compressing = progress !== null;
  const busy = compressing || uploading || disabled;

  async function pick(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const file = input.files?.[0];
    // Cleared so that picking the same file again still counts as a change.
    input.value = '';
    if (!file) return;

    setError(null);
    setProgress({ done: 0, total: 1 });
    try {
      const result = await compressFlyer(file, {
        onProgress: (done, total) => {
          if (mounted.current) setProgress({ done, total });
        },
      });
      if (!mounted.current) return;
      releasePreview(latest.current);
      onChange({
        kind: 'replace',
        blob: result.blob,
        width: result.width,
        height: result.height,
        previewUrl: URL.createObjectURL(result.blob),
      });
    } catch (failure) {
      if (mounted.current) setError(errorMessage(failure));
    } finally {
      if (mounted.current) setProgress(null);
    }
  }

  function remove() {
    releasePreview(change);
    // Without a saved flyer there is nothing to take off: dropping the new image is enough.
    onChange(saved ? { kind: 'remove' } : { kind: 'keep' });
  }

  const hasPicture = change.kind === 'replace' || (change.kind === 'keep' && saved !== null);

  return (
    <div role="group" aria-labelledby={headingId} className="flex flex-col gap-2">
      <span id={headingId} className="text-secondary font-medium text-text">
        Flyer
      </span>

      {change.kind === 'replace' ? (
        <>
          <img
            src={change.previewUrl}
            width={change.width}
            height={change.height}
            alt="Preview of the new flyer"
            decoding="async"
            className={PICTURE}
          />
          <p className="m-0 text-secondary text-text-muted tabular-nums">
            {change.width} × {change.height} px, WebP, {formatBytes(change.blob.size)}
          </p>
        </>
      ) : null}

      {change.kind === 'keep' && saved ? (
        <>
          {savedUrl ? (
            <img
              src={savedUrl}
              width={saved.width}
              height={saved.height}
              alt="Current flyer"
              loading="lazy"
              decoding="async"
              className={PICTURE}
            />
          ) : null}
          <p className="m-0 text-secondary text-text-muted tabular-nums">
            {saved.width} × {saved.height} px
          </p>
        </>
      ) : null}

      {change.kind === 'remove' ? (
        <p className="m-0 text-body text-text-muted text-pretty">
          The flyer will be removed when you save.
        </p>
      ) : null}

      {change.kind === 'keep' && saved === null ? (
        <p className="m-0 text-secondary text-text-muted">JPEG, PNG or WebP, up to 15 MB.</p>
      ) : null}

      {compressing ? (
        <div role="status" className="flex flex-col gap-1">
          <label htmlFor={`${headingId}-progress`} className="text-secondary text-text-muted">
            Preparing image…
          </label>
          <progress
            id={`${headingId}-progress`}
            value={progress.done}
            max={progress.total}
            className="w-full"
          />
        </div>
      ) : null}
      {uploading ? (
        <p role="status" className="m-0 text-secondary text-text-muted">
          Uploading flyer…
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="m-0 text-secondary text-danger text-pretty">
          {error}
        </p>
      ) : null}

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        aria-label="Flyer image"
        tabIndex={-1}
        className="sr-only"
        disabled={busy}
        onChange={(event) => void pick(event)}
      />
      <div className="flex flex-wrap gap-2">
        {change.kind === 'remove' ? (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              onChange({ kind: 'keep' });
            }}
          >
            Keep flyer
          </Button>
        ) : null}
        <Button variant="secondary" disabled={busy} onClick={() => inputRef.current?.click()}>
          {hasPicture ? 'Replace image' : 'Choose image'}
        </Button>
        {hasPicture ? (
          <Button variant="quiet" disabled={busy} onClick={remove}>
            Remove flyer
          </Button>
        ) : null}
      </div>
    </div>
  );
}
