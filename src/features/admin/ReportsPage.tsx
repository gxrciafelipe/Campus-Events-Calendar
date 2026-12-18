import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { Button, EmptyState, ErrorState, Skeleton } from '../../components/ui';
import { formatLongDate, formatTimeRange } from '../../lib/dates';
import { OrgLabel } from '../events';
import { useOpenReports, useResolveReport } from './queries';
import type { AdminReport } from './types';

/** The open reports about events, oldest first. Resolving one takes it off the list. */
export function ReportsPage() {
  const query = useOpenReports();
  const resolve = useResolveReport();
  const [failedId, setFailedId] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const pendingId = resolve.isPending ? resolve.variables.id : null;

  function handleResolve(id: string) {
    setFailedId(null);
    resolve.mutate(
      { id },
      {
        // The row and its button go away: keep focus on the page instead of losing it.
        onSuccess: () => headingRef.current?.focus(),
        onError: () => setFailedId(id),
      },
    );
  }

  return (
    <section aria-labelledby="reports-heading" className="flex flex-col gap-6">
      <h2
        id="reports-heading"
        ref={headingRef}
        tabIndex={-1}
        className="text-section font-semibold outline-none"
      >
        Reports
      </h2>

      {query.isPending ? (
        <div
          role="status"
          aria-label="Loading reports"
          aria-busy="true"
          className="flex flex-col gap-6"
        >
          {[0, 1, 2].map((row) => (
            <div key={row} className="flex flex-col gap-1">
              <Skeleton className="h-6 w-1/2" />
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-12 w-full" />
            </div>
          ))}
        </div>
      ) : query.isError ? (
        <ErrorState
          message="Couldn't load reports."
          onRetry={() => {
            void query.refetch();
          }}
        />
      ) : query.data.length === 0 ? (
        <EmptyState message="No open reports." />
      ) : (
        <ul className="m-0 flex list-none flex-col gap-8 p-0">
          {query.data.map((report) => (
            <ReportRow
              key={report.id}
              report={report}
              resolving={pendingId === report.id}
              failed={failedId === report.id}
              onResolve={() => handleResolve(report.id)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

interface ReportRowProps {
  report: AdminReport;
  resolving: boolean;
  failed: boolean;
  onResolve: () => void;
}

function ReportRow({ report, resolving, failed, onResolve }: ReportRowProps) {
  const { event } = report;
  const start = new Date(event.starts_at);
  const end = new Date(event.ends_at);
  const reporterName = report.reporter?.display_name ?? 'a deleted account';

  return (
    <li className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-col gap-1">
          <Link
            to={`/admin/events/${event.id}`}
            className="self-start text-body font-medium text-primary text-balance break-words underline underline-offset-2"
          >
            {event.title}
          </Link>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <OrgLabel organization={event.organization} />
            <span className="text-secondary text-text-muted tabular-nums">
              {formatLongDate(start)}, {formatTimeRange(start, end)}
            </span>
          </div>
        </div>
        <p className="m-0 whitespace-pre-wrap break-words text-body text-pretty">{report.reason}</p>
        <p className="m-0 text-secondary text-text-muted">
          Reported by {reporterName} on{' '}
          <time dateTime={report.created_at} className="tabular-nums">
            {formatLongDate(new Date(report.created_at))}
          </time>
        </p>
        {failed ? (
          <p role="alert" className="m-0 text-secondary text-danger">
            Couldn&apos;t mark this report resolved. Try again.
          </p>
        ) : null}
      </div>
      <Button
        variant="secondary"
        className="shrink-0 self-start"
        loading={resolving}
        aria-label={`Mark the report by ${reporterName} about ${event.title} resolved`}
        onClick={onResolve}
      >
        Mark resolved
      </Button>
    </li>
  );
}
