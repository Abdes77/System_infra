// The usage tab of a tenant: API calls, seats and records per day, as a bar chart of the API calls
// and a table of the three metrics (`usage.daily`), for the last 30 days or a range.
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
                <TableHead>{t('usage.apiCalls')}</TableHead>
                <TableHead>{t('usage.seats')}</TableHead>
                <TableHead>{t('usage.records')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...days].reverse().map((d) => (
                <TableRow key={d.day} data-day={d.day}>
                  <TableCell>{d.day}</TableCell>
                  <TableCell>{number.format(d.apiCalls)}</TableCell>
                  <TableCell>{number.format(d.seats)}</TableCell>
                  <TableCell>{number.format(d.records)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
    </div>
  );
}
