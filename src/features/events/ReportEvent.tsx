import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Button, TextAreaField } from '../../components/ui';
import { useSession } from '../auth';
import { validateReportReason } from './reportReason';
import { useReportEvent } from './useReportEvent';
import type { ReportOutcome } from './useReportEvent';

interface ReportEventProps {
  eventId: string;
}

type Step = 'closed' | 'open' | ReportOutcome;

const CONFIRMATION: Record<ReportOutcome, string> = {
  sent: 'Report sent',
  'already-reported': "You've already reported this event. The admin will review it.",
};

/**
 * The quiet "Report" action at the bottom of the event dialog. It opens a short form in place and
 * confirms in place. Only signed-in people can report, so it is absent for visitors.
 */
export function ReportEvent({ eventId }: ReportEventProps) {
  const session = useSession();
  const report = useReportEvent(eventId);
  const [step, setStep] = useState<Step>('closed');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | undefined>(undefined);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  const confirmationRef = useRef<HTMLParagraphElement>(null);
  // Focus follows the step only after the person changed it, never on first render.
  const moved = useRef(false);

  useEffect(() => {
    if (!moved.current) return;
    if (step === 'open') reasonRef.current?.focus();
    else if (step === 'closed') openerRef.current?.focus();
    else confirmationRef.current?.focus();
  }, [step]);

  if (session.status !== 'signed-in') return null;

  function go(next: Step) {
    moved.current = true;
    setStep(next);
  }

  function handleCancel() {
    setReason('');
    setError(undefined);
    report.reset();
    go('closed');
  }

  function handleSubmit(submitEvent: FormEvent<HTMLFormElement>) {
    submitEvent.preventDefault();
    if (report.isPending) return;
    const result = validateReportReason(reason);
    if (!result.ok) {
      setError(result.error);
      reasonRef.current?.focus();
      return;
    }
    report.mutate(result.value, { onSuccess: (outcome) => go(outcome) });
  }

  if (step === 'sent' || step === 'already-reported') {
    return (
      <p
        ref={confirmationRef}
        tabIndex={-1}
        role="status"
        className="m-0 text-secondary text-text-muted outline-none"
      >
        {CONFIRMATION[step]}
      </p>
    );
  }

  if (step === 'closed') {
    return (
      <Button ref={openerRef} variant="quiet" className="self-start" onClick={() => go('open')}>
        Report
      </Button>
    );
  }

  return (
    <form
      noValidate
      aria-label="Report this event"
      onSubmit={handleSubmit}
      className="flex flex-col gap-4"
    >
      <TextAreaField
        ref={reasonRef}
        label="What's wrong with this event?"
        rows={3}
        value={reason}
        error={error}
        onChange={(changeEvent) => {
          setReason(changeEvent.target.value);
          setError(undefined);
        }}
      />
      {report.isError ? (
        <p role="alert" className="m-0 text-secondary text-danger">
          Couldn&apos;t send the report. Try again.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="secondary" loading={report.isPending}>
          Send report
        </Button>
        <Button variant="quiet" onClick={handleCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
