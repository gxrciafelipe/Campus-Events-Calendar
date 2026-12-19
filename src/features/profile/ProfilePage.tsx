import { useMemo, useState } from 'react';
import { Button, ErrorState, Skeleton } from '../../components/ui';
import { useProfile, useSignOut } from '../auth';
import { NotificationSettings } from '../notifications';
import { AttendedSection } from './AttendedSection';
import { BadgesSection } from './BadgesSection';
import { DeleteAccount } from './DeleteAccount';
import { EditDisplayName } from './EditDisplayName';
import { EventListSection } from './EventListSection';
import { OrganizationsSection } from './OrganizationsSection';
import { ShowAttendedSetting } from './ShowAttendedSetting';
import {
  useAttendedEvents,
  useGoingEvents,
  useHostingEvents,
  useMyBadges,
  useMyOrganizations,
} from './queries';

/** The signed-in user's page: name, upcoming events they are going to, and, for org members, what they host. */
export function ProfilePage() {
  const [now] = useState(() => new Date());
  const profile = useProfile();
  const signOut = useSignOut();
  const going = useGoingEvents();
  const organizations = useMyOrganizations();
  const isMember = (organizations.data?.length ?? 0) > 0;
  const hosting = useHostingEvents(isMember);
  const attended = useAttendedEvents();
  const badges = useMyBadges();

  const goingIds = useMemo(() => new Set(going.data?.map((event) => event.id)), [going.data]);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
      <h1 className="text-title font-semibold text-balance">Profile</h1>

      <section aria-labelledby="display-name-heading" className="flex flex-col gap-4">
        <h2 id="display-name-heading" className="text-section font-semibold text-balance">
          Display name
        </h2>
        {profile.isError ? (
          <ErrorState
            message="Couldn't load your profile."
            onRetry={() => {
              void profile.refetch();
            }}
          />
        ) : profile.data ? (
          <EditDisplayName displayName={profile.data.display_name} />
        ) : (
          <div role="status" aria-busy="true" aria-label="Loading your name">
            <Skeleton className="h-6 w-1/3" />
          </div>
        )}
      </section>

      <EventListSection
        heading="Going"
        emptyMessage="You haven't marked any upcoming events"
        errorMessage="Couldn't load the events you're going to."
        events={going.data}
        isError={going.isError}
        onRetry={() => {
          void going.refetch();
        }}
        goingIds={goingIds}
        now={now}
      />

      <OrganizationsSection
        organizations={organizations.data}
        isError={organizations.isError}
        onRetry={() => {
          void organizations.refetch();
        }}
      />

      {isMember ? (
        <EventListSection
          heading="Hosting and created"
          emptyMessage="You aren't hosting or haven't created any upcoming events"
          errorMessage="Couldn't load the events you host or created."
          events={hosting.data}
          isError={hosting.isError}
          onRetry={() => {
            void hosting.refetch();
          }}
          goingIds={goingIds}
          now={now}
        />
      ) : null}

      <AttendedSection
        events={attended.data}
        isError={attended.isError}
        onRetry={() => {
          void attended.refetch();
        }}
        now={now}
      />

      <BadgesSection
        badges={badges.data}
        verifiedCount={attended.data?.length}
        isError={badges.isError}
        onRetry={() => {
          void badges.refetch();
        }}
      />

      {/* The profile's own error and loading states are shown under Display name above. */}
      {profile.data ? (
        <section aria-labelledby="visibility-heading" className="flex flex-col gap-4">
          <h2 id="visibility-heading" className="text-section font-semibold text-balance">
            Profile visibility
          </h2>
          <ShowAttendedSetting checked={profile.data.show_attended} />
        </section>
      ) : null}

      <section aria-labelledby="reminders-heading" className="flex flex-col gap-4">
        <h2 id="reminders-heading" className="text-section font-semibold text-balance">
          Reminders
        </h2>
        <NotificationSettings />
      </section>

      <div className="flex flex-col items-start gap-2">
        <Button variant="secondary" loading={signOut.isPending} onClick={() => signOut.mutate()}>
          Sign out
        </Button>
        {signOut.isError ? (
          <p role="alert" className="text-secondary text-danger">
            Couldn&apos;t sign you out. Try again.
          </p>
        ) : null}
      </div>

      <DeleteAccount />
    </div>
  );
}
