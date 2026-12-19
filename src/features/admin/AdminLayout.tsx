import { NavLink, Outlet } from 'react-router';
import { useOpenReportCount } from './queries';

const LINK_CLASS =
  'inline-flex min-h-12 items-center rounded-control px-3 text-body text-primary underline-offset-2 hover:underline aria-[current=page]:bg-bg-subtle aria-[current=page]:font-medium';

/** The admin area's frame: a page title, section links, and the section itself. */
export function AdminLayout() {
  const openReports = useOpenReportCount();
  const openCount = openReports.data ?? 0;

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-title font-semibold">Admin</h1>
      <nav aria-label="Admin sections" className="flex flex-wrap gap-2">
        <NavLink to="/admin/organizations" className={LINK_CLASS}>
          Organizations
        </NavLink>
        <NavLink to="/admin/users" className={LINK_CLASS}>
          Users
        </NavLink>
        <NavLink to="/admin/events" className={LINK_CLASS}>
          Events
        </NavLink>
        <NavLink to="/admin/reports" className={LINK_CLASS}>
          {/* While loading, on error and at zero, just the name: the page itself says the rest. */}
          {openCount > 0 ? (
            <span>
              Reports <span className="tabular-nums">({openCount} open)</span>
            </span>
          ) : (
            'Reports'
          )}
        </NavLink>
        <NavLink to="/admin/instagram" className={LINK_CLASS}>
          Instagram
        </NavLink>
      </nav>
      <Outlet />
    </div>
  );
}
