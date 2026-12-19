import { Link, useParams } from 'react-router';
import { ErrorState, Skeleton } from '../../components/ui';
import { PersonAttendedSection } from './PersonAttendedSection';
import { PersonBadgesSection } from './PersonBadgesSection';
import { usePerson, usePersonAttended, usePersonBadges } from './queries';
import type { Person } from './queries';

const PAGE = 'mx-auto flex w-full max-w-3xl flex-col gap-8';

/**
 * Another person's profile, for signed-in users: their name, then their attended events and badges
 * if they show them. Never their email or RSVPs, which the database does not hand out.
 */
export function PersonPage() {
  const { id = '' } = useParams();
  const person = usePerson(id);

  if (person.isError) {
    return (
      <div className={PAGE}>
        <h1 className="text-title font-semibold text-balance">Profile</h1>
        <ErrorState
          message="Couldn't load this profile."
          onRetry={() => {
            void person.refetch();
          }}
        />
      </div>
    );
  }

  if (person.data === undefined) {
    return (
      <div role="status" aria-busy="true" aria-label="Loading profile" className={PAGE}>
        <Skeleton className="h-8 w-1/3" />
        <Skeleton className="h-12 w-full" />
      </div>
    );
  }

  if (person.data === null) {
    return (
      <div className="flex flex-col items-start gap-4">
        <h1 className="text-title font-semibold text-balance">Profile not found</h1>
        <p className="max-w-prose text-body text-pretty">
          This person doesn&apos;t have an account here, or the link is mistyped.
        </p>
        <Link to="/" className="inline-flex min-h-12 items-center text-primary underline">
          Back to the calendar
        </Link>
      </div>
    );
  }

  return <PersonProfile person={person.data} />;
}

function PersonProfile({ person }: { person: Person }) {
  const name = person.display_name;
  const attended = usePersonAttended(person.id, person.show_attended);
  const badges = usePersonBadges(person.id, person.show_attended);

  return (
    <div className={PAGE}>
      <h1 className="text-title font-semibold text-balance break-words">{name}</h1>
      {person.show_attended ? (
        <>
          <PersonAttendedSection
            name={name}
            events={attended.data}
            isError={attended.isError}
            onRetry={() => {
              void attended.refetch();
            }}
          />
          <PersonBadgesSection
            name={name}
            badges={badges.data}
            isError={badges.isError}
            onRetry={() => {
              void badges.refetch();
            }}
          />
        </>
      ) : (
        <p className="text-body text-text-muted text-pretty">
          {name} does not show attended events
        </p>
      )}
    </div>
  );
}
