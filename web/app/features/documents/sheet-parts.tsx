import { schemeVariables, tokens } from '@forgea/brand';
import { formatMoney } from '@forgea/pricing';
import {
  type DocumentSettings,
  type Paper,
  PAPERS,
  type Printable,
  type PrintParty,
} from '@forgea/types';
import type { CSSProperties, ReactNode } from 'react';
import { Logo } from '~/components/brand/logo';
import { USD } from '~/components/money';

/** Letters on each paper at 100 %, in points. */
const POINTS: Record<Paper, number> = {
  A4: 10,
  A5: 9,
  A6: 8.5,
  LABEL: 8.5,
  ROLL: 9,
};

/** Paper too narrow for things side by side. */
export const isNarrow = (paper: Paper) => PAPERS[paper].width < 130;

export const usd = (amount: string) => formatMoney(amount, USD);
export const inCurrency = (amount: string, code: string) =>
  `${Number(amount).toLocaleString('en-US')} ${code}`;

const DAY = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
/** "2026-11-30" → "30 Nov 2026". */
export const day = (iso: string) => DAY.format(new Date(`${iso}T00:00:00Z`));

/**
 * One sheet of paper: always on white in the brand's light colours, whatever the dashboard's
 * theme, with the owner's accent. Its margins repeat on every printed page (a table's head and
 * foot do), so the browser's own page margins stay at 0 and it adds no headers of its own.
 */
export function Sheet({
  settings,
  paper,
  label,
  children,
  footer,
  tight = false,
}: {
  settings: DocumentSettings;
  paper: Paper;
  label: string;
  children: ReactNode;
  footer?: ReactNode;
  /** A small paper that must fit one page: less room above the foot. */
  tight?: boolean;
}) {
  const { width, height, margin } = PAPERS[paper];
  const { look } = settings;
  const style = {
    ...schemeVariables(tokens.color.light),
    '--sheet-accent': look.accent ?? 'var(--forgea-color-accent)',
    width: `${width}mm`,
    minHeight: `${height}mm`,
    fontSize: `${(POINTS[paper] * look.textPercent) / 100}pt`,
    ...(look.accent
      ? {
          '--forgea-logo-accent': look.accent,
        }
      : {}),
  } as CSSProperties;
  const gap = { height: `${margin}mm` };
  return (
    <article
      aria-label={label}
      className="forgea-sheet relative mx-auto bg-white leading-snug text-[var(--forgea-color-text)] [color-scheme:light]"
      style={style}
    >
      {look.header === 'BAND' && (
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-[2.2mm] bg-[var(--sheet-accent)]"
        />
      )}
      <table role="presentation" className="w-full table-fixed border-collapse">
        <thead>
          <tr>
            <td style={gap} />
          </tr>
        </thead>
        <tbody>
          <tr>
            <td style={{ padding: `0 ${margin}mm` }}>
              <div
                className="flex flex-col"
                style={{ minHeight: `${height - 2 * margin - 1}mm` }}
              >
                {children}
                {footer && (
                  <div className={`mt-auto ${tight ? '' : 'pt-[2em]'}`}>
                    {footer}
                  </div>
                )}
              </div>
            </td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <td style={gap} />
          </tr>
        </tfoot>
      </table>
    </article>
  );
}

