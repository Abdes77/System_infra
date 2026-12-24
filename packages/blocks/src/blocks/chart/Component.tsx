// The chart block in the page: Recharts over `useTotals`, with a visually hidden table of the same
// numbers as its text alternative.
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
import type { BlockProps } from '../../contract.ts';
import { formatMoney, formatNumber } from '../../fields/format.ts';
import { Filling, useFilling } from '../../fields/index.ts';
import { usePageScope, useTotals } from '../../hooks.ts';
import { useWithView, ViewNotice } from '../figure/ViewGate.tsx';
import { fieldOf } from '../list/query.ts';
import { chartWithView } from '../view.ts';
import { useGroupNames } from './names.ts';
import { chartData, chartQuery, type GroupedSettings, isGrouped, type Series } from './query.ts';
import type { ChartSettings } from './settings.ts';

const COLORS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
];

/** The chart with its saved view, when it names one: the view's filter, grouping and first measure. */
export default function ChartBlock(props: BlockProps<ChartSettings>) {
  const { t } = useTranslation('records');
  const shown = useWithView(props.settings, chartWithView);
  const unavailable = t('chart.unavailable');
  if ('problem' in shown) {
    return (
      <ViewNotice slot="chart-block" id={props.id} problem={shown.problem} mismatch={unavailable} />
    );
  }
  if (!isGrouped(shown.settings)) {
    return (
      <ViewNotice slot="chart-block" id={props.id} problem="mismatch" mismatch={unavailable} />
    );
  }
  return <ChartView {...props} settings={shown.settings} />;
}

function ChartView({ id, settings }: BlockProps<GroupedSettings>) {
  const { t, i18n } = useTranslation('records');
  const lang = i18n.language;
  const { scope, recordTypes } = usePageScope();
  const type = recordTypes.find((x) => x.id === settings.typeId);
  // A custom field of the type or a system field (created, owner).
  const group = type ? fieldOf(type, settings.groupBy.field) : undefined;
  const measureField = type?.fields.find((f) => f.id === settings.measure.field);
  const query = chartQuery(settings, scope);
  const totals = useTotals(query);
  const filling = useFilling(totals, JSON.stringify(query));
  const name = useGroupNames(group?.field, totals.groups, settings.groupBy.period);
  const unavailable =
    !type ||
    !group ||
    (settings.measure.fn !== 'count' &&
      (!measureField || !FIELD_TYPES[measureField.type]?.totalable));
  if (unavailable) {
    return (
      <section data-slot="chart-block" data-block-id={id} className="text-muted-foreground">
        {t('chart.unavailable')}
      </section>
    );
  }
  const groupLabel = group.system
    ? t(`list.system.${group.ref}`)
    : pickText(group.name ?? {}, lang) || group.ref;
  const caption =
    pickText(settings.label ?? {}, lang) ||
    (measureField ? pickText(measureField.name, lang) : t('figure.count'));
  const { series, rows } = chartData(totals.groups, name);
  const seriesName = (s: Series) => (s.currency ? `${caption} (${s.currency})` : caption);
  const fmt = (s: Series, n: number) =>
    s.currency ? formatMoney({ currency: s.currency, amount: n }, lang) : formatNumber(n, lang);

  return (
    <section data-slot="chart-block" data-block-id={id} className="flex flex-col gap-2">
      <h3 className="font-medium text-sm">{caption}</h3>
      {filling ? (
        <Filling onRetry={() => totals.refetch?.()} />
      ) : totals.status === 'pending' ? (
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
                    {rows.map((_, i) => (
                      // By position: two groups may have the same name.
                      <Cell key={i} fill={COLORS[i % COLORS.length]} />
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
                <th scope="col">{groupLabel}</th>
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
    </section>
  );
}
