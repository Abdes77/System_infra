// The usage tab of a tenant: a bar chart of the API calls per day and a table with one column per
// metric present in the range (`usage.daily`), for the last 30 days or a range. The columns are
// API calls, seats and records first, then the other metrics by name. The `over.<limit>` metrics
// (how often a limit would have acted) are no columns: they stand in a table of their own below.
import type { UsageDay } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import {
  cn,
  Input,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../api';
import { countedName } from '../../routes/limits/counted-name';
import { dayText } from '../../routes/limits/queries';
import { PageState, TableBox, TOUCH } from '../page-parts';
import { EmptyState } from '../shell';

const DAY_MS = 24 * 60 * 60 * 1000;
/** The most days `usage.daily` answers, both ends included (a test reads the server's number). */
export const MAX_DAYS = 366;
const isoDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

function Chart({ days, label }: { days: UsageDay[]; label: string }) {
  const max = Math.max(1, ...days.map((d) => d.apiCalls));
  const width = 100 / days.length;
  return (
    <svg
      role="img"
      aria-label={label}
      data-slot="usage-chart"
      viewBox="0 0 100 40"
      preserveAspectRatio="none"
      className="h-40 w-full text-primary"
    >
      {days.map((d, i) => {
        const height = (d.apiCalls / max) * 38;
        return (
          <rect
            key={d.day}
            data-day={d.day}
            x={i * width + width * 0.1}
            y={40 - height}
            width={width * 0.8}
            height={height}
            fill="currentColor"
          />
        );
      })}
    </svg>
  );
}

const KNOWN_METRICS = ['api_calls', 'seats', 'records'];
const OVER = 'over.';

/** The metrics present in the days: the three known ones first, then the others by name. */
function metricsOf(days: UsageDay[]): string[] {
  const present = new Set<string>();
  for (const d of days) {
    for (const metric of Object.keys(d.metrics ?? {})) {
      if (!metric.startsWith(OVER)) present.add(metric);
    }
  }
  const known = KNOWN_METRICS.filter((m) => present.has(m));
  const others = [...present].filter((m) => !KNOWN_METRICS.includes(m)).sort();
  return known.length + others.length === 0 ? KNOWN_METRICS : [...known, ...others];
}

const metricValue = (d: UsageDay, metric: string): number =>
  d.metrics?.[metric] ??
  (metric === 'api_calls'
    ? d.apiCalls
    : metric === 'seats'
      ? d.seats
      : metric === 'records'
        ? d.records
        : 0);

type Beyond = { key: string; sum: number; lastDay: string };

/** Per limit of the range: the sum of its days and the newest day with a value. */
function beyondOf(days: UsageDay[]): Beyond[] {
  const found = new Map<string, Beyond>();
  for (const d of days) {
    for (const [metric, value] of Object.entries(d.metrics ?? {})) {
      if (!metric.startsWith(OVER) || value === 0) continue;
      const key = metric.slice(OVER.length);
      const before = found.get(key);
      found.set(key, {
        key,
        sum: (before?.sum ?? 0) + value,
        lastDay: before && before.lastDay > d.day ? before.lastDay : d.day,
      });
    }
  }
  return [...found.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
}

function BeyondLimits({ days }: { days: UsageDay[] }) {
  const { t, i18n } = useTranslation('admin');
  const rows = beyondOf(days);
  const number = new Intl.NumberFormat(i18n.language);
  return (
    <div data-slot="usage-over" className="flex min-w-0 flex-col gap-2">
      <h2 className="m-0 text-base font-semibold">{t('usage.over.title')}</h2>
      <p className="m-0 text-sm text-muted-foreground">{t('usage.over.text')}</p>
      {rows.length === 0 ? (
        <p className="m-0 text-sm">{t('usage.over.none')}</p>
      ) : (
        <TableBox label={t('usage.over.title')}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('usage.over.limit')}</TableHead>
                <TableHead className="text-end">{t('usage.over.times')}</TableHead>
                <TableHead>{t('usage.over.lastDay')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.key} data-limit={row.key}>
                  <th scope="row" className="px-3 py-2 text-start align-middle font-normal">
                    {countedName(t, row.key)}
                  </th>
                  <TableCell className="text-end tabular-nums">{number.format(row.sum)}</TableCell>
                  <TableCell>{dayText(row.lastDay, i18n.language)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableBox>
      )}
    </div>
  );
}

export function UsageTab({ tenantId }: { tenantId: string }) {
  const { t, i18n } = useTranslation('admin');
  const [from, setFrom] = useState(() => isoDay(Date.now() - 29 * DAY_MS));
  const [to, setTo] = useState(() => isoDay(Date.now()));
  const valid =
    from !== '' &&
    to !== '' &&
    from <= to &&
    (Date.parse(to) - Date.parse(from)) / DAY_MS < MAX_DAYS;
  const usage = useQuery({
    queryKey: ['tenants', 'usage', tenantId, from, to],
    queryFn: () => api.usage.daily({ tenantId, from, to }),
    enabled: valid,
  });
  const metrics = metricsOf(usage.data?.days ?? []);
  const number = new Intl.NumberFormat(i18n.language);

  return (
    // The tab is no `StaffPage`: it raises its own controls to 44 px on a phone.
    <div className={cn('flex min-w-0 flex-col gap-4', TOUCH)}>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="usage-from">{t('usage.from')}</Label>
          <Input
            id="usage-from"
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="usage-to">{t('usage.to')}</Label>
          <Input id="usage-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
      </div>
      {valid ? (
        <PageState query={usage} loading={t('common:loading')} failed={t('usage.loadFailed')}>
          {({ days }) =>
            days.length === 0 ? (
              <EmptyState title={t('usage.none')} />
            ) : (
              <div className="flex min-w-0 flex-col gap-4">
                <Chart days={days} label={t('usage.chart')} />
                <TableBox label={t('usage.title')}>
                  <Table data-slot="usage-table">
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t('usage.day')}</TableHead>
                        {metrics.map((metric) => (
                          <TableHead key={metric} data-metric={metric}>
                            {t(`usage.metric.${metric}`, { defaultValue: metric })}
                          </TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {[...days].reverse().map((d) => (
                        <TableRow key={d.day} data-day={d.day}>
                          <TableCell>{d.day}</TableCell>
                          {metrics.map((metric) => (
                            <TableCell key={metric}>
                              {number.format(metricValue(d, metric))}
                            </TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableBox>
                <BeyondLimits days={days} />
              </div>
            )
          }
        </PageState>
      ) : (
        <p role="alert" data-slot="usage-range" className="m-0 text-sm">
          {t('usage.badRange', { max: number.format(MAX_DAYS) })}
        </p>
      )}
    </div>
  );
}
