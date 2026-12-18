import { useState } from 'react';
import type { FormEvent } from 'react';
import { Button, Field } from '../../components/ui';
import { validateDisplayName } from '../auth';
import { useUpdateDisplayName } from './queries';

interface EditDisplayNameProps {
  /** The name as saved now. */
  displayName: string;
}

/** The saved display name with an Edit button; editing swaps it for a one-field form. */
export function EditDisplayName({ displayName }: EditDisplayNameProps) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(displayName);
  const [error, setError] = useState<string | null>(null);
  const update = useUpdateDisplayName();

  function startEditing() {
    setName(displayName);
    setError(null);
    update.reset();
    setEditing(true);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = validateDisplayName(name);
    setError(message);
    if (message !== null) return;
    if (name.trim() === displayName) {
      setEditing(false);
      return;
    }
    update.mutate(name.trim(), { onSuccess: () => setEditing(false) });
  }

  if (!editing) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-body">{displayName}</p>
        <Button variant="secondary" onClick={startEditing}>
          Edit name
        </Button>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="flex max-w-prose flex-col items-start gap-4"
    >
      <Field
        label="Display name"
        name="displayName"
        autoComplete="nickname"
        value={name}
        error={error ?? undefined}
        onChange={(event) => setName(event.target.value)}
        className="w-full"
      />
      {update.isError ? (
        <p role="alert" className="text-secondary text-danger">
          Couldn&apos;t save your name. Try again.
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" loading={update.isPending}>
          Save
        </Button>
        <Button variant="quiet" disabled={update.isPending} onClick={() => setEditing(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
