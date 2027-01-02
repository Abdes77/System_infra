// `/websites/visitors` (track TWS3, step S13; autobuild/SPEC.md Q45.316): how a website of the company
// is used, in sums, and forgetting a person's visits. Who may open it stands in `access` below;
// everyone else gets the not-found page, and nothing is read. Data comes from `api.sites.list` and one
// call of `api.siteVisitors.figures` for each choice. What an answer leaves out is said in general
// words and never worked out here: that would tell one visitor apart.
import { useTranslation } from '@erp/i18n';
import { Button, Label } from '@erp/ui';
import { SELECT_CLASS } from '@erp/ui/page-parts';
import { type QueryClient, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { errorCode, meQuery, queryClient } from '../../api';
import type { PageMe } from '../../page-chunk';
import { loadFresh } from '../../page-data';
import { NotFound } from '../not-found';
import { PageFrame, type PageState, PageStateView } from '../settings/parts/PageFrame';
import { FiguresView, useWords } from './Figures';
import { ForgetDrawer } from './ForgetDrawer';
import {
  FIRST_SPAN,
  figuresQuery,
  lastDays,
  type Site,
  SPANS,
  type Span,
  sitesQuery,
} from './queries';
import { siteReason } from './reason';

const FEATURES = ['sites.core', 'sites.tracking'];
const access = (me: PageMe): boolean =>
  me.grants.customize === true && FEATURES.every((key) => me.features.includes(key));

/** The route's data loader: the websites and the figures the page begins with, for who may open it. */
export async function loadData(me: PageMe, client: QueryClient): Promise<void> {
  if (!access(me)) return;
  const sites = sitesQuery();
  await loadFresh(sites.queryKey, () => client.prefetchQuery(sites));
  const first = client.getQueryData(sites.queryKey)?.sites[0];
  if (!first) return;
  const figures = figuresQuery(first.id, lastDays(FIRST_SPAN));
  await loadFresh(figures.queryKey, () => client.prefetchQuery(figures));
}

/** The key of the text for a read that was refused. */
function readRefusal(error: unknown): string {
  if (errorCode(error) === 'FORBIDDEN') return 'sites:visitors.forbidden';
  const key = siteReason(error);
  // The page asks for the days until today: a later one comes from the clock of the device.
  return key === 'sites:reasons.days.in_future' ? 'sites:visitors.clock' : key;
}

export function VisitorsPage() {
  const { t } = useTranslation(['sites', 'common']);
  const me = useQuery(meQuery(), queryClient);
  const allowed = me.data !== undefined && access(me.data);
  const read = useQuery({ ...sitesQuery(), enabled: allowed }, queryClient);
  const [forgetting, setForgetting] = useState(false);
  const [said, setSaid] = useState('');

  if (!me.data) return null;
  if (!allowed) return <NotFound />;

  const sites = read.data?.sites;
  const state: PageState = sites
    ? sites.length > 0
      ? { kind: 'ready' }
      : { kind: 'empty', text: t('visitors.noSite') }
    : read.isError
      ? { kind: 'error', text: t(readRefusal(read.error)), onRetry: () => void read.refetch() }
      : { kind: 'loading' };
  // The server refuses it there: forgetting is the company's own decision.
  const support = me.data.support !== null;

  return (
    <div data-slot="website-visitors">
      <PageFrame
        title={t('visitors.title')}
        help={t('visitors.help')}
        state={state}
        {...(sites?.length && !support
          ? {
              action: (
                <Button
                  type="button"
                  variant="outline"
                  className="max-md:h-11"
                  onClick={() => {
                    setSaid('');
                    setForgetting(true);
                  }}
                >
                  {t('visitors.forget.title')}
                </Button>
              ),
            }
          : {})}
      >
        <div className="flex flex-col gap-6">
          <p
            role="status"
            data-slot="visitors-said"
            className={said ? 'rounded-xl border bg-card p-4 text-sm' : 'sr-only'}
          >
            {said}
          </p>
          {support ? <p className="text-sm">{t('visitors.forget.support')}</p> : null}
          {sites?.length ? <Visitors sites={sites} /> : null}
        </div>
      </PageFrame>
      {forgetting ? (
        <ForgetDrawer
          onClose={() => setForgetting(false)}
          onForgotten={(visitors) =>
            setSaid(
              visitors === 0
                ? t('visitors.forget.none')
                : t('visitors.forget.done', { count: visitors }),
            )
          }
        />
      ) : null}
    </div>
  );
}

/** A website's name, with its address where another one has the same name. */
function nameOf({ id, name, mainAddress }: Site, sites: readonly Site[]): string {
  const shared = sites.some((other) => other.id !== id && other.name === name);
  return shared && mainAddress ? `${name} (${mainAddress})` : name;
}

/** The choices, and the figures of what is chosen. */
function Visitors({ sites }: { sites: readonly Site[] }) {
  const { t } = useTranslation('sites');
  const { days } = useWords();
  const id = useId();
  const [siteId, setSiteId] = useState('');
  const [span, setSpan] = useState<Span>(FIRST_SPAN);
  const site = sites.find((one) => one.id === siteId) ?? (sites[0] as Site);
  const asked = lastDays(span);
  const read = useQuery(figuresQuery(site.id, asked), queryClient);

  const figures = read.data;
  const nothing = figures && figures.totals.visits === 0 && figures.totals.views === 0;
  const state: PageState = nothing
    ? {
        kind: 'empty',
        text: `${t('visitors.noVisits', { days: days(asked) })} ${t(`visitors.status.${site.status}`)}`,
      }
    : figures
      ? { kind: 'ready' }
      : read.isError
        ? { kind: 'error', text: t(readRefusal(read.error)), onRetry: () => void read.refetch() }
        : { kind: 'loading' };

  return (
    <>
      <div className="flex flex-wrap gap-4 max-md:[&_select]:h-11">
        {sites.length > 1 ? (
          <div className="flex w-full min-w-0 flex-col gap-1.5 sm:w-64">
            <Label htmlFor={`${id}-site`}>{t('visitors.site')}</Label>
            <select
              id={`${id}-site`}
              className={SELECT_CLASS}
              value={site.id}
              onChange={(event) => setSiteId(event.target.value)}
            >
              {sites.map((one) => (
                <option key={one.id} value={one.id}>
                  {nameOf(one, sites)}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <div className="flex w-full min-w-0 flex-col gap-1.5 sm:w-48">
          <Label htmlFor={`${id}-span`}>{t('visitors.span')}</Label>
          <select
            id={`${id}-span`}
            className={SELECT_CLASS}
            value={span}
            onChange={(event) => setSpan(Number(event.target.value) as Span)}
          >
            {SPANS.map((one) => (
              <option key={one} value={one}>
                {t('visitors.lastDays', { count: one })}
              </option>
            ))}
          </select>
        </div>
      </div>
      <PageStateView state={state}>
        {figures ? (
          <FiguresView figures={figures} asked={asked} longest={span === SPANS.at(-1)} />
        ) : null}
      </PageStateView>
    </>
  );
}
