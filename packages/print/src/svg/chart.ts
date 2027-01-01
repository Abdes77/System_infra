// Charts as SVG trees (design part 10, section 4.1): bar, stacked bar, line and pie. At most
// `PRINT_LIMITS.chartCategories` categories and `chartSeries` series. Numbers become text only
// through `spec.valueLabel`; a null value is a gap. Colours are the five CSS variables of block
// `chart`, with the same fallbacks, repeated from the sixth series on. With `dir: 'rtl'` the
// drawing is mirrored: the first category is at the end, the value axis on the start side.
// Texts are placed with `text-anchor` `start`/`end`/`middle`, which follow the writing
// direction the drawing is shown in. `ink` and `marks` are for a drawing on a page: without them
// it is, byte for byte, the one on paper (test/svg.test.ts).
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
/** A rough width of one character of the size 1, for laying out labels without measuring. */
const CHAR = 0.6;
/** The size of the texts, and the width below which the legend stands under it, with `marks`. */
const MARKS_FONT = 13;
const MARKS_NARROW = 480;
/** The dash of each line with `marks`; the first is whole. Two lines of one colour differ clearly. */
const DASHES = ['', '8 4', '2 4', '10 4 2 4', '16 5', '5 7', '12 4 2 4 2 4', '18 3 4 3'];

export const colorOf = (i: number): string =>
  CHART_COLORS[i % CHART_COLORS.length] ?? CHART_COLORS[0];

/** A, B, … Z, AA, …: what tells a series or a slice without its colour. */
const letterOf = (i: number): string =>
  (i >= 26 ? letterOf(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));

/** Size, direction, colours and marks of one drawing. */
type Layout = {
  width: number;
  height: number;
  rtl: boolean;
  text: string;
  grid: string;
  axis: string;
  /** What the drawing stands on: between slices and segments, and behind a letter on them. */
  ground: string;
  font: number;
  char: number;
  marks: boolean;
  /** The legend stands under the drawing. */
  under: boolean;
};

function layoutOf(spec: ChartSpec): Layout {
  const width = finiteOr(spec.widthPx, 400);
  const marks = spec.marks === true;
  const font = marks ? MARKS_FONT : FONT;
  return {
    width,
    height: finiteOr(spec.heightPx, 240),
    rtl: spec.dir === 'rtl',
    text: spec.ink?.text ?? TEXT,
    grid: spec.ink?.grid ?? GRID,
    axis: spec.ink?.axis ?? AXIS,
    ground: spec.ink ? 'var(--card, #ffffff)' : '#ffffff',
    font,
    char: font * CHAR,
    marks,
    under: marks && width < MARKS_NARROW,
  };
}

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

/** Room for the letter of an entry in the legend. */
const letterRoom = (letter: string) => (letter === '' ? 0 : 4 + 9 * letter.length);

/**
 * The legend: a swatch and a name per entry, filled from the start side in rows of equal
 * cells; at most about a third of the height. Returns the group and the height it takes. With
 * `marks` each entry has its letter, a line its dash, and the cells are as wide as the longest name;
 * a `value` after a name is then kept whole and the name cut.
 */
function legend(
  entries: { name: string; color: string; letter: string; dash?: string; value?: string }[],
  layout: Layout,
): { node: SvgNode; height: number } {
  const { marks, rtl, font, char } = layout;
  const children: SvgNode[] = [];
  const room = layout.width - PAD * 2;
  const lines = entries.some((e) => e.dash !== undefined);
  const swatch = lines ? 24 : 10;
  const lead = swatch + 8 + Math.max(0, ...entries.map((e) => letterRoom(e.letter)));
  const longest = Math.max(0, ...entries.map((e) => [...wordsOf(e)].length)) * char;
  const cell = marks ? Math.min(room, Math.max(110, longest + lead + 8)) : 110;
  const perRowMax = Math.max(1, Math.floor(room / cell));
  const rowsMax = Math.max(1, Math.floor((layout.height * 0.35) / LEGEND_ROW));
  const rows = Math.min(Math.ceil(entries.length / perRowMax), rowsMax);
  const perRow = Math.max(1, Math.ceil(entries.length / Math.max(1, rows)));
  const each = room / perRow;
  const height = rows * LEGEND_ROW;
  const top = layout.under ? layout.height - height : PAD;
  const sign = rtl ? -1 : 1;
  entries.forEach((entry, i) => {
    const offset = PAD + each * (i % perRow);
    const y = top + LEGEND_ROW * Math.floor(i / perRow);
    const swatchX = rtl ? layout.width - offset - swatch : offset;
    const textX = rtl ? swatchX - 4 : swatchX + swatch + 4;
    const baseline = y + 9 + (font - FONT) / 2;
    children.push(
      entry.dash === undefined
        ? {
            tag: 'rect',
            attrs: { x: swatchX, y, width: 10, height: 10, rx: marks ? 3 : 2, fill: entry.color },
          }
        : {
            tag: 'line',
            attrs: {
              x1: swatchX,
              y1: y + 5,
              x2: swatchX + swatch,
              y2: y + 5,
              stroke: entry.color,
              'stroke-width': 2,
              ...dashed(entry.dash),
            },
          },
    );
    if (entry.letter !== '') {
      children.push({
        tag: 'text',
        attrs: {
          x: textX,
          y: baseline,
          'font-size': font,
          'font-weight': 'bold',
          fill: layout.text,
          'text-anchor': 'start',
        },
        text: entry.letter,
      });
    }
    children.push({
      tag: 'text',
      attrs: {
        x: textX + sign * letterRoom(entry.letter),
        y: baseline,
        'font-size': font,
        fill: layout.text,
        'text-anchor': 'start',
      },
      text: words(entry, Math.floor((each - lead) / char), marks),
    });
  });
  return { node: { tag: 'g', attrs: {}, children }, height };
}

