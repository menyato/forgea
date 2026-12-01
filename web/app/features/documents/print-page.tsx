import { type Paper, PAPER_KEYS, PAPERS } from '@forgea/types';
import { type ReactNode, useState } from 'react';
import { Link } from 'react-router';
import { Button, buttonClass } from '~/components/ui/button';
import { useCan } from '~/features/admin/access';

/**
 * A document on its own page: printed (or saved as a PDF) as it is, on another paper, or with
 * this copy's words changed by hand first (only on this copy: nothing is saved).
 */
export function PrintPage({
  title,
  paper: standard,
  back,
  also = [],
  controls,
  children,
}: {
  title: string;
  /** The paper its form is set to. */
  paper: Paper;
  back: { to: string; label: string };
  /** The other papers that go with it. */
  also?: readonly { to: string; label: string }[];
  /** What can be decided here and shows on the paper at once (saved, not printed). */
  controls?: ReactNode;
  children: (paper: Paper) => ReactNode;
}) {
  const [paper, setPaper] = useState(standard);
  const [editing, setEditing] = useState(false);
  const can = useCan();
  const { width, height } = PAPERS[paper];
  return (
    <div className="grid grid-cols-1 gap-4">
      {/* The paper itself, whatever the printer is set to; no browser headers (margin 0). */}
      <style>{`@page { size: ${width}mm ${height}mm; margin: 0; }`}</style>
      <header className="grid gap-3 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="grid gap-1">
            <Link to={back.to} className="text-sm underline underline-offset-4">
              {back.label}
            </Link>
            <h1 className="font-display text-2xl font-bold">{title}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => window.print()}>Print or save as PDF</Button>
            <Button
              variant="secondary"
              aria-pressed={editing}
              onClick={() => setEditing((e) => !e)}
            >
              {editing ? 'Done editing' : 'Edit this copy'}
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <div className="flex items-center gap-2">
            <label htmlFor="print-paper">Paper</label>
            <select
              id="print-paper"
              name="print-paper"
              autoComplete="off"
              value={paper}
              onChange={(e) => setPaper(e.currentTarget.value as Paper)}
              className="rounded-md border border-border bg-surface px-2 py-1.5"
            >
              {PAPER_KEYS.map((k) => (
                <option key={k} value={k}>
                  {PAPERS[k].label}
                </option>
              ))}
            </select>
          </div>
          {also.map((a) => (
            <Link key={a.to} to={a.to} className={buttonClass('secondary')}>
              {a.label}
            </Link>
          ))}
          {can('store.manage') && (
            <Link
              to="/admin/documents"
              className="underline underline-offset-4"
            >
              Change this form for good
            </Link>
          )}
        </div>
        {editing && (
          <p className="text-sm text-text-muted">
            Click any words on the paper and type. It changes this copy only;
            the books and the order stay as they are.
          </p>
        )}
        {controls && <div className="max-w-xl">{controls}</div>}
      </header>
      <div className="overflow-x-auto rounded-lg border border-border bg-surface-raised p-4 print:overflow-visible print:rounded-none print:border-0 print:bg-transparent print:p-0">
        <div
          contentEditable={editing}
          suppressContentEditableWarning
          spellCheck={false}
          data-sheet
          className={editing ? 'outline-2 outline-accent outline-dashed' : ''}
        >
          {children(paper)}
        </div>
      </div>
    </div>
  );
}
