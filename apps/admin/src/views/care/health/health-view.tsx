// What the health tab of a customer draws: the state with its reasons, the figures of the last
// measurement, one chart per metric of the period and the open failed jobs. Everything comes by
// props (QU19.20): this file and what it imports know neither the staff API nor the router, so
// that it can become the block `console.tenantHealth`.
import type { AlertEntry, JobFailureEntry, TenantHealthSnapshot } from '@erp/api-contract-admin';
import { MetricChart } from '@erp/blocks-staff/chart';
import { type Figure, FigureStrip, HealthBadge } from '@erp/blocks-staff/parts';
import { useTranslation } from '@erp/i18n';
import { Button, inAppHref } from '@erp/ui';
import { useState } from 'react';
import { useFormat } from '../../../routes/operations/format';
import { EmptyBox, PageState } from '../../page-parts';
import { BillingAlert } from '../billing-alert';

export type HealthDays = 30 | 90;

/** One read of the server, as `PageState` takes it. */
export interface Read<T> {
  data: T | undefined;
  error: unknown;
  isError: boolean;
  refetch: () => unknown;
}

export interface HealthData {
  snapshot: TenantHealthSnapshot | null;
  /** One entry per day with usage, oldest first. */
  series: readonly { day: string; metrics: Record<string, number> }[];
}

export interface HealthViewProps {
  days: HealthDays;
  onDays: (days: HealthDays) => void;
  closed: boolean;
  health: Read<HealthData>;
  /** The data drawn is still that of the period before. */
  changing: boolean;
  /** The open alerts about payments of this customer. */
  payments: Read<readonly AlertEntry[]>;
  /** Where such an alert is acknowledged or closed. */
  alertHref: (id: string) => string;
  /** null for a reader who may not see background jobs. */
  failures: Read<{ rows: readonly JobFailureEntry[]; nextCursor: string | null }> | null;
  /** null for a reader who may not go there. */
  operationsHref: string | null;
  /** Opens an address of the app; other clicks on a link stay with the browser. */
  onNavigate: (href: string) => void;
}

const PERIODS = [30, 90] as const;
/** The charts stand in this order, the metrics that are not named after them by their key. */
const METRICS = [
  'api_calls',
  'api_errors',
  'emails_sent',
  'ai_requests',
  'ai_tokens',
  'records',
  'seats',
  'storage_bytes',
];

const BYTE_UNITS = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte'] as const;

/** Numbers and names of metrics in the language of the screen. */
function useWords() {
  const { t, i18n } = useTranslation('admin');
  const number = new Intl.NumberFormat(i18n.language);
  const bytes = (value: number): string => {
    let size = value;
    let unit = 0;
    while (size >= 1000 && unit < BYTE_UNITS.length - 1) {
      size /= 1000;
      unit += 1;
    }
    return new Intl.NumberFormat(i18n.language, {
      style: 'unit',
      unit: BYTE_UNITS[unit] as string,
      maximumFractionDigits: 1,
    }).format(size);
  };
  return {
    /** A metric's name from the catalog; one that the catalog does not know shows its key. */
    name: (metric: string): string =>
      metric === 'storage_bytes'
        ? t('healthTab.figure.storage')
        : t(`usage.metric.${metric}`, { defaultValue: metric }),
    value: (metric: string, value: number): string =>
      metric === 'storage_bytes' ? bytes(value) : number.format(value),
  };
}

export function HealthView(props: HealthViewProps) {
  const { t } = useTranslation('admin');
  const { days, onDays, closed, health, changing, failures } = props;
  return (
    <section aria-label={t('tenant.tabs.health')} className="flex min-w-0 flex-col gap-4">
      {/* Without a measurement there is no last one to speak of: the box below says it then. */}
      {closed && health.data?.snapshot !== null ? (
        <p data-slot="closed" className="m-0 text-sm font-medium">
          {t('healthTab.closed')}
        </p>
      ) : null}
      <Payments payments={props.payments} hrefOf={props.alertHref} onNavigate={props.onNavigate} />
      <fieldset className="m-0 flex min-w-0 flex-wrap items-center gap-2 border-0 p-0">
        <legend className="sr-only">{t('healthTab.period')}</legend>
        {PERIODS.map((period) => (
          <Button
            key={period}
            type="button"
            variant={period === days ? 'default' : 'outline'}
            aria-pressed={period === days}
            className="rounded-full"
            onClick={() => onDays(period)}
          >
            {t('healthTab.days', { count: period })}
          </Button>
        ))}
        {/* The region stands before its text comes, so that the text is read out. */}
        <span role="status" className="text-sm text-muted-foreground">
          {changing ? t('healthTab.loading') : ''}
        </span>
      </fieldset>
      <PageState query={health} loading={t('healthTab.loading')} failed={t('healthTab.failed')}>
        {({ snapshot, series }) => (
          <div className="flex min-w-0 flex-col gap-4" aria-busy={changing}>
            {snapshot ? (
              <Snapshot snapshot={snapshot} {...props} />
            ) : closed ? (
              <EmptyBox title={t('healthTab.notMeasured')} text={t('healthTab.none.closed')} />
            ) : (
              <EmptyBox title={t('healthTab.none.title')} text={t('healthTab.none.text')} />
            )}
            <Charts series={series} />
          </div>
        )}
      </PageState>
      {failures ? (
        <Failures failures={failures} href={props.operationsHref} onNavigate={props.onNavigate} />
      ) : (
        <p data-slot="jobs-who" className="m-0 text-sm text-muted-foreground">
          {t('healthTab.jobs.who', { permission: t('permissions.jobs.read.label') })}
        </p>
      )}
    </section>
  );
}

