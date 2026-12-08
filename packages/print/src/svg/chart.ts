// Charts as SVG trees (design part 10, section 4.1): bar, stacked bar, line and pie. At most
// `PRINT_LIMITS.chartCategories` categories and `chartSeries` series. Numbers become text only
// through `spec.valueLabel`; a null value is a gap. Colours are the five CSS variables of block
// `chart`, with the same fallbacks, repeated from the sixth series on. With `dir: 'rtl'` the
// drawing is mirrored: the first category is at the end, the value axis on the start side.
// Texts are placed with `text-anchor` `start`/`end`/`middle`, which follow the writing
// direction the drawing is shown in.
import { type ChartSpec, PRINT_LIMITS, PrintLimitError, type SvgNode } from '../model.ts';

export const CHART_COLORS = [
  'var(--chart-1, #2563eb)',
  'var(--chart-2, #16a34a)',
  'var(--chart-3, #f59e0b)',
  'var(--chart-4, #dc2626)',
  'var(--chart-5, #7c3aed)',
] as const;

const TEXT = '#374151';
const GRID = '#e5e7eb';
const AXIS = '#9ca3af';
const FONT = 11;
const PAD = 8;
const LEGEND_ROW = 18;
const CATEGORY_ROW = 18;
/** A rough width of one character at `FONT`, for laying out labels without measuring. */
const CHAR = FONT * 0.6;

export const colorOf = (i: number): string =>
  CHART_COLORS[i % CHART_COLORS.length] ?? CHART_COLORS[0];

/** What the legend needs of the drawing. */
type Layout = { width: number; height: number; rtl: boolean };

const finiteOr = (n: number, fallback: number) => (Number.isFinite(n) && n > 0 ? n : fallback);

function clip(text: string, maxChars: number): string {
  const max = Math.max(1, Math.floor(maxChars));
  const chars = [...text];
  return chars.length <= max ? text : `${chars.slice(0, Math.max(1, max - 1)).join('')}…`;
}

