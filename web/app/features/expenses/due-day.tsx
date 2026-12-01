import type { ExpenseView } from '@forgea/types';

/** When an expense is due next, and whether that is near or past. */
export function DueDay({ expense: e }: { expense: ExpenseView }) {
  if (!e.active) return <>Off</>;
  if (!e.dueOn)
    return <>{e.lastPaidOn ? `Paid ${e.lastPaidOn}` : 'Nothing to come'}</>;
  return (
    <span
      className={
        e.state === 'LATE'
          ? 'text-danger'
          : e.state === 'SOON'
            ? 'text-warning'
            : ''
      }
    >
      {e.dueOn}
      {e.state === 'LATE' && ' (late)'}
      {e.state === 'SOON' && ' (soon)'}
    </span>
  );
}
