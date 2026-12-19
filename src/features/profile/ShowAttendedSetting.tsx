import { useId } from 'react';
import { useUpdateShowAttended } from './queries';

interface ShowAttendedSettingProps {
  /** The setting as saved, or as just changed while the save is on its way. */
  checked: boolean;
}

/**
 * "Show my attended events on my profile". Off by default. The box moves at once and moves back,
 * with a message, if the save fails.
 */
export function ShowAttendedSetting({ checked }: ShowAttendedSettingProps) {
  const update = useUpdateShowAttended();
  const descriptionId = useId();

  return (
    <div className="flex flex-col gap-1">
      <label className="flex min-h-12 items-center gap-3 text-body">
        <input
          type="checkbox"
          className="size-4 shrink-0 accent-primary"
          checked={checked}
          aria-describedby={descriptionId}
          onChange={(event) => {
            // One save at a time, so the last box state is the one stored.
            if (update.isPending) return;
            update.mutate(event.target.checked);
          }}
        />
        <span>Show my attended events on my profile</span>
      </label>
      <p id={descriptionId} className="text-secondary text-text-muted text-pretty">
        When this is on, anyone signed in who opens your profile sees the events you attended and
        your badges.
      </p>
      {update.isError ? (
        <p role="alert" className="text-secondary text-danger">
          Couldn&apos;t save. Try again.
        </p>
      ) : null}
    </div>
  );
}