const wordsOf = ({ name, value }: { name: string; value?: string }): string =>
  value === undefined ? name : `${name} ${value}`;

/** An entry in at most `max` characters; an amount cut in the middle would read as another one. */
function words(entry: { name: string; value?: string }, max: number, marks: boolean): string {
  const { name, value } = entry;
  const left = max - [...(value ?? '')].length - 1;
  return marks && value !== undefined && left >= 2
    ? `${clip(name, left)} ${value}`
    : clip(wordsOf(entry), max);
}

const dashed = (dash: string): SvgNode['attrs'] =>
  dash === '' ? {} : { 'stroke-dasharray': dash };

/** The letter of a mark around its middle, on a ground of its own so that it reads on any colour. */
const BADGE = 16;
const badgeWidth = (letter: string) => BADGE + 9 * (letter.length - 1);
function badge(letter: string, x: number, y: number, layout: Layout): SvgNode[] {
  const width = badgeWidth(letter);
  return [
    {
      tag: 'rect',
      attrs: {
        x: x - width / 2,
        y: y - BADGE / 2,
        width,
        height: BADGE,
        rx: 4,
        fill: layout.ground,
      },
    },
    loose(letter, x, y + layout.font * 0.36, layout),
  ];
}
/** The letter of a mark beside it, centred on `x`. */
const loose = (letter: string, x: number, y: number, layout: Layout): SvgNode => ({
  tag: 'text',
  attrs: {
    x,
    y,
    'font-size': layout.font,
    'font-weight': 'bold',
    fill: layout.text,
    'text-anchor': 'middle',
  },
  text: letter,
});

function title(spec: ChartSpec, pie: boolean): SvgNode {
  const names = (pie ? spec.series.slice(0, 1) : spec.series).map((s) => s.name);
  return { tag: 'title', attrs: {}, text: names.join(', ') };
}

