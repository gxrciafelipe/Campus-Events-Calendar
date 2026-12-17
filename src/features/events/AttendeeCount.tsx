interface AttendeeCountProps {
  count: number;
}

/** "12 going", or an invitation at zero. The region is polite, so a change is read out without interrupting. */
export function AttendeeCount({ count }: AttendeeCountProps) {
  const text = count > 0 ? `${count} going` : 'Be the first to go';

  return (
    <p
      aria-live="polite"
      aria-atomic="true"
      className="m-0 text-secondary text-text-muted tabular-nums"
    >
      <span key={text} className="inline-block animate-count-in">
        {text}
      </span>
    </p>
  );
}
