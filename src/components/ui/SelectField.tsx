import type { ComponentPropsWithRef } from 'react';
import { useId } from 'react';

type SelectFieldProps = ComponentPropsWithRef<'select'> & {
  /** Always visible; never replaced by a placeholder option. */
  label: string;
  /** Shown under the select and linked to it with aria-describedby. */
  error?: string;
};

/** A native select with the same label and error behavior as `Field`. Pass `<option>`s as children. */
export function SelectField({ label, error, id, className, children, ...props }: SelectFieldProps) {
  const generatedId = useId();
  const selectId = id ?? generatedId;
  const errorId = `${selectId}-error`;

  return (
    <div className={['flex flex-col gap-1', className].filter(Boolean).join(' ')}>
      <label htmlFor={selectId} className="text-secondary font-medium text-text">
        {label}
      </label>
      <select
        {...props}
        id={selectId}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        className={[
          'min-h-12 rounded-control border bg-bg px-3 py-2 text-body text-text disabled:cursor-not-allowed disabled:opacity-50',
          error ? 'border-danger' : 'border-line-strong',
        ].join(' ')}
      >
        {children}
      </select>
      {error ? (
        <p id={errorId} className="text-secondary text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