/** The state in words with its reasons, when it was measured, and the figures. */
function Snapshot({
  snapshot,
  operationsHref,
  onNavigate,
}: HealthViewProps & { snapshot: TenantHealthSnapshot }) {
  const { t, i18n } = useTranslation('admin');
  const { when } = useFormat();
  const words = useWords();
  const number = new Intl.NumberFormat(i18n.language);
  // A customer whose data could not be read has no count of failed jobs, not a count of zero.
  const unreadable = snapshot.reasons.some((reason) => reason.code === 'unreadable');
  const short = new Intl.NumberFormat(i18n.language, {
    notation: 'compact',
    maximumFractionDigits: 1,
  });
  // A card holds a few large digits: a number of a million or more stands short, with the exact
  // one below it; what was not measured is a dash with the words below it.
  const figure = (
    key: string,
    value: number | null,
    metric = '',
    href?: string | null,
  ): Figure => ({
    key,
    label: t(`healthTab.figure.${key}`),
    ...(value === null
      ? { value: '\u2013', note: t('healthTab.notMeasured') }
      : metric === '' && value >= 1_000_000
        ? { value: short.format(value), note: number.format(value) }
        : { value: words.value(metric, value) }),
    ...(href ? { href } : {}),
  });
  const figures = [
    figure('calls', snapshot.apiCalls7d),
    figure('errors', snapshot.apiErrors7d),
    figure('emails', snapshot.emails30d),
    figure('aiTokens', snapshot.aiTokens30d),
    figure('records', snapshot.records),
    figure('seats', snapshot.seats),
    figure('storage', snapshot.storageBytes, 'storage_bytes'),
    figure('failedJobs', unreadable ? null : snapshot.openJobFailures, '', operationsHref),
    // Read, and still no version: nothing is published, which is not the same as not measured.
    snapshot.configVersion === null && !unreadable
      ? { ...figure('configVersion', null), note: t('healthTab.nonePublished') }
      : figure('configVersion', snapshot.configVersion),
  ];
  return (
    <>
      <div className="flex min-w-0 flex-col gap-2 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center gap-3">
          <HealthBadge state={snapshot.state} />
          <span className="text-sm text-muted-foreground">
            {t('healthTab.measuredAt', { time: when(snapshot.refreshedAt) })}
          </span>
          <span data-slot="last-active" className="text-sm text-muted-foreground">
            {snapshot.lastActiveDay === null
              ? t('healthTab.neverActive')
              : t('healthTab.lastActive', { day: snapshot.lastActiveDay })}
          </span>
        </div>
        {snapshot.reasons.length === 0 ? (
          <p className="m-0 text-sm">{t('healthTab.noReasons')}</p>
        ) : (
          <ul aria-label={t('healthTab.reasonsLabel')} className="m-0 flex flex-col gap-1 ps-5">
            {snapshot.reasons.map((reason) => (
              <li
                key={`${reason.code}:${reason.metric ?? ''}`}
                data-reason={reason.code}
                className="text-sm wrap-anywhere"
              >
                {t(`healthTab.reason.${reason.code}`, {
                  metric: words.name(reason.metric ?? ''),
                  value: words.value(reason.metric ?? '', reason.value ?? 0),
                  limit: words.value(reason.metric ?? '', reason.limit ?? 0),
                  // The number that chooses the plural; `value` is already text.
                  count: reason.value ?? 0,
                  formatted: number.format(reason.value ?? 0),
                })}
              </li>
            ))}
          </ul>
        )}
      </div>
      <FigureStrip label={t('healthTab.figures')} figures={figures} onNavigate={onNavigate} />
    </>
  );
}