function frame({ width, height, font }: Layout, children: SvgNode[]): SvgNode {
  return {
    tag: 'svg',
    attrs: {
      role: 'img',
      viewBox: `0 0 ${width} ${height}`,
      width,
      height,
      'font-size': font,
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

/** The most characters of a category that is given room of its own; a longer one is cut. */
const NAME_CHARS = 16;

/**
 * The categories in the rows they are written in: one, or with `marks` two for names wider than
 * `band`, each parted at the space nearest its middle.
 */
function categoryNames(
  spec: ChartSpec,
  { marks, char }: Layout,
  band: number,
): { of: string[][]; rows: number; longest: number } {
  const length = (names: string[][]) =>
    Math.max(1, ...names.flat().map((part) => Math.min(NAME_CHARS, [...part].length)));
  const whole = spec.categories.map((name) => [name]);
  const wide = Math.max(0, ...spec.categories.map((name) => [...name].length)) * char + 6 > band;
  if (!marks || !wide || !spec.categories.some((name) => name.trim().includes(' '))) {
    return { of: whole, rows: 1, longest: length(whole) };
  }
  const parted = spec.categories.map((name) => {
    const words = name.trim().split(' ');
    const cuts = words
      .slice(1)
      .map((_, i) => [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')]);
    const size = (parts: string[]) => Math.max(...parts.map((part) => part.length));
    return cuts.sort((a, b) => size(a) - size(b))[0] ?? [name];
  });
  return { of: parted, rows: 2, longest: length(parted) };
}

/** Bar, stacked bar and line: categories along the x axis, values up the y axis. */
function axisChart(spec: ChartSpec): SvgNode {
  const layout = layoutOf(spec);
  const { width, height, rtl, font, char, marks, under } = layout;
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

  // One series needs neither a legend nor a letter.
  const lettered = marks && nSer > 1;
  const isLine = spec.kind === 'line';
  const dashOf = (s: number) => DASHES[s % DASHES.length] ?? '';
  const key =
    nSer > 1
      ? legend(
          spec.series.map((x, i) => ({
            name: x.name,
            color: colorOf(i),
            letter: lettered ? letterOf(i) : '',
            ...(lettered && isLine ? { dash: dashOf(i) } : {}),
          })),
          layout,
        )
      : null;
  const keyHeight = key?.height ?? 0;
  const labelWidth = Math.min(
    width * 0.4,
    Math.max(...tickLabels.map((t) => [...t].length), 1) * char + PAD,
  );
  const top = PAD + (under ? 0 : keyHeight) + font / 2;
  // The letters of the lines stand past their last point.
  const tail = lettered && isLine ? 14 : 0;
  const names = categoryNames(spec, layout, (width - PAD * 2 - tail) / Math.max(1, nCat));
  const bottom = height - PAD - CATEGORY_ROW * names.rows - (under ? keyHeight : 0);
  const startX = rtl ? width - PAD - labelWidth : PAD + labelWidth;
  const endX = rtl ? PAD + tail : width - PAD - tail;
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
        stroke: t === 0 ? layout.axis : layout.grid,
        'stroke-width': 1,
      },
    });
    grid.push({
      tag: 'text',
      attrs: {
        x: startX - sign * 4,
        y: y + font / 3,
        'font-size': font,
        fill: layout.text,
        'text-anchor': 'end',
      },
      text: tickLabels[i] ?? '',
    });
  });
  grid.push({
    tag: 'line',
    attrs: { x1: startX, y1: top, x2: startX, y2: bottom, stroke: layout.axis, 'stroke-width': 1 },
  });
  children.push({ tag: 'g', attrs: {}, children: grid });

  // Category labels, centred under each band. With `marks` only as many as have room to be read.
  const every = marks ? Math.max(1, Math.ceil((names.longest * char + 6) / band)) : 1;
  const categories: SvgNode[] = [];
  names.of.forEach((parts, c) => {
    const along = band * (c + 0.5);
    const texts = parts.map((part) => clip(part, (band * every - (marks ? 6 : 0)) / char));
    const half = (Math.max(...texts.map((text) => [...text].length)) * char) / 2;
    if (c % every !== 0 || (every > 1 && c > 0 && along + half > plotWidth + tail + PAD)) return;
    texts.forEach((text, row) => {
      categories.push({
        tag: 'text',
        attrs: {
          x: xAt(along),
          y: bottom + font + 4 + CATEGORY_ROW * row,
          'font-size': font,
          fill: layout.text,
          'text-anchor': 'middle',
        },
        text,
      });
    });
  });
  children.push({ tag: 'g', attrs: {}, children: categories });

  const tip = (s: number, c: number, v: number): SvgNode => ({
    tag: 'title',
    attrs: {},
    text: `${spec.series[s]?.name ?? ''}, ${spec.categories[c] ?? ''}: ${spec.valueLabel(v)}`,
  });

  if (isLine) {
    const ends: { s: number; c: number; y: number }[] = [];
    for (let s = 0; s < nSer; s++) {
      const color = colorOf(s);
      const dash = lettered ? dashOf(s) : '';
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
              // A round end would fill the gaps of a dash.
              'stroke-linecap': dash === '' ? 'round' : 'butt',
              ...dashed(dash),
            },
          });
        }
        run = [];
      };
      const dots: SvgNode[] = [];
      let end: { s: number; c: number; y: number } | null = null;
      for (let c = 0; c < nCat; c++) {
        const v = valueAt(spec, s, c);
        if (v === null) {
          flush();
          continue;
        }
        const x = xAt(band * (c + 0.5));
        const y = yOf(v);
        run.push(`${round(x)},${round(y)}`);
        end = { s, c, y };
        dots.push({
          tag: 'circle',
          attrs: { cx: x, cy: y, r: 3, fill: color },
          children: [tip(s, c, v)],
        });
      }
      flush();
      if (end) ends.push(end);
      children.push({ tag: 'g', attrs: {}, children: [...parts, ...dots] });
    }
    if (lettered) {
      const letters = apart(ends, font, bottom).map(({ s, c, y }) =>
        loose(letterOf(s), xAt(band * (c + 0.5) + 12), y + font * 0.36, layout),
      );
      children.push({ tag: 'g', attrs: {}, children: letters });
    }
    return frame(layout, children);
  }

  const group = band * 0.8;
  const barWidth = stacked ? group : group / Math.max(1, nSer);
  const bars: SvgNode[] = [];
  const letters: SvgNode[] = [];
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
        attrs: {
          x,
          y: y1,
          width: barWidth,
          height: Math.max(0, y2 - y1),
          fill: colorOf(s),
          // Two segments meet with a line between them, whatever their colours.
          ...(marks && stacked ? { stroke: layout.ground, 'stroke-width': 1 } : {}),
        },
        children: [tip(s, c, v)],
      });
      if (!lettered) continue;
      const letter = letterOf(s);
      const middle = x + barWidth / 2;
      if (barWidth >= badgeWidth(letter) + 2 && y2 - y1 >= BADGE + 2) {
        letters.push(...badge(letter, middle, (y1 + y2) / 2, layout));
      } else if (!stacked && barWidth >= 10) {
        // Too low a bar has its letter at its end, when there is room before the category.
        if (v >= 0) letters.push(loose(letter, middle, y1 - 3, layout));
        else if (y2 + font <= bottom) letters.push(loose(letter, middle, y2 + font - 1, layout));
      }
    }
  }
  children.push({ tag: 'g', attrs: {}, children: bars });
  if (letters.length > 0) children.push({ tag: 'g', attrs: {}, children: letters });
  return frame(layout, children);
}

