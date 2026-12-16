import { useState } from 'react';
import type { FormEvent } from 'react';
import { Button, Field } from '../../components/ui';
import { FALLBACK_DISPLAY_NAME, validateDisplayName } from './profileSchema';
import { useConfirmDisplayName } from './useConfirmDisplayName';

interface CompleteProfileProps {
  userId: string;
  /** The name Google gave us, as stored on the profile. */
  suggestedName: string;
}

export function CompleteProfile({ userId, suggestedName }: CompleteProfileProps) {
  const [name, setName] = useState(suggestedName === FALLBACK_DISPLAY_NAME ? '' : suggestedName);
  const [error, setError] = useState<string | null>(null);
  const confirm = useConfirmDisplayName();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = validateDisplayName(name);
    setError(message);
    if (message === null) {
      confirm.mutate({ userId, displayName: name.trim() });
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="flex max-w-prose flex-col items-start gap-6"
    >
      <div className="flex flex-col gap-2">
        <h1 className="text-title font-semibold text-balance">Confirm your display name</h1>
        <p className="text-body text-pretty">
          Other people see this name when you host an event. Google gave us the one below; change it
          if you like.
        </p>
      </div>
      <Field
        label="Display name"
        name="displayName"
        autoComplete="nickname"
        value={name}
        error={error ?? undefined}
        onChange={(event) => setName(event.target.value)}
        className="w-full"
      />
      {confirm.isError ? (
        <p role="alert" className="text-secondary text-danger">
          Couldn&apos;t save your name. Try again.
        </p>
      ) : null}
      <Button type="submit" loading={confirm.isPending}>
        Continue
      </Button>
    </form>
  );
}