/** The value of series `s` at category `c`; missing and non-finite values are null. */
function valueAt(spec: ChartSpec, s: number, c: number): number | null {
  const v = spec.series[s]?.values[c];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Ticks from at most `min` to at least `max`, on a 1, 2 or 5 step; 0 is always inside. */
export function niceTicks(minValue: number, maxValue: number, count = 5): number[] {
  let min = Math.min(0, minValue);
  let max = Math.max(0, maxValue);
  if (min === max) max = 1;
  const raw = (max - min) / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / magnitude;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * magnitude;
  min = Math.floor(min / step) * step;
  max = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  const steps = Math.round((max - min) / step);
  for (let i = 0; i <= steps; i++) ticks.push(Number((min + i * step).toPrecision(12)));
  return ticks;
}

/**
 * The legend: a swatch and a name per entry, filled from the start side in rows of equal
 * cells; at most about a third of the height. Returns the group and the height it takes.
 */
function legend(
  entries: { name: string; color: string }[],
  layout: Layout,
): { node: SvgNode; height: number } {
  const children: SvgNode[] = [];
  const room = layout.width - PAD * 2;
  const perRowMax = Math.max(1, Math.floor(room / 110));
  const rowsMax = Math.max(1, Math.floor((layout.height * 0.35) / LEGEND_ROW));
  const rows = Math.min(Math.ceil(entries.length / perRowMax), rowsMax);
  const perRow = Math.max(1, Math.ceil(entries.length / Math.max(1, rows)));
  const each = room / perRow;
  entries.forEach((entry, i) => {
    const offset = PAD + each * (i % perRow);
    const y = PAD + LEGEND_ROW * Math.floor(i / perRow);
    const swatchX = layout.rtl ? layout.width - offset - 10 : offset;
    const textX = layout.rtl ? swatchX - 4 : swatchX + 14;
    children.push({
      tag: 'rect',
      attrs: { x: swatchX, y, width: 10, height: 10, rx: 2, fill: entry.color },
    });
    children.push({
      tag: 'text',
      attrs: { x: textX, y: y + 9, 'font-size': FONT, fill: TEXT, 'text-anchor': 'start' },
      text: clip(entry.name, (each - 18) / CHAR),
    });
  });
  return { node: { tag: 'g', attrs: {}, children }, height: rows * LEGEND_ROW };
}

function title(spec: ChartSpec, pie: boolean): SvgNode {
  const names = (pie ? spec.series.slice(0, 1) : spec.series).map((s) => s.name);
  return { tag: 'title', attrs: {}, text: names.join(', ') };
}

function frame(spec: ChartSpec, children: SvgNode[]): SvgNode {
  const width = finiteOr(spec.widthPx, 400);
  const height = finiteOr(spec.heightPx, 240);
  return {
    tag: 'svg',
    attrs: {
      role: 'img',
      viewBox: `0 0 ${width} ${height}`,
      width,
      height,
      'font-size': FONT,
    },
    children,
  };
}

function checkLimits(spec: ChartSpec): void {
  if (spec.categories.length > PRINT_LIMITS.chartCategories) {
    throw new PrintLimitError('chartCategories', spec.categories.length);
  }
  if (spec.series.length > PRINT_LIMITS.chartSeries) {
    throw new PrintLimitError('chartSeries', spec.series.length);
  }
}

/** Bar, stacked bar and line: categories along the x axis, values up the y axis. */
function axisChart(spec: ChartSpec): SvgNode {
  const width = finiteOr(spec.widthPx, 400);
  const height = finiteOr(spec.heightPx, 240);
  const rtl = spec.dir === 'rtl';
  const nCat = spec.categories.length;
  const nSer = spec.series.length;
  const stacked = spec.kind === 'stackedBar';

  let lo = 0;
  let hi = 0;
  for (let c = 0; c < nCat; c++) {
    let up = 0;
    let down = 0;
    for (let s = 0; s < nSer; s++) {
      const v = valueAt(spec, s, c);
      if (v === null) continue;
      if (stacked) {
        if (v >= 0) up += v;
        else down += v;
      } else {
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
    }
    if (stacked) {
      lo = Math.min(lo, down);
      hi = Math.max(hi, up);
    }
  }
  const ticks = niceTicks(lo, hi);
  const tickLabels = ticks.map((t) => spec.valueLabel(t));
  const min = ticks[0] ?? 0;
  const max = ticks[ticks.length - 1] ?? 1;

  const layoutBase: Layout = { width, height, rtl };
  const key =
    nSer > 1
      ? legend(
          spec.series.map((x, i) => ({ name: x.name, color: colorOf(i) })),
          layoutBase,
        )
      : null;
  const labelWidth = Math.min(
    width * 0.4,
    Math.max(...tickLabels.map((t) => [...t].length), 1) * CHAR + PAD,
  );
  const top = PAD + (key?.height ?? 0) + FONT / 2;
  const bottom = height - PAD - CATEGORY_ROW;
  const startX = rtl ? width - PAD - labelWidth : PAD + labelWidth;
  const endX = rtl ? PAD : width - PAD;
  const sign = rtl ? -1 : 1;
  const plotWidth = Math.abs(endX - startX);
  const band = plotWidth / Math.max(1, nCat);
  const yOf = (v: number) => bottom - ((v - min) / (max - min || 1)) * (bottom - top);
  /** Physical x of a point `along` the plot measured from its start edge. */
  const xAt = (along: number) => startX + sign * along;

  const children: SvgNode[] = [title(spec, false)];
  if (key) children.push(key.node);

  // Grid lines and value labels on the start side; the label ends at the axis.
  const grid: SvgNode[] = [];
  ticks.forEach((t, i) => {
    const y = yOf(t);
    grid.push({
      tag: 'line',
      attrs: {
        x1: startX,
        y1: y,
        x2: endX,
        y2: y,
        stroke: t === 0 ? AXIS : GRID,
        'stroke-width': 1,
      },
    });
    grid.push({
      tag: 'text',
      attrs: {
        x: startX - sign * 4,
        y: y + FONT / 3,
        'font-size': FONT,
        fill: TEXT,
        'text-anchor': 'end',
      },
      text: tickLabels[i] ?? '',
    });
  });
  grid.push({
    tag: 'line',
    attrs: { x1: startX, y1: top, x2: startX, y2: bottom, stroke: AXIS, 'stroke-width': 1 },
  });
  children.push({ tag: 'g', attrs: {}, children: grid });

  // Category labels, centred under each band.
  const categories: SvgNode[] = spec.categories.map((name, c) => ({
    tag: 'text',
    attrs: {
      x: xAt(band * (c + 0.5)),
      y: bottom + FONT + 4,
      'font-size': FONT,
      fill: TEXT,
      'text-anchor': 'middle',
    },
    text: clip(name, band / CHAR),
  }));
  children.push({ tag: 'g', attrs: {}, children: categories });

  const tip = (s: number, c: number, v: number): SvgNode => ({
    tag: 'title',
    attrs: {},
    text: `${spec.series[s]?.name ?? ''}, ${spec.categories[c] ?? ''}: ${spec.valueLabel(v)}`,
  });

  if (spec.kind === 'line') {
    for (let s = 0; s < nSer; s++) {
      const color = colorOf(s);
      const parts: SvgNode[] = [];
      let run: string[] = [];
      const flush = () => {
        if (run.length > 1) {
          parts.push({
            tag: 'polyline',
            attrs: {
              points: run.join(' '),
              fill: 'none',
              stroke: color,
              'stroke-width': 2,
              'stroke-linejoin': 'round',
              'stroke-linecap': 'round',
            },
          });
        }
        run = [];
      };
      const dots: SvgNode[] = [];
      for (let c = 0; c < nCat; c++) {
        const v = valueAt(spec, s, c);
        if (v === null) {
          flush();
          continue;
        }
        const x = xAt(band * (c + 0.5));
        const y = yOf(v);
        run.push(`${round(x)},${round(y)}`);
        dots.push({
          tag: 'circle',
          attrs: { cx: x, cy: y, r: 3, fill: color },
          children: [tip(s, c, v)],
        });
      }
      flush();
      children.push({ tag: 'g', attrs: {}, children: [...parts, ...dots] });
    }
    return frame(spec, children);
  }

  const group = band * 0.8;
  const barWidth = stacked ? group : group / Math.max(1, nSer);
  const bars: SvgNode[] = [];
  for (let c = 0; c < nCat; c++) {
    const bandStart = band * c + (band - group) / 2;
    let up = 0;
    let down = 0;
    for (let s = 0; s < nSer; s++) {
      const v = valueAt(spec, s, c);
      if (v === null) continue;
      let from: number;
      let to: number;
      let along: number;
      if (stacked) {
        along = bandStart;
        if (v >= 0) {
          from = up;
          up += v;
          to = up;
        } else {
          from = down;
          down += v;
          to = down;
        }
      } else {
        along = bandStart + barWidth * s;
        from = 0;
        to = v;
      }
      const y1 = yOf(Math.max(from, to));
      const y2 = yOf(Math.min(from, to));
      // The bar covers [along, along + barWidth] from the start edge; in rtl that is leftwards.
      const x = rtl ? xAt(along + barWidth) : xAt(along);
      bars.push({
        tag: 'rect',
        attrs: { x, y: y1, width: barWidth, height: Math.max(0, y2 - y1), fill: colorOf(s) },
        children: [tip(s, c, v)],
      });
    }
  }
  children.push({ tag: 'g', attrs: {}, children: bars });
  return frame(spec, children);
}

const round = (n: number) => Math.round(n * 100) / 100;

/** A pie of the first series; null, zero and negative values are left out. */
function pieChart(spec: ChartSpec): SvgNode {
  const width = finiteOr(spec.widthPx, 400);
  const height = finiteOr(spec.heightPx, 240);
  const rtl = spec.dir === 'rtl';
  const slices: { c: number; v: number }[] = [];
  spec.categories.forEach((_, c) => {
    const v = valueAt(spec, 0, c);
    if (v !== null && v > 0) slices.push({ c, v });
  });
  const total = slices.reduce((sum, x) => sum + x.v, 0);
  const layout: Layout = { width, height, rtl };
  const children: SvgNode[] = [title(spec, true)];
  const key =
    slices.length > 0
      ? legend(
          slices.map(({ c, v }) => ({
            name: `${spec.categories[c] ?? ''} ${spec.valueLabel(v)}`,
            color: colorOf(c),
          })),
          layout,
        )
      : null;
  if (key) children.push(key.node);
  const top = PAD + (key?.height ?? 0);
  const r = Math.max(1, Math.min(width - PAD * 2, height - top - PAD) / 2);
  const cx = width / 2;
  const cy = top + (height - top - PAD) / 2;
  const tip = (c: number, v: number): SvgNode => ({
    tag: 'title',
    attrs: {},
    text: `${spec.categories[c] ?? ''}: ${spec.valueLabel(v)}`,
  });
  const drawn: SvgNode[] = [];
  if (slices.length === 1) {
    const only = slices[0];
    if (only) {
      drawn.push({
        tag: 'circle',
        attrs: { cx, cy, r, fill: colorOf(only.c) },
        children: [tip(only.c, only.v)],
      });
    }
  } else {
    // Clockwise from the top in ltr; counter-clockwise (mirrored) in rtl.
    const sign = rtl ? -1 : 1;
    const point = (angle: number) =>
      `${round(cx + sign * r * Math.sin(angle))} ${round(cy - r * Math.cos(angle))}`;
    let angle = 0;
    for (const { c, v } of slices) {
      const sweep = (v / total) * Math.PI * 2;
      const large = sweep > Math.PI ? 1 : 0;
      const d = `M ${round(cx)} ${round(cy)} L ${point(angle)} A ${round(r)} ${round(r)} 0 ${large} ${rtl ? 0 : 1} ${point(angle + sweep)} Z`;
      drawn.push({
        tag: 'path',
        attrs: { d, fill: colorOf(c), stroke: '#ffffff', 'stroke-width': 1 },
        children: [tip(c, v)],
      });
      angle += sweep;
    }
  }
  children.push({ tag: 'g', attrs: {}, children: drawn });
  return frame(spec, children);
}

/**
 * A chart as an SVG tree. Throws `PrintLimitError` over `PRINT_LIMITS.chartCategories`
 * categories or `chartSeries` series.
 */
export function chartSvg(spec: ChartSpec): SvgNode {
  checkLimits(spec);
  return spec.kind === 'pie' ? pieChart(spec) : axisChart(spec);
}