/** The logo and who it comes from, with the document's title and facts beside it. */
export function SheetHeader({
  p,
  paper,
  title,
  facts,
  stamp,
}: {
  p: Printable<unknown>;
  paper: Paper;
  title: string;
  facts: readonly (readonly [string, string | null])[];
  stamp?: string | null;
}) {
  const { business, look } = p.settings;
  const narrow = isNarrow(paper);
  const phone = business.phone || p.store.phone;
  const logo =
    look.logo === 'none' ? null : (
      <Logo
        variant={look.logo}
        className="block max-w-full [&_svg]:block [&_svg]:h-auto [&_svg]:w-full"
      />
    );
  const align =
    narrow || look.logoAlign === 'center'
      ? 'text-center items-center'
      : look.logoAlign === 'right'
        ? 'text-right items-end'
        : 'text-left items-start';
  const stacked = narrow || look.logoAlign === 'center';
  const who = (
    <div className={`flex min-w-0 flex-col gap-[0.6em] ${align}`}>
      {logo && (
        <div
          style={{
            width: `${Math.min(look.logoWidthMm, PAPERS[paper].width - 2 * PAPERS[paper].margin)}mm`,
            maxWidth: '100%',
          }}
        >
          {logo}
        </div>
      )}
      <div className="text-[0.85em] text-[var(--forgea-color-text-muted)]">
        {business.name && (
          <p className="font-display text-[1.15em] font-bold text-[var(--forgea-color-text)]">
            {business.name}
          </p>
        )}
        {business.tagline && <p>{business.tagline}</p>}
        {business.address && (
          <p className="whitespace-pre-line">{business.address}</p>
        )}
        <p>
          {[phone, business.email, business.website]
            .filter((v) => v.trim())
            .map((v, i) => (
              <span key={v} className="inline-block">
                {i > 0 && <span className="whitespace-pre"> · </span>}
                {v}
              </span>
            ))}
        </p>
        {business.taxNumber && <p>{business.taxNumber}</p>}
      </div>
    </div>
  );
  const what = (
    <div
      className={`flex min-w-0 flex-col gap-[0.7em] ${
        stacked
          ? 'items-center text-center'
          : look.logoAlign === 'right'
            ? 'items-start text-left'
            : 'items-end text-right'
      }`}
    >
      <h2 className="font-display text-[2.3em] leading-none font-extrabold tracking-tight">
        {title}
      </h2>
      <dl className="grid grid-cols-[auto_auto] gap-x-[1.2em] gap-y-[0.15em] text-[0.95em]">
        {facts.map(
          ([k, v]) =>
            v && (
              <div key={k} className="contents">
                <dt className="text-left text-[var(--forgea-color-text-muted)]">
                  {k}
                </dt>
                <dd className="text-right font-semibold tabular-nums">{v}</dd>
              </div>
            ),
        )}
      </dl>
      {stamp && (
        <p className="rotate-[-4deg] rounded-[0.4em] border-[0.2em] border-[var(--forgea-color-success)] px-[0.8em] py-[0.15em] font-display text-[1.25em] font-extrabold tracking-wider text-[var(--forgea-color-success)] uppercase">
          {stamp}
        </p>
      )}
    </div>
  );
  return (
    <header
      className={`pb-[1.4em] ${
        look.header === 'PLAIN'
          ? ''
          : 'border-b-[0.2em] border-[var(--sheet-accent)]'
      }`}
    >
      <div
        className={
          stacked
            ? 'flex flex-col gap-[1.2em]'
            : 'flex items-start justify-between gap-[2em]'
        }
      >
        {look.logoAlign === 'right' && !stacked ? (
          <>
            {what}
            {who}
          </>
        ) : (
          <>
            {who}
            {what}
          </>
        )}
      </div>
    </header>
  );
}

/** Who it is for. */
export function Party({
  title,
  party,
  email,
  phone,
  address,
  big = false,
}: {
  title: string;
  party: PrintParty;
  email: boolean;
  phone: boolean;
  address: string | null;
  big?: boolean;
}) {
  return (
    <section className="min-w-0 break-words">
      <SmallTitle>{title}</SmallTitle>
      <p
        dir="auto"
        className={`font-semibold ${big ? 'text-[1.7em] leading-tight' : 'text-[1.1em]'}`}
      >
        {party.name}
      </p>
      {address && (
        <p dir="auto" className={big ? 'text-[1.3em]' : ''}>
          {address}
        </p>
      )}
      {phone && party.phone && (
        <p
          className={`tabular-nums ${big ? 'text-[1.3em] font-semibold' : ''}`}
        >
          {party.phone}
        </p>
      )}
      {email && party.email && <p>{party.email}</p>}
    </section>
  );
}

export function SmallTitle({ children }: { children: ReactNode }) {
  return (
    <p className="pb-[0.2em] text-[0.8em] font-bold tracking-wider text-[var(--forgea-color-text-muted)] uppercase">
      {children}
    </p>
  );
}

/** The owner's own words, as they typed them. */
export function Words({ children }: { children: string }) {
  return children ? (
    <p dir="auto" className="whitespace-pre-line">
      {children}
    </p>
  ) : null;
}

export function SheetFooter({
  settings,
  text,
}: {
  settings: DocumentSettings;
  text: string;
}) {
  const { business } = settings;
  return (
    <footer className="border-t border-[var(--forgea-color-border)] pt-[0.8em] text-[0.85em] text-[var(--forgea-color-text-muted)]">
      <Words>{text}</Words>
      <p className="pt-[0.3em] font-semibold">
        {[business.name, business.website].filter(Boolean).join(' · ')}
      </p>
    </footer>
  );
}

/** A line to sign on. */
export function SignLine({ label }: { label: string }) {
  return (
    <div className="min-w-0 flex-1">
      <div className="h-[3.6em] border-b border-[var(--forgea-color-text)]" />
      <p className="pt-[0.3em] text-[0.85em] text-[var(--forgea-color-text-muted)]">
        {label}
      </p>
    </div>
  );
}
