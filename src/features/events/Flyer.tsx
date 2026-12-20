import { useState } from 'react';

interface FlyerProps {
  title: string;
  src: string;
  /** Stored pixel size, so the box is reserved before the image arrives. */
  width: number;
  height: number;
}

/**
 * A full-bleed flyer. Reserves its aspect ratio, loads eagerly (it is the largest paint of the event dialog, so it must not wait for lazy-loading), shows once fully loaded (no fade: only
 * three things animate, see DESIGN.md) and hides if it cannot load.
 */
export function Flyer({ title, src, width, height }: FlyerProps) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  if (failed) return null;

  return (
    <div className="w-full bg-bg-subtle dark:bg-bg" style={{ aspectRatio: `${width} / ${height}` }}>
      <img
        src={src}
        width={width}
        height={height}
        alt={`Flyer for ${title}`}
        loading="eager"
        fetchPriority="high"
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
        className={[
          'block h-full w-full object-contain',
          loaded ? 'opacity-100' : 'opacity-0',
        ].join(' ')}
      />
    </div>
  );
}
