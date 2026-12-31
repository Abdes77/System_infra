// One metric per day as a small bar chart. The drawing is for the eye only; the same numbers stand
// in a table behind a button, for everybody. The drawing follows the one of the usage tab
// (apps/admin/src/views/tenants/usage.tsx).
import { useTranslation } from '@erp/i18n';
import { Button, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@erp/ui';
import { useId, useState } from 'react';

export interface MetricPoint {
  /** `YYYY-MM-DD`. */
  day: string;
  value: number;
}

export interface MetricChartProps {
  /** The name of the metric, already translated. */
  label: string;
  points: readonly MetricPoint[];
  /** A value as text; a plain number in the language of the screen when left out. */
  format?: (value: number) => string;
}

const HEIGHT = 40;

function Bars({ points }: { points: readonly MetricPoint[] }) {
  // Only a series without any value above zero has no highest bar to measure the others by.
  const max = Math.max(0, ...points.map((p) => p.value)) || 1;
  const width = 100 / points.length;
  return (
    <svg
      viewBox={`0 0 100 ${HEIGHT}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
      className="h-24 w-full border-b text-primary"
    >
      {points.map((p, i) => {
        const height = (Math.max(0, p.value) / max) * (HEIGHT - 2);
        return (
          <rect
            key={p.day}
            data-day={p.day}
            x={i * width + width * 0.1}
            y={HEIGHT - height}
            width={width * 0.8}
            height={height}
            fill="currentColor"
          />
        );
      })}
    </svg>
  );
}

export function MetricChart({ label, points, format }: MetricChartProps) {
  const { t, i18n } = useTranslation('admin');
  const id = useId();
  const [open, setOpen] = useState(false);
  const number = new Intl.NumberFormat(i18n.language);
  const show = format ?? ((value: number) => number.format(value));

  return (
    <figure
      data-care-part="care-part:metric-chart"
      aria-labelledby={`${id}-label`}
      className="m-0 flex min-w-0 flex-col gap-2 rounded-xl border bg-card p-4 text-card-foreground"
    >
      <figcaption id={`${id}-label`} className="text-sm font-medium wrap-anywhere">
        {label}
      </figcaption>
      {points.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">{t('careParts.chart.none')}</p>
      ) : (
        <>
          {/* Time runs one way in the drawing, so its first and last day keep that way too. */}
          <div aria-hidden="true" dir="ltr">
            <Bars points={points} />
            <div className="flex justify-between gap-2 pt-1 text-xs text-muted-foreground tabular-nums">
              <span>{points[0]?.day}</span>
              {points.length > 1 ? <span>{points.at(-1)?.day}</span> : null}
            </div>
          </div>
          <Button
            id={`${id}-button`}
            type="button"
            variant="outline"
            aria-expanded={open}
            aria-controls={open ? `${id}-table` : undefined}
            // Several charts stand on one page: the name of the button says which one it opens.
            aria-labelledby={`${id}-button ${id}-label`}
            onClick={() => setOpen(!open)}
            className="min-h-11 self-start"
          >
            {t('careParts.chart.table')}
          </Button>
          {open ? (
            <Table id={`${id}-table`} aria-labelledby={`${id}-label`}>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">{t('careParts.chart.day')}</TableHead>
                  <TableHead scope="col" className="text-end">
                    {label}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {points.map((p) => (
                  <TableRow key={p.day} data-day={p.day}>
                    <TableCell className="tabular-nums">{p.day}</TableCell>
                    <TableCell className="text-end tabular-nums">{show(p.value)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : null}
        </>
      )}
    </figure>
  );
}
