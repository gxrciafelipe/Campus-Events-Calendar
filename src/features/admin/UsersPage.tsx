import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Button, EmptyState, ErrorState, Field, Skeleton } from '../../components/ui';
import { MembershipEditor } from './MembershipEditor';
import { USERS_PAGE_SIZE, useAdminUsers, useOrganizations } from './queries';
import type { AdminOrganization, AdminUser } from './types';

const SEARCH_DELAY_MS = 250;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parsePage(value: string | null): number {
  const page = Number.parseInt(value ?? '', 10);
  return Number.isInteger(page) && page >= 1 ? page : 1;
}

/** The searchable list of everyone with an account. Search, organization and page live in the URL. */
export function UsersPage() {
  const [params, setParams] = useSearchParams();
  const search = params.get('q') ?? '';
  const page = parsePage(params.get('page'));
  const orgParam = params.get('org');
  const organizationId = orgParam !== null && UUID.test(orgParam) ? orgParam : null;

  const query = useAdminUsers({ search: search.trim(), organizationId, page });
  const organizations = useOrganizations();
  const [typed, setTyped] = useState(search);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Wait for a pause in typing before searching, and go back to the first page.
  useEffect(() => {
    if (typed === search) return;
    const timer = setTimeout(() => {
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          if (typed.trim() === '') next.delete('q');
          else next.set('q', typed);
          next.delete('page');
          return next;
        },
        { replace: true },
      );
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [typed, search, setParams]);

  function goToPage(target: number) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (target <= 1) next.delete('page');
      else next.set('page', String(target));
      return next;
    });
  }

  const organizationList = organizations.data ?? [];
  const filterOrganization = organizationList.find(({ id }) => id === organizationId);
  const editing = query.data?.users.find(({ id }) => id === editingId);
  const searching = search.trim() !== '';

  return (
    <section aria-labelledby="users-heading" className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h2 id="users-heading" className="text-section font-semibold text-balance">
          {organizationId === null
            ? 'Users'
            : filterOrganization
              ? `Members of ${filterOrganization.name}`
              : 'Members'}
        </h2>
        {organizationId !== null ? (
          <Link
            to="/admin/users"
            className="text-body text-primary underline underline-offset-2 self-start"
          >
            Show all users
          </Link>
        ) : null}
      </div>

      <form role="search" onSubmit={(event) => event.preventDefault()}>
        <Field
          label="Search users"
          type="search"
          autoComplete="off"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          className="md:max-w-md"
        />
      </form>

      {query.isPending ? (
        <div
          role="status"
          aria-label="Loading users"
          aria-busy="true"
          className="flex flex-col gap-4"
        >
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : query.isError ? (
        <ErrorState
          message="Couldn't load users."
          onRetry={() => {
            void query.refetch();
          }}
        />
      ) : query.data.users.length === 0 ? (
        <EmptyState
          message={
            query.data.total > 0
              ? 'There are no users on this page.'
              : searching
                ? `No users match "${search.trim()}".`
                : organizationId !== null
                  ? 'This organization has no members yet.'
                  : 'No users yet.'
          }
        />
      ) : (
        <ul
          aria-busy={query.isPlaceholderData || undefined}
          className="m-0 flex list-none flex-col gap-4 p-0"
        >
          {query.data.users.map((user) => (
            <UserRow
              key={user.id}
              user={user}
              organizations={organizationList}
              onEdit={() => setEditingId(user.id)}
            />
          ))}
        </ul>
      )}

      {query.data && query.data.total > USERS_PAGE_SIZE ? (
        <Pagination page={page} total={query.data.total} onChange={goToPage} />
      ) : null}

      {editing ? (
        <MembershipEditor
          user={editing}
          organizations={organizationList}
          onClose={() => setEditingId(null)}
        />
      ) : null}
    </section>
  );
}

interface PaginationProps {
  page: number;
  total: number;
  onChange: (page: number) => void;
}

function Pagination({ page, total, onChange }: PaginationProps) {
  const pageCount = Math.ceil(total / USERS_PAGE_SIZE);

  return (
    <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-4">
      <Button variant="secondary" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        Previous
      </Button>
      <span className="text-secondary text-text-muted tabular-nums">
        Page {page} of {pageCount}
      </span>
      <Button variant="secondary" disabled={page >= pageCount} onClick={() => onChange(page + 1)}>
        Next
      </Button>
    </nav>
  );
}

interface UserRowProps {
  user: AdminUser;
  organizations: AdminOrganization[];
  onEdit: () => void;
}

function UserRow({ user, organizations, onEdit }: UserRowProps) {
  const names = organizations
    .filter(({ id }) => user.organization_ids.includes(id))
    .map(({ name }) => name);

  return (
    <li className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-body font-medium text-balance break-words">{user.display_name}</span>
        <span className="text-secondary text-text-muted break-all">{user.email}</span>
        <span className="text-secondary text-text-muted break-words">
          {names.length > 0 ? names.join(', ') : 'No organizations'}
        </span>
      </div>
      <Button
        variant="quiet"
        aria-label={`Edit organizations for ${user.display_name}`}
        onClick={onEdit}
      >
        Organizations
      </Button>
    </li>
  );
}
