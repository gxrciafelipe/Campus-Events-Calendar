import { Navigate, NavLink, Outlet, useParams } from 'react-router';
import { useAccessibleOrganizations } from './queries';

const LINK_CLASS =
  'inline-flex min-h-12 items-center rounded-control px-3 text-body text-primary underline-offset-2 hover:underline aria-[current=page]:bg-bg-subtle aria-[current=page]:font-medium';

/** The member area's frame: a page title, a switcher between the user's organizations, and the page. */
export function OrgsLayout() {
  const { orgId } = useParams();
  const memberships = useAccessibleOrganizations();
  const organizations = memberships.data ?? [];
  const first = organizations[0];

  // `/orgs` alone opens the first organization.
  if (orgId === undefined) {
    return first ? <Navigate to={`/orgs/${first.id}/events`} replace /> : null;
  }

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-title font-semibold">My organizations</h1>
      {organizations.length > 1 ? (
        <nav aria-label="Your organizations" className="flex flex-wrap gap-2">
          {organizations.map((organization) => (
            <NavLink
              key={organization.id}
              to={`/orgs/${organization.id}/events`}
              className={LINK_CLASS}
            >
              {organization.name}
            </NavLink>
          ))}
        </nav>
      ) : null}
      <Outlet />
    </div>
  );
}
