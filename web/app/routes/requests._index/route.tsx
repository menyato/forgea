import { metaT, useT } from '~/features/language/use-t';
import {
  CUSTOM_REQUEST_STATUS_LABELS,
  CustomRequestStatus,
  type CustomRequestView,
  type Page,
} from '@forgea/types';
import { Link, redirect } from 'react-router';
import { PAGE_WIDTH } from '~/components/layout/page-width';
import { Money } from '~/components/money';
import { buttonClass } from '~/components/ui/button';
import { signInFor } from '~/features/auth/sign-in-links.server';
import { apiContext } from '~/lib/request.server';
import type { Route } from './+types/route';

export function meta({ matches }: Route.MetaArgs) {
  const t = metaT(matches);
  return [{ title: t('My requests — Forgea') }];
}

/**
 * Where a request stands, for the customer: waiting for our quote, a quote to answer, accepted
 * (an order), declined, or closed (cancelled, or a quote left to expire).
 */
const SHOW = [
  { key: 'all', label: 'All' },
  { key: 'waiting', label: 'Waiting for a quote' },
  { key: 'quoted', label: 'Quote ready' },
  { key: 'accepted', label: 'Accepted' },
  { key: 'declined', label: 'Declined' },
  { key: 'closed', label: 'Closed' },
] as const;
type Show = (typeof SHOW)[number]['key'];

const stageOf = (r: CustomRequestView): Exclude<Show, 'all'> => {
  if (r.expired) return 'closed';
  switch (r.status) {
    case CustomRequestStatus.SUBMITTED:
      return 'waiting';
    case CustomRequestStatus.QUOTED:
      return 'quoted';
    case CustomRequestStatus.ACCEPTED:
      return 'accepted';
    case CustomRequestStatus.DECLINED:
      return 'declined';
    default:
      return 'closed';
  }
};

/** Each stage's look: a quote to answer stands out, an accepted one reads as done. */
const PILL: Record<Exclude<Show, 'all'>, string> = {
  waiting: 'bg-surface-raised text-text',
  quoted: 'bg-accent text-on-accent',
  accepted: 'bg-surface-raised text-success',
  declined: 'bg-surface-raised text-text-muted',
  closed: 'bg-surface-raised text-text-muted',
};

export async function loader({ url, context }: Route.LoaderArgs) {
  const api = context.get(apiContext);
  if (!api.hasSession) throw redirect(signInFor(url));
  const r = await api.get<Page<CustomRequestView>>(
    '/custom-requests/mine?limit=50',
  );
  if (r.status === 401) throw redirect(signInFor(url));
  if (!r.ok) throw new Response(r.message, { status: r.status });
  const asked = url.searchParams.get('show');
  const show: Show = SHOW.some((s) => s.key === asked)
    ? (asked as Show)
    : 'all';
  return { requests: r.data.items, show };
}

export default function MyRequests({ loaderData }: Route.ComponentProps) {
  const t = useT();
  const { requests, show } = loaderData;
  const count = (key: Show) =>
    key === 'all'
      ? requests.length
      : requests.filter((r) => stageOf(r) === key).length;
  const shown =
    show === 'all' ? requests : requests.filter((r) => stageOf(r) === show);
  return (
    <main className={`${PAGE_WIDTH} grid gap-8 py-10`}>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-display text-5xl font-extrabold tracking-tight">
          {t('My requests')}
        </h1>
        <Link to="/custom" className={buttonClass()}>
          {t('Send a new request')}
        </Link>
      </header>
      {requests.length === 0 ? (
        <p className="text-text-muted">
          {t.rich(
            'Nothing yet. Describe what you need on the {0} and we will send you a quote.',
            <Link to="/custom" className="underline underline-offset-4">
              {t('custom order page')}
            </Link>,
          )}
        </p>
      ) : (
        <>
          <nav
            aria-label={t('Show requests')}
            className="-mx-1 overflow-x-auto"
          >
            <ul className="flex w-max gap-2 px-1">
              {SHOW.filter((s) => s.key === 'all' || count(s.key) > 0).map(
                (s) => (
                  <li key={s.key}>
                    <Link
                      to={
                        s.key === 'all'
                          ? '/requests'
                          : `/requests?show=${s.key}`
                      }
                      aria-current={s.key === show ? 'page' : undefined}
                      className={`flex items-center gap-2 rounded-full border px-4 py-1.5 text-sm font-medium ${
                        s.key === show
                          ? 'border-text bg-text text-background'
                          : 'border-border hover:bg-surface'
                      }`}
                    >
                      {t(s.label)}
                      <span className="tabular-nums opacity-70">
                        {count(s.key)}
                      </span>
                    </Link>
                  </li>
                ),
              )}
            </ul>
          </nav>
          {shown.length === 0 ? (
            <p className="text-text-muted">
              {t('None here.')}{' '}
              <Link to="/requests" className="underline underline-offset-4">
                {t('Show all')}
              </Link>
            </p>
          ) : (
            <ul className="grid gap-3">
              {shown.map((r) => {
                const stage = stageOf(r);
                return (
                  <li key={r.requestNumber}>
                    <Link
                      to={`/requests/${r.requestNumber}`}
                      className="grid gap-2 rounded-lg bg-surface p-5 hover:bg-surface-raised sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
                    >
                      <span className="grid gap-0.5">
                        <span className="font-display text-xl font-bold">
                          {r.title}
                        </span>
                        <span className="text-sm text-text-muted">
                          {r.requestNumber}
                        </span>
                      </span>
                      <span className="flex items-center gap-3 text-sm sm:justify-end">
                        {r.quote && <Money amount={r.quote.price} />}
                        <span
                          className={`rounded-full px-3 py-1 text-xs font-semibold ${PILL[stage]}`}
                        >
                          {r.expired
                            ? t('Quote expired')
                            : t(CUSTOM_REQUEST_STATUS_LABELS[r.status].title)}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </main>
  );
}
