// The usage tab of a tenant: a bar chart of the API calls per day and a table with one column per
// metric present in the range (`usage.daily`), for the last 30 days or a range. The columns are
// API calls, seats and records first, then the other metrics by name.
import type { UsageDay } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import {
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
import { EmptyState } from '../shell';

const DAY_MS = 24 * 60 * 60 * 1000;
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

/** The metrics present in the days: the three known ones first, then the others by name. */
function metricsOf(days: UsageDay[]): string[] {
  const present = new Set<string>();
  for (const d of days) for (const metric of Object.keys(d.metrics ?? {})) present.add(metric);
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

export function UsageTab({ tenantId }: { tenantId: string }) {
  const { t, i18n } = useTranslation('admin');
  const [from, setFrom] = useState(() => isoDay(Date.now() - 29 * DAY_MS));
  const [to, setTo] = useState(() => isoDay(Date.now()));
  const valid = from !== '' && to !== '' && from <= to;
  const usage = useQuery({
    queryKey: ['tenants', 'usage', tenantId, from, to],
    queryFn: () => api.usage.daily({ tenantId, from, to }),
    enabled: valid,
  });
  const days = usage.data?.days ?? [];
  const metrics = metricsOf(days);
  const number = new Intl.NumberFormat(i18n.language);

  return (
    <div className="flex flex-col gap-4">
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
      {usage.isError ? (
        <p role="alert">{t('usage.loadFailed')}</p>
      ) : days.length === 0 ? (
        usage.isPending ? null : (
          <EmptyState title={t('usage.none')} />
        )
      ) : (
        <>
          <Chart days={days} label={t('usage.chart')} />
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
                    <TableCell key={metric}>{number.format(metricValue(d, metric))}</TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
    </div>
  );
}