const round = (n: number) => Math.round(n * 100) / 100;

/** The ends of lines moved up and down until the letters of one category do not cover each other. */
function apart<T extends { c: number; y: number }>(ends: T[], step: number, bottom: number): T[] {
  const sorted = ends.map((end) => ({ ...end })).sort((a, b) => a.c - b.c || a.y - b.y);
  sorted.forEach((end, i) => {
    const above = sorted[i - 1];
    if (above?.c === end.c) end.y = Math.max(end.y, above.y + step);
  });
  for (let i = sorted.length - 1; i >= 0; i--) {
    const end = sorted[i];
    const below = sorted[i + 1];
    if (end) end.y = Math.min(end.y, below?.c === end.c ? below.y - step : bottom);
  }
  return sorted;
}

/** A pie of the first series; null, zero and negative values are left out. */
function pieChart(spec: ChartSpec): SvgNode {
  const layout = layoutOf(spec);
  const { width, height, rtl, marks, under } = layout;
  const slices: { c: number; v: number }[] = [];
  spec.categories.forEach((_, c) => {
    const v = valueAt(spec, 0, c);
    if (v !== null && v > 0) slices.push({ c, v });
  });
  const total = slices.reduce((sum, x) => sum + x.v, 0);
  const children: SvgNode[] = [title(spec, true)];
  const key =
    slices.length > 0
      ? legend(
          slices.map(({ c, v }) => ({
            name: spec.categories[c] ?? '',
            value: spec.valueLabel(v),
            color: colorOf(c),
            letter: marks ? letterOf(c) : '',
          })),
          layout,
        )
      : null;
  if (key) children.push(key.node);
  const top = PAD + (under ? 0 : (key?.height ?? 0));
  const end = PAD + (under ? (key?.height ?? 0) : 0);
  const r = Math.max(1, Math.min(width - PAD * 2, height - top - end) / 2);
  const cx = width / 2;
  const cy = top + (height - top - end) / 2;
  const tip = (c: number, v: number): SvgNode => ({
    tag: 'title',
    attrs: {},
    text: `${spec.categories[c] ?? ''}: ${spec.valueLabel(v)}`,
  });
  const drawn: SvgNode[] = [];
  const letters: SvgNode[] = [];
  if (slices.length === 1) {
    const only = slices[0];
    if (only) {
      drawn.push({
        tag: 'circle',
        attrs: { cx, cy, r, fill: colorOf(only.c) },
        children: [tip(only.c, only.v)],
      });
      if (marks) letters.push(...badge(letterOf(only.c), cx, cy, layout));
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
        attrs: { d, fill: colorOf(c), stroke: layout.ground, 'stroke-width': 1 },
        children: [tip(c, v)],
      });
      // In the middle of its slice, where the slice is wide enough for it.
      const at = r * 0.7;
      const wide = 2 * at * Math.sin(Math.min(sweep, Math.PI) / 2);
      if (marks && wide >= badgeWidth(letterOf(c)) + 4) {
        const half = angle + sweep / 2;
        const x = cx + sign * at * Math.sin(half);
        letters.push(...badge(letterOf(c), x, cy - at * Math.cos(half), layout));
      }
      angle += sweep;
    }
  }
  children.push({ tag: 'g', attrs: {}, children: drawn });
  if (letters.length > 0) children.push({ tag: 'g', attrs: {}, children: letters });
  return frame(layout, children);
}

/**
 * A chart as an SVG tree. Throws `PrintLimitError` over `PRINT_LIMITS.chartCategories`
 * categories or `chartSeries` series.
 */
export function chartSvg(spec: ChartSpec): SvgNode {
  checkLimits(spec);
  return spec.kind === 'pie' ? pieChart(spec) : axisChart(spec);
}
