import type { RelatedRecord } from '@forgea/types';
import { Link } from 'react-router';
import { type ReactNode, useId, useState } from 'react';
import { Busy } from '~/components/brand/busy';
import { Breadcrumbs, type Crumb, RecordPager } from './breadcrumbs';

/** Where each kind of related record opens in the dashboard. */
const RELATED_PATH: Record<RelatedRecord['kind'], (id: string) => string> = {
  lead: (id) => `/admin/leads/${id}`,
  quotation: (id) => `/admin/quotations/${id}`,
  order: (id) => `/admin/orders/${id}`,
  request: (id) => `/admin/requests/${id}`,
  customer: (email) => `/admin/customers/${encodeURIComponent(email)}`,
};

/**
 * A dashboard page's breadcrumbs, title, one-line explanation and main action. `trail` is
 * the way back up (a detail page's list); null on the dashboard's own first page. A record
 * opened from its list steps to the list's previous and next records.
 */
export function AdminHeader({
  title,
  intro,
  action,
  trail = [],
  related = [],
}: {
  title: string;
  intro: string;
  action?: ReactNode;
  trail?: readonly Crumb[] | null;
  /** The records this one connects to (its lead, quotations, order, request, customer). */
  related?: readonly RelatedRecord[];
}) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="grid min-w-0 gap-1">
        {trail && <Breadcrumbs trail={trail} current={title} />}
        <h1 className="font-display text-3xl font-bold">{title}</h1>
        <Intro text={intro} />
        {related.length > 0 && (
          <nav aria-label="Related" className="flex flex-wrap gap-2 pt-1">
            {related.map((r) => (
              <Link
                key={`${r.kind}:${r.id}`}
                to={RELATED_PATH[r.kind](r.id)}
                className="rounded-pill border border-border px-3 py-0.5 text-sm hover:border-accent"
              >
                {r.label}
              </Link>
            ))}
          </nav>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {trail && trail.length > 0 && <RecordPager list={trail.at(-1)!.to} />}
        {action}
      </div>
    </header>
  );
}

/** A long explanation shows its first sentence; the rest opens with More. */
const FOLD_FROM = 140;

function Intro({ text }: { text: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const first =
    text.length > FOLD_FROM ? /^.+?[.!?](?= [A-Z])/.exec(text)?.[0] : undefined;
  if (!first) return <p className="max-w-2xl text-text-muted">{text}</p>;
  return (
    <p className="max-w-2xl text-text-muted">
      {first} <span id={id}>{open && `${text.slice(first.length + 1)} `}</span>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="underline underline-offset-4 hover:text-text"
      >
        {open ? 'Less' : 'More'}
      </button>
    </p>
  );
}

/**
 * A bordered block grouping related fields. With `fold`, its title opens and closes it and
 * says in a few words what it holds, so a long form shows only the parts in use; the fields
 * inside a closed panel are still sent with the form.
 */
export function Panel({
  title,
  children,
  className = '',
  anchor,
  fold,
}: {
  title?: string;
  children: ReactNode;
  className?: string;
  /** An id to link to ("#product-model"), e.g. from a list of steps. */
  anchor?: string;
  /** Folds: whether it starts open, and what it holds ("2 files", "off"). */
  fold?: { open: boolean; holds?: string };
}) {
  // Named by its title, so screen readers can jump between panels.
  const id = useId();
  const [open, setOpen] = useState(fold?.open ?? true);
  const heading = title && (
    <h2 id={id} className="font-display text-lg font-bold">
      {title}
    </h2>
  );
  // One shrinkable column: a wide child (a 3D canvas, a long email) can't push past the border.
  const frame = `rounded-lg border border-border bg-surface p-5 ${className}`;
  if (!fold || !title) {
    return (
      <section
        id={anchor}
        aria-labelledby={title ? id : undefined}
        className={`grid grid-cols-1 gap-4 ${frame}`}
      >
        {heading}
        {children}
      </section>
    );
  }
  return (
    <section id={anchor} aria-labelledby={id} className={frame}>
      <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
          {heading}
          <span className="flex min-w-0 items-center gap-2 text-sm text-text-muted">
            {fold.holds && <span className="truncate">{fold.holds}</span>}
            <span aria-hidden="true">{open ? '▾' : '▸'}</span>
          </span>
        </summary>
        <div className="grid grid-cols-1 gap-4 pt-4">{children}</div>
      </details>
    </section>
  );
}

/** "Saved" confirmation or the API's error, announced to screen readers. */
export function SaveStatus({
  state,
  result,
}: {
  state: 'idle' | 'loading' | 'submitting';
  result: { ok?: boolean; error?: string } | undefined;
}) {
  return (
    <p aria-live="polite" className="text-sm">
      {state !== 'idle' ? (
        <Busy label="Saving…" className="text-text-muted" />
      ) : result?.error ? (
        <span className="text-danger">{result.error}</span>
      ) : result?.ok ? (
        <span className="text-success">Saved</span>
      ) : null}
    </p>
  );
}

/**
 * For someone who may look but not change: every field and button inside is locked, with a
 * line saying why. The API refuses the change anyway; this keeps the page honest.
 */
export function ViewOnly({
  editable,
  children,
}: {
  editable: boolean;
  children: ReactNode;
}) {
  if (editable) return children;
  return (
    <>
      <p className="mb-4 text-sm text-text-muted">
        You can see this page but not change it. Ask an admin if you need to.
      </p>
      <fieldset disabled className="contents">
        {children}
      </fieldset>
    </>
  );
}
