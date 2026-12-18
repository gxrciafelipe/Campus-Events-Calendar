import type { ComponentPropsWithRef } from 'react';
import { useId } from 'react';

type TextAreaFieldProps = Omit<ComponentPropsWithRef<'textarea'>, 'children'> & {
  /** Always visible; never replaced by a placeholder. */
  label: string;
  /** Shown under the text area and linked to it with aria-describedby. */
  error?: string;
};

/** A multi-line text box with the same label and error behavior as `Field`. */
export function TextAreaField({
  label,
  error,
  id,
  className,
  rows = 5,
  ...props
}: TextAreaFieldProps) {
  const generatedId = useId();
  const areaId = id ?? generatedId;
  const errorId = `${areaId}-error`;

  return (
    <div className={['flex flex-col gap-1', className].filter(Boolean).join(' ')}>
      <label htmlFor={areaId} className="text-secondary font-medium text-text">
        {label}
      </label>
      <textarea
        {...props}
        id={areaId}
        rows={rows}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        className={[
          'min-h-12 rounded-control border bg-bg px-3 py-2 text-body text-text disabled:cursor-not-allowed disabled:opacity-50',
          error ? 'border-danger' : 'border-line-strong',
        ].join(' ')}
      />
      {error ? (
        <p id={errorId} className="text-secondary text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
