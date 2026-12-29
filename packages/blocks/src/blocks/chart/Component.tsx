// The chart block in the page: Recharts over `useTotals`, with a visually hidden table of the same
// numbers as its text alternative.

import type { ResolvedField } from '@erp/config';
import { text as pickText, useTranslation } from '@erp/i18n';
import { FIELD_TYPES } from '@erp/records/model';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { BlockProps, TotalsQuery } from '../../contract.ts';
import { ConvertedNote } from '../../fields/ConvertedNote.tsx';
import { ConvertGate } from '../../fields/ConvertGate.tsx';
import { splitConverted } from '../../fields/convertedTotal.ts';
import { formatMoney, formatNumber } from '../../fields/format.ts';
import { useConvertedTotals } from '../../fields/useConvertedTotals.ts';
import { usePageScope } from '../../hooks.ts';
import { chartData, chartQuery, type Series } from './query.ts';
import type { ChartSettings } from './settings.ts';

const COLORS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
];

export default function ChartBlock({ id, settings }: BlockProps<ChartSettings>) {
  const { t, i18n } = useTranslation('records');
  const lang = i18n.language;
  const { scope, recordTypes } = usePageScope();
  const type = recordTypes.find((x) => x.id === settings.typeId);
  const groupField = type?.fields.find((f) => f.id === settings.groupBy.field);
  const measureField = type?.fields.find((f) => f.id === settings.measure.field);
  if (
    !type ||
    !groupField ||
    (settings.measure.fn !== 'count' &&
      (!measureField || !FIELD_TYPES[measureField.type].totalable))
  ) {
    return (
      <section data-slot="chart-block" data-block-id={id} className="text-muted-foreground">
        {t('chart.unavailable')}
      </section>
    );
  }
  const caption =
    pickText(settings.label ?? {}, lang) ||
    (measureField ? pickText(measureField.name, lang) : t('figure.count'));
  const query = chartQuery(settings, scope);
  const loading = <p className="text-muted-foreground text-sm">{t('list.loading')}</p>;

  return (
    <section data-slot="chart-block" data-block-id={id} className="flex flex-col gap-2">
      <h3 className="font-medium text-sm">{caption}</h3>
      <ConvertGate on={settings.convertMoney} pending={loading}>
        {(convert) => (
          <ChartBody
            settings={settings}
            query={query}
            convert={convert}
            caption={caption}
            groupField={groupField}
          />
        )}
      </ConvertGate>
    </section>
  );
}

function ChartBody({
  settings,
  query,
  convert,
  caption,
  groupField,
}: {
  settings: ChartSettings;
  query: TotalsQuery;
  convert: boolean;
  caption: string;
  groupField: ResolvedField;
}) {
  const { t, i18n } = useTranslation('records');
  const lang = i18n.language;
  const totals = useConvertedTotals(query, convert);
  const name = (key: string | number | boolean | null): string => {
    if (key === null) return '—';
    const option = groupField.options?.find((o) => o.id === key);
    if (option) return pickText(option.label, lang) || String(key);
    return String(key);
  };
  // Amounts of currencies without a rate are not drawn: they are named under the chart.
  const leftOver: { group: string; amounts: string }[] = [];
  const drawn = totals.groups.map((g) => {
    const v = g.values[0];
    if (!Array.isArray(v) || !totals.conversion) return g;
    const split = splitConverted(v, totals.conversion);
    if (split.leftOver.length > 0) {
      const amounts = split.leftOver.map((m) => formatMoney(m, lang)).join(', ');
      leftOver.push({ group: name(g.key), amounts });
    }
    return { ...g, values: [split.converted] };
  });
  const { series, rows } = chartData(drawn, name, totals.conversion?.currency);
  const seriesName = (s: Series) => (s.currency ? `${caption} (${s.currency})` : caption);
  const fmt = (s: Series, n: number) =>
    s.currency ? formatMoney({ currency: s.currency, amount: n }, lang) : formatNumber(n, lang);

  return (
    <>
      {totals.status === 'pending' ? (
        <p className="text-muted-foreground text-sm">{t('list.loading')}</p>
      ) : totals.status === 'error' ? (
        <p role="alert" className="text-destructive text-sm">
          {t('chart.loadFailed')}
        </p>
      ) : rows.length === 0 ? (
        <p data-slot="chart-empty" className="text-muted-foreground text-sm">
          {t('chart.noData')}
        </p>
      ) : (
        <>
          <div aria-hidden="true" data-slot="chart-drawing" style={{ width: '100%', height: 280 }}>
            <ResponsiveContainer
              width="100%"
              height="100%"
              initialDimension={{ width: 480, height: 280 }}
            >
              {settings.kind === 'pie' ? (
                <PieChart accessibilityLayer={false}>
                  <Pie
                    data={rows}
                    dataKey={series[0]?.key ?? 'value'}
                    nameKey="name"
                    isAnimationActive={false}
                  >
                    {rows.map((r, i) => (
                      <Cell key={r.name} fill={COLORS[i % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend />
                </PieChart>
              ) : settings.kind === 'line' ? (
                <LineChart data={rows} accessibilityLayer={false}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="name" />
                  <YAxis />
                  <Tooltip />
                  <Legend />
                  {series.map((s, i) => (
                    <Line
                      key={s.key}
                      dataKey={s.key}
                      name={seriesName(s)}
                      stroke={COLORS[i % COLORS.length]}
                      isAnimationActive={false}
                    />
                  ))}
                </LineChart>
              ) : (
                <BarChart data={rows} accessibilityLayer={false}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="name" />
                  <YAxis />
                  <Tooltip />
                  <Legend />
                  {series.map((s, i) => (
                    <Bar
                      key={s.key}
                      dataKey={s.key}
                      name={seriesName(s)}
                      fill={COLORS[i % COLORS.length]}
                      isAnimationActive={false}
                    />
                  ))}
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
          <table data-slot="chart-table" className="sr-only">
            <caption>{caption}</caption>
            <thead>
              <tr>
                <th scope="col">{pickText(groupField.name, lang)}</th>
                {series.map((s) => (
                  <th key={s.key} scope="col">
                    {seriesName(s)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: group names can repeat after formatting
                <tr key={i}>
                  <th scope="row">{r.name}</th>
                  {series.map((s) => {
                    const v = r[s.key];
                    return <td key={s.key}>{typeof v === 'number' ? fmt(s, v) : '—'}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <ConvertedNote conversion={totals.conversion} refused={totals.refused} />
      {leftOver.length > 0 ? (
        <div data-slot="chart-left-over" className="text-muted-foreground text-xs">
          <p>{t('money:totals.notDrawn')}</p>
          <ul>
            {leftOver.map((l, i) => (
              <li key={i}>{t('money:totals.group', { group: l.group, amounts: l.amounts })}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  );
}