/** One chart per metric that the series holds; a day without a number for it is left out. */
function Charts({ series }: { series: HealthData['series'] }) {
  const { t } = useTranslation('admin');
  const words = useWords();
  const present = new Set(series.flatMap((entry) => Object.keys(entry.metrics)));
  const metrics = [
    ...METRICS.filter((metric) => present.has(metric)),
    ...[...present].filter((metric) => !METRICS.includes(metric)).sort(),
  ];
  if (metrics.length === 0) {
    return <p className="m-0 text-sm text-muted-foreground">{t('careParts.chart.none')}</p>;
  }
  return (
    <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(18rem,100%),1fr))] items-start gap-3">
      {metrics.map((metric) => (
        <MetricChart
          key={metric}
          label={words.name(metric)}
          points={series.flatMap(({ day, metrics: of }) => {
            const value = of[metric];
            return value === undefined ? [] : [{ day, value }];
          })}
          format={(value) => words.value(metric, value)}
        />
      ))}
    </div>
  );
}

/**
 * What staff have to do about payments of this customer. Without such an alert nothing stands here;
 * that they could not be read is said, because somebody may be paying for nothing.
 */
function Payments({
  payments,
  hrefOf,
  onNavigate,
}: {
  payments: HealthViewProps['payments'];
  hrefOf: HealthViewProps['alertHref'];
  onNavigate: (href: string) => void;
}) {
  const { t } = useTranslation('admin');
  // Once it has failed the part stays, so that "Try again" does not take the focus with it.
  const [failed, setFailed] = useState(false);
  if (payments.isError && !failed) setFailed(true);
  if (!failed && !payments.data?.length) return null;
  return (
    <div data-slot="payment-alerts" className="flex min-w-0 flex-col gap-3">
      <h2 className="m-0 text-base font-bold">{t('healthTab.alerts.title')}</h2>
      <PageState
        query={payments}
        loading={t('healthTab.alerts.loading')}
        failed={t('healthTab.alerts.failed')}
      >
        {(alerts) =>
          alerts.length === 0 ? (
            <p className="m-0 text-sm">{t('healthTab.alerts.none')}</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-3 p-0">
              {alerts.map((alert) => (
                <li
                  key={alert.id}
                  data-alert={alert.id}
                  className="flex min-w-0 flex-col items-start gap-3 rounded-[14px] border bg-card p-4"
                >
                  <span className="text-sm font-semibold break-words">{alert.title}</span>
                  <BillingAlert alert={alert} elsewhere />
                  <Button asChild variant="outline">
                    <a
                      href={hrefOf(alert.id)}
                      onClick={(event) => {
                        const path = inAppHref(event);
                        if (path === null) return;
                        event.preventDefault();
                        onNavigate(path);
                      }}
                    >
                      {t('healthTab.alerts.open')}
                    </a>
                  </Button>
                </li>
              ))}
            </ul>
          )
        }
      </PageState>
    </div>
  );
}

function Failures({
  failures,
  href,
  onNavigate,
}: {
  failures: NonNullable<HealthViewProps['failures']>;
  href: string | null;
  onNavigate: (href: string) => void;
}) {
  const { t } = useTranslation('admin');
  const { when } = useFormat();
  return (
    <div data-slot="failed-jobs" className="flex min-w-0 flex-col gap-3">
      <h2 className="m-0 text-base font-bold">{t('healthTab.jobs.title')}</h2>
      <PageState
        query={failures}
        loading={t('healthTab.jobs.loading')}
        failed={t('healthTab.jobs.failed')}
        empty={({ rows }) =>
          rows.length > 0
            ? null
            : { title: t('healthTab.jobs.none'), text: t('healthTab.jobs.noneText') }
        }
      >
        {({ rows, nextCursor }) => (
          <>
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {rows.map((row) => (
                <li
                  key={row.id}
                  data-failure={row.id}
                  className="flex min-w-0 flex-col gap-0.5 rounded-[14px] border bg-card p-4 text-sm wrap-anywhere"
                >
                  <span className="font-semibold">{row.job}</span>
                  <span>
                    {row.code}: {row.message}
                  </span>
                  <span className="text-muted-foreground">
                    {t('healthTab.jobs.line', { time: when(row.failedAt), count: row.attempts })}
                  </span>
                </li>
              ))}
            </ul>
            {nextCursor ? (
              <p className="m-0 text-sm text-muted-foreground">
                {t('healthTab.jobs.newest', { count: rows.length })}
              </p>
            ) : null}
          </>
        )}
      </PageState>
      {href ? (
        <Button asChild variant="link" className="self-start px-0">
          <a
            href={href}
            onClick={(event) => {
              if (inAppHref(event) === null) return;
              event.preventDefault();
              onNavigate(href);
            }}
          >
            {t('healthTab.jobs.all')}
          </a>
        </Button>
      ) : null}
    </div>
  );
}
