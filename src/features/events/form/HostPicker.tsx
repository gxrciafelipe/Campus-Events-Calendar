import { ErrorState, Skeleton } from '../../../components/ui';
import type { EventHost } from '../types';
import { useOrganizationMembers } from './queries';

interface HostPickerProps {
  /** Whose members to offer. Empty until an organization is chosen. */
  organizationId: string;
  /** User ids of the chosen hosts. */
  selected: string[];
  onChange: (userIds: string[]) => void;
  /**
   * Hosts the event already has. One who has left the organization is still listed, so saving
   * does not drop them without the admin seeing it.
   */
  current?: EventHost[];
  error?: string;
}

interface Choice {
  userId: string;
  name: string;
  former: boolean;
}

/** Checkboxes for the people who may host: only members of the chosen organization. */
export function HostPicker({
  organizationId,
  selected,
  onChange,
  current = [],
  error,
}: HostPickerProps) {
  const members = useOrganizationMembers(organizationId);
  const errorId = 'host-picker-error';

  let body;
  if (organizationId === '') {
    body = <p className="text-body text-text-muted">Choose an organization to pick hosts.</p>;
  } else if (members.isPending) {
    body = (
      <div
        role="status"
        aria-label="Loading members"
        aria-busy="true"
        className="flex flex-col gap-2"
      >
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    );
  } else if (members.isError) {
    body = (
      <ErrorState
        message="Couldn't load members."
        onRetry={() => {
          void members.refetch();
        }}
      />
    );
  } else {
    const memberIds = new Set(members.data.map((member) => member.user_id));
    const choices: Choice[] = [
      ...members.data.map((member) => ({
        userId: member.user_id,
        name: member.display_name,
        former: false,
      })),
      ...current
        .filter((host) => !memberIds.has(host.user_id))
        .map((host) => ({ userId: host.user_id, name: host.display_name, former: true })),
    ];

    body =
      choices.length === 0 ? (
        <p className="text-body text-text-muted">
          This organization has no members yet. Add some on the Users page.
        </p>
      ) : (
        <div className="flex flex-col gap-1">
          {choices.map((choice) => (
            <label
              key={choice.userId}
              className="flex min-h-12 items-center gap-3 text-body break-words"
            >
              <input
                type="checkbox"
                className="size-5 shrink-0 accent-primary"
                checked={selected.includes(choice.userId)}
                onChange={(event) =>
                  onChange(
                    event.target.checked
                      ? [...selected, choice.userId]
                      : selected.filter((id) => id !== choice.userId),
                  )
                }
              />
              <span>{choice.former ? `${choice.name} (no longer a member)` : choice.name}</span>
            </label>
          ))}
        </div>
      );
  }

  return (
    <fieldset
      aria-describedby={error ? errorId : undefined}
      aria-invalid={error ? true : undefined}
      className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0"
    >
      <legend className="mb-1 text-secondary font-medium text-text">Hosts</legend>
      {body}
      {error ? (
        <p id={errorId} className="text-secondary text-danger">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
