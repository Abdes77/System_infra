// The one drawing of totals (Recharts, the tokens `chart-1` to `chart-5`, no animation), for the
// chart block and for a chart in an answer. It is hidden from a screen reader: whoever draws it
// gives the same numbers in a table.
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
import type { ChartRow, Series } from './query.ts';

const COLORS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
];

export interface ChartDrawingProps {
  kind: 'bar' | 'line' | 'pie';
  series: readonly Series[];
  rows: ChartRow[];
  seriesName(series: Series): string;
}

export function ChartDrawing({ kind, series, rows, seriesName }: ChartDrawingProps) {
  return (
    // Recharts knows no mirrored page: there the anchor of its texts turns over, and the figures of
    // the axis stand on the bars.
    <div
      aria-hidden="true"
      dir="ltr"
      data-slot="chart-drawing"
      style={{ width: '100%', height: 280 }}
    >
      <ResponsiveContainer
        width="100%"
        height="100%"
        initialDimension={{ width: 480, height: 280 }}
      >
        {kind === 'pie' ? (
          <PieChart accessibilityLayer={false}>
            <Pie
              data={rows}
              dataKey={series[0]?.key ?? 'value'}
              nameKey="name"
              isAnimationActive={false}
            >
              {rows.map((r, i) => (
                <Cell key={`${i} ${r.name}`} fill={COLORS[i % COLORS.length]} />
              ))}
            </Pie>
            <Tooltip />
            <Legend />
          </PieChart>
        ) : kind === 'line' ? (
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
  );
}
