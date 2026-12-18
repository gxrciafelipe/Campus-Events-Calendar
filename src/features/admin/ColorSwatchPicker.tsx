import { Check } from 'lucide-react';
import { useId, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { Icon } from '../../components/ui';
import { orgColorClasses } from '../events';
import { COLOR_SWATCHES } from './organizationSchema';
import type { ColorKey } from './organizationSchema';

interface ColorSwatchPickerProps {
  value: string;
  onChange: (key: ColorKey) => void;
  error?: string;
}

/**
 * The eight organization label colors as a radio group. Every swatch shows its name, and the
 * chosen one also shows a check, so color is never the only signal. Arrow keys move the choice,
 * Home and End jump to the ends, and Tab enters and leaves the group once.
 */
export function ColorSwatchPicker({ value, onChange, error }: ColorSwatchPickerProps) {
  const labelId = useId();
  const errorId = useId();
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedIndex = COLOR_SWATCHES.findIndex((swatch) => swatch.key === value);
  // With nothing chosen, the first swatch is the tab stop.
  const tabStop = selectedIndex === -1 ? 0 : selectedIndex;

  function select(index: number) {
    const count = COLOR_SWATCHES.length;
    const swatch = COLOR_SWATCHES[((index % count) + count) % count];
    if (!swatch) return;
    onChange(swatch.key);
    refs.current[((index % count) + count) % count]?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        event.preventDefault();
        select(index + 1);
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        event.preventDefault();
        select(index - 1);
        break;
      case 'Home':
        event.preventDefault();
        select(0);
        break;
      case 'End':
        event.preventDefault();
        select(COLOR_SWATCHES.length - 1);
        break;
      default:
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <span id={labelId} className="text-secondary font-medium text-text">
        Color
      </span>
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        aria-describedby={error ? errorId : undefined}
        className="grid grid-cols-2 gap-2"
      >
        {COLOR_SWATCHES.map((swatch, index) => {
          const selected = swatch.key === value;
          return (
            <button
              key={swatch.key}
              ref={(node) => {
                refs.current[index] = node;
              }}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={index === tabStop ? 0 : -1}
              onClick={() => onChange(swatch.key)}
              onKeyDown={(event) => handleKeyDown(event, index)}
              className={[
                'inline-flex min-h-12 items-center gap-2 rounded-control border px-3 py-2 text-left text-body text-text select-none',
                selected ? 'border-primary bg-bg-subtle' : 'border-line-strong bg-bg',
              ].join(' ')}
            >
              <span
                aria-hidden="true"
                className={['h-4 w-4 shrink-0 rounded-full', orgColorClasses(swatch.key).dot].join(
                  ' ',
                )}
              />
              <span className="flex-1">{swatch.name}</span>
              {selected ? <Icon icon={Check} size={16} aria-hidden /> : null}
            </button>
          );
        })}
      </div>
      {error ? (
        <p id={errorId} className="text-secondary text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
