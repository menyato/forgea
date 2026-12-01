/** How far something made of several prints is: a bar, how many are done, what is left. */
export function PrintsProgress({
  done,
  total,
  hoursLeft,
}: {
  done: number;
  total: number;
  /** Print time left, in words ("4 h 10"). */
  hoursLeft: string | null;
}) {
  return (
    <span className="grid gap-1 text-xs">
      <progress
        aria-label={`${done} of ${total} prints done`}
        value={done}
        max={total}
        className="h-1.5 w-full accent-accent"
      />
      <span className="flex justify-between gap-2 text-text-muted">
        <span>
          {done} of {total} done
        </span>
        {hoursLeft && <span>{hoursLeft} left</span>}
      </span>
    </span>
  );
}
