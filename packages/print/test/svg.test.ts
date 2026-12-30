// @erp/print/svg: charts as SVG trees (kinds, limits, mirroring in rtl, gaps, colours) and the
// serializer's allow-list: forbidden tags, attributes and values are dropped, text is escaped.
import { describe, expect, it } from 'vitest';
import { type ChartSpec, PRINT_LIMITS, PrintLimitError, type SvgNode } from '../src/index.ts';
import { barcodeSvg, chartSvg, SVG_ATTRIBUTES, SVG_TAGS, svgToString } from '../src/svg/index.ts';

const KINDS = ['bar', 'stackedBar', 'line', 'pie'] as const;

function spec(over: Partial<ChartSpec> = {}): ChartSpec {
  return {
    kind: 'bar',
    categories: ['Jan', 'Feb', 'Mar', 'Apr'],
    series: [
      { name: 'Sales', values: [10, 20, null, 5] },
      { name: 'Costs', values: [4, -3, 6, 2] },
    ],
    widthPx: 480,
    heightPx: 260,
    dir: 'ltr',
    valueLabel: (n) => `${n} EUR`,
    ...over,
  };
}

function walk(node: SvgNode, out: SvgNode[] = []): SvgNode[] {
  out.push(node);
  for (const child of node.children ?? []) walk(child, out);
  return out;
}

/** Bars and points: the marks that carry a `title` child naming series and category. */
function marks(node: SvgNode, series: string) {
  return walk(node)
    .filter((n) => (n.tag === 'rect' || n.tag === 'circle') && n.children?.[0]?.tag === 'title')
    .map((n) => ({ node: n, tip: n.children?.[0]?.text ?? '' }))
    .filter((m) => m.tip.startsWith(`${series}, `));
}

/** The horizontal centre of a bar or point. */
function centreX(n: SvgNode): number {
  if (n.tag === 'circle') return Number(n.attrs.cx);
  return Number(n.attrs.x) + Number(n.attrs.width) / 2;
}

describe('chartSvg', () => {
  it.each(KINDS)('%s gives an svg tree with a title naming the series', (kind) => {
    const tree = chartSvg(spec({ kind }));
    expect(tree.tag).toBe('svg');
    const title = tree.children?.find((c) => c.tag === 'title');
    expect(title?.text).toBe(kind === 'pie' ? 'Sales' : 'Sales, Costs');
    expect(svgToString(tree)).toMatch(/^<svg [^>]*><title>/);
  });

  it('refuses more categories or series than the limits with PrintLimitError', () => {
    const many = Array.from({ length: PRINT_LIMITS.chartCategories + 1 }, (_, i) => `c${i}`);
    const ok = Array.from({ length: PRINT_LIMITS.chartCategories }, (_, i) => `c${i}`);
    expect(() => chartSvg(spec({ categories: ok }))).not.toThrow();
    try {
      chartSvg(spec({ categories: many }));
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(PrintLimitError);
      expect((e as PrintLimitError).limit).toBe('chartCategories');
    }
    const series = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ name: `s${i}`, values: [1, 2, 3, 4] }));
    expect(() => chartSvg(spec({ series: series(PRINT_LIMITS.chartSeries) }))).not.toThrow();
    for (const kind of KINDS) {
      expect(() => chartSvg(spec({ kind, series: series(PRINT_LIMITS.chartSeries + 1) }))).toThrow(
        PrintLimitError,
      );
    }
  });

  it.each(['bar', 'stackedBar', 'line'] as const)(
    '%s puts the first category at the end in rtl and at the start in ltr',
    (kind) => {
      for (const dir of ['ltr', 'rtl'] as const) {
        const sales = marks(chartSvg(spec({ kind, dir })), 'Sales');
        const first = sales.find((m) => m.tip.startsWith('Sales, Jan:'));
        const last = sales.find((m) => m.tip.startsWith('Sales, Apr:'));
        expect(first && last).toBeTruthy();
        const a = centreX(first?.node as SvgNode);
        const b = centreX(last?.node as SvgNode);
        if (dir === 'rtl') expect(a).toBeGreaterThan(b);
        else expect(a).toBeLessThan(b);
      }
    },
  );

  it('puts the value axis on the start side: left in ltr, right in rtl', () => {
    for (const dir of ['ltr', 'rtl'] as const) {
      const tree = chartSvg(spec({ dir }));
      const width = Number(tree.attrs.width);
      const labels = walk(tree).filter((n) => n.tag === 'text' && n.text?.endsWith(' EUR'));
      expect(labels.length).toBeGreaterThan(1);
      for (const l of labels) {
        if (dir === 'ltr') expect(Number(l.attrs.x)).toBeLessThan(width / 2);
        else expect(Number(l.attrs.x)).toBeGreaterThan(width / 2);
      }
    }
  });

  it('mirrors the pie in rtl: the first slice runs counter-clockwise', () => {
    const pieSpec = spec({ kind: 'pie', series: [{ name: 'Share', values: [1, 1, 1, 1] }] });
    const endX = (dir: 'ltr' | 'rtl') => {
      const tree = chartSvg({ ...pieSpec, dir });
      const slice = walk(tree).find((n) => n.tag === 'path');
      // "M cx cy L x0 y0 A r r 0 large sweep x1 y1 Z": the end point of the first slice.
      const nums =
        String(slice?.attrs.d)
          .match(/-?\d+(\.\d+)?/g)
          ?.map(Number) ?? [];
      return { cx: nums[0] ?? 0, x1: nums[nums.length - 2] ?? 0 };
    };
    const ltr = endX('ltr');
    const rtl = endX('rtl');
    expect(ltr.x1).toBeGreaterThan(ltr.cx);
    expect(rtl.x1).toBeLessThan(rtl.cx);
  });

  it('uses start/end/middle anchors only, never physical words', () => {
    for (const kind of KINDS) {
      for (const dir of ['ltr', 'rtl'] as const) {
        const anchors = walk(chartSvg(spec({ kind, dir })))
          .map((n) => n.attrs['text-anchor'])
          .filter((a) => a !== undefined);
        expect(anchors.length).toBeGreaterThan(0);
        for (const a of anchors) expect(['start', 'end', 'middle']).toContain(a);
      }
    }
  });

  it('writes axis and value texts through valueLabel', () => {
    const tree = chartSvg(spec({ valueLabel: (n) => `<${n}>` }));
    const texts = walk(tree)
      .map((n) => n.text ?? '')
      .filter(Boolean);
    expect(texts).toContain('<0>');
    expect(texts).toContain('Sales, Jan: <10>');
    expect(svgToString(tree)).toContain('&lt;10&gt;');
  });

  it('leaves a gap for a null value', () => {
    const bars = marks(chartSvg(spec()), 'Sales');
    expect(bars.map((m) => m.tip)).toEqual([
      'Sales, Jan: 10 EUR',
      'Sales, Feb: 20 EUR',
      'Sales, Apr: 5 EUR',
    ]);
    const line = chartSvg(spec({ kind: 'line' }));
    const salesColour = 'var(--chart-1, #2563eb)';
    const lines = walk(line).filter((n) => n.tag === 'polyline' && n.attrs.stroke === salesColour);
    // Jan-Feb is one run; Apr stands alone after the gap and is drawn as a point only.
    expect(lines).toHaveLength(1);
    expect(String(lines[0]?.attrs.points).split(' ')).toHaveLength(2);
    expect(marks(line, 'Sales')).toHaveLength(3);
  });

  it('draws a pie of the first series without null and negative values', () => {
    const tree = chartSvg(
      spec({
        kind: 'pie',
        series: [
          { name: 'Share', values: [3, null, -2, 5] },
          { name: 'Ignored', values: [100, 100, 100, 100] },
        ],
      }),
    );
    const slices = walk(tree).filter((n) => n.tag === 'path');
    expect(slices.map((s) => s.children?.[0]?.text)).toEqual(['Jan: 3 EUR', 'Apr: 5 EUR']);
  });

  it('uses the five chart colours of block chart, repeated from the sixth series on', () => {
    const series = Array.from({ length: 7 }, (_, i) => ({ name: `s${i}`, values: [i + 1] }));
    const tree = chartSvg(spec({ categories: ['only'], series }));
    const colours = series.map((s) => marks(tree, s.name)[0]?.node.attrs.fill);
    expect(colours).toEqual([
      'var(--chart-1, #2563eb)',
      'var(--chart-2, #16a34a)',
      'var(--chart-3, #f59e0b)',
      'var(--chart-4, #dc2626)',
      'var(--chart-5, #7c3aed)',
      'var(--chart-1, #2563eb)',
      'var(--chart-2, #16a34a)',
    ]);
  });

  it('keeps every attribute of its own drawings through svgToString', () => {
    for (const kind of KINDS) {
      for (const dir of ['ltr', 'rtl'] as const) {
        const tree = chartSvg(spec({ kind, dir }));
        const attrCount = walk(tree).reduce((n, node) => n + Object.keys(node.attrs).length, 0);
        const written = svgToString(tree).match(/ [a-zA-Z0-9-]+="/g) ?? [];
        expect(written).toHaveLength(attrCount);
      }
    }
  });
});

/** Every member of a drawing that a change of `chartSvg` could move, by name. */
const PAPER: Record<string, Partial<ChartSpec>> = {
  'two series with a gap and a negative value': {},
  'one series': { series: [{ name: 'Sales', values: [10, 20, null, 5] }] },
  'eight series': {
    series: Array.from({ length: 8 }, (_, i) => ({
      name: `Series ${i + 1}`,
      values: [i, 8 - i, null, -i],
    })),
  },
  'nothing, on a narrow sheet': { categories: [], series: [], widthPx: 320, heightPx: 200 },
};

describe('the drawing on paper', () => {
  // The snapshot was written by the code before `ink` and `marks` (TUI10S15).
  it.each(Object.keys(PAPER))('%s: without `ink` and `marks` it is what it was', (name) => {
    for (const kind of KINDS) {
      for (const dir of ['ltr', 'rtl'] as const) {
        const tree = chartSvg(spec({ ...PAPER[name], kind, dir }));
        expect(svgToString(tree)).toMatchSnapshot(`${kind} ${dir}`);
        expect(chartSvg(spec({ ...PAPER[name], kind, dir, marks: false }))).toEqual(tree);
      }
    }
  });
});

describe('the drawing on a page', () => {
  const ink = { text: 'var(--a)', grid: 'var(--b)', axis: 'var(--c)' };
  const many = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ name: `s${i}`, values: [40, 50, 60, 70 + i] }));
  const page = (over: Partial<ChartSpec> = {}) =>
    chartSvg(spec({ marks: true, ink, widthPx: 900, heightPx: 400, ...over }));
  /** The letters of the drawing: those of the legend first. */
  const letters = (tree: SvgNode) =>
    walk(tree)
      .filter((n) => n.tag === 'text' && n.attrs['font-weight'] === 'bold')
      .map((n) => n.text);
  const count = (tree: SvgNode, letter: string) => letters(tree).filter((l) => l === letter).length;

  it('with `ink` alone only the colours of texts and lines are others', () => {
    for (const kind of KINDS) {
      const paper = svgToString(chartSvg(spec({ kind })));
      const inked = JSON.stringify(chartSvg(spec({ kind, ink })));
      expect(inked).not.toMatch(/#374151|#e5e7eb|#9ca3af/);
      const back = JSON.parse(
        inked
          .replaceAll('var(--a)', '#374151')
          .replaceAll('var(--b)', '#e5e7eb')
          .replaceAll('var(--c)', '#9ca3af')
          .replaceAll('var(--card, #ffffff)', '#ffffff'),
      ) as SvgNode;
      expect(svgToString(back)).toBe(paper);
    }
  });

  it.each(['bar', 'stackedBar', 'line'] as const)(
    '%s: each of eight series has its letter in the legend and on the drawing',
    (kind) => {
      for (const dir of ['ltr', 'rtl'] as const) {
        const tree = page({ kind, dir, series: many(8) });
        expect(letters(tree).slice(0, 8)).toEqual([...'ABCDEFGH']);
        for (const letter of 'ABCDEFGH') expect(count(tree, letter), letter).toBeGreaterThan(1);
      }
    },
  );

  it('a line has a dash of its own, in the legend too', () => {
    const tree = page({ kind: 'line', series: many(8) });
    const dashes = walk(tree)
      .filter((n) => n.tag === 'polyline')
      .map((n) => n.attrs['stroke-dasharray']);
    expect(new Set(dashes).size).toBe(8);
    const legend = tree.children?.[1] as SvgNode;
    expect(
      walk(legend).flatMap((n) => (n.tag === 'line' ? [n.attrs['stroke-dasharray']] : [])),
    ).toEqual(dashes);
  });

  it('the letters of lines that end at one place do not cover each other', () => {
    const same = Array.from({ length: 8 }, (_, i) => ({ name: `s${i}`, values: [1, 2, 3, 0] }));
    const tree = page({ kind: 'line', series: same });
    const ends = (tree.children?.at(-1)?.children ?? []).map((n) => Number(n.attrs.y));
    expect(ends).toHaveLength(8);
    const sorted = [...ends].sort((a, b) => a - b);
    sorted.slice(1).forEach((y, i) => {
      expect(y - (sorted[i] ?? 0)).toBeGreaterThanOrEqual(12.99);
    });
  });

  it('a slice has its letter, a slice too narrow for it only in the legend', () => {
    const tree = page({ kind: 'pie', series: [{ name: 'Share', values: [50, 49, 1, null] }] });
    expect(letters(tree)).toEqual(['A', 'B', 'C', 'A', 'B']);
  });

  it('a bar too narrow for a letter has none, and the legend has all', () => {
    const tree = page({ widthPx: 200, series: many(8) });
    expect(letters(tree)).toEqual([...'ABCDEFGH']);
  });

  it('one series has neither a legend nor a letter', () => {
    for (const kind of ['bar', 'stackedBar', 'line'] as const) {
      expect(letters(page({ kind, series: many(1) }))).toEqual([]);
    }
  });

  it('goes on after Z', () => {
    const categories = Array.from({ length: 28 }, (_, i) => `c${i}`);
    const tree = page({
      kind: 'pie',
      categories,
      series: [{ name: 'Share', values: categories.map(() => 1) }],
    });
    expect(letters(tree).slice(24, 28)).toEqual(['Y', 'Z', 'AA', 'AB']);
  });

  it('the legend stands under a drawing narrower than 480 px', () => {
    for (const kind of KINDS) {
      const [narrow, wide] = [479, 480].map((widthPx) => {
        const tree = page({ kind, widthPx });
        const legend = tree.children?.[1] as SvgNode;
        return Math.min(
          ...walk(legend).flatMap((n) => (n.tag === 'text' ? [Number(n.attrs.y)] : [])),
        );
      });
      expect(wide, kind).toBeLessThan(40);
      expect(narrow, kind).toBeGreaterThan(340);
    }
  });

  it('only as many categories are named as can be read, in two rows when they are long', () => {
    const categories = Array.from({ length: 12 }, (_, i) => `Week of Jan ${i + 10}, 2030`);
    const named = (tree: SvgNode) =>
      walk(tree).flatMap((n) =>
        n.tag === 'text' && /Week|2030|Jan/.test(n.text ?? '') ? [n] : [],
      );
    const series = [{ name: 'Sales', values: categories.map(() => 1) }];
    const narrow = named(page({ widthPx: 340, categories, series }));
    expect(narrow.length).toBeGreaterThanOrEqual(4);
    expect(narrow.length).toBeLessThan(24);
    for (const n of narrow) expect(n.text).not.toContain('…');
    expect(new Set(narrow.map((n) => n.attrs.y)).size).toBe(2);
    const wide = named(page({ widthPx: 2400, categories, series }));
    expect(wide.map((n) => n.text)).toEqual(categories);
  });

  it('an amount in the legend is never cut in the middle', () => {
    const tree = page({
      kind: 'pie',
      widthPx: 340,
      heightPx: 160,
      categories: ['A very long name of a category', 'Another long name of one', 'c', 'd'],
      series: [{ name: 'Share', values: [1234, 5678, 3, 4] }],
      valueLabel: (n) => `EUR ${n}.00`,
    });
    const legend = walk(tree.children?.[1] as SvgNode).flatMap((n) => n.text ?? []);
    expect(legend.filter((t) => t.includes('…')).length).toBeGreaterThan(0);
    for (const amount of ['1234', '5678']) {
      expect(legend.some((t) => t.endsWith(`EUR ${amount}.00`))).toBe(true);
    }
  });

  it('every attribute of it is one the drawing may hold', () => {
    for (const kind of KINDS) {
      for (const node of walk(page({ kind, series: many(kind === 'pie' ? 1 : 8) }))) {
        expect(SVG_TAGS.has(node.tag)).toBe(true);
        for (const name of Object.keys(node.attrs)) expect(SVG_ATTRIBUTES.has(name)).toBe(true);
      }
    }
  });
});

describe('svgToString', () => {
  const svg = (children: SvgNode[], attrs: SvgNode['attrs'] = {}): SvgNode => ({
    tag: 'svg',
    attrs,
    children,
  });
  const forge = (n: unknown) => n as SvgNode;

  it.each(['script', 'foreignObject', 'a', 'image', 'use', 'style', 'iframe', 'animate', 'SVG'])(
    'drops a <%s> with its children',
    (tag) => {
      const out = svgToString(
        svg([
          forge({
            tag,
            attrs: { x: 1 },
            children: [{ tag: 'rect', attrs: { x: 9 } }],
            text: 'boo',
          }),
          { tag: 'rect', attrs: { x: 2 } },
        ]),
      );
      expect(out).toBe('<svg><rect x="2"></rect></svg>');
    },
  );

  it.each([
    'href',
    'xlink:href',
    'onclick',
    'onload',
    'onbegin',
    'style',
    'xmlns',
    'xmlns:xlink',
    'class',
    'id',
    'src',
    'filter',
    'mask',
    'clip-path',
    'begin',
    'Fill',
  ])('drops the attribute %s', (name) => {
    const out = svgToString(svg([{ tag: 'rect', attrs: { [name]: '#000000', x: 1 } }]));
    expect(out).toBe('<svg><rect x="1"></rect></svg>');
  });

  it.each<[string, string | number]>([
    ['x', Number.NaN],
    ['width', Number.POSITIVE_INFINITY],
    ['height', Number.NEGATIVE_INFINITY],
    ['x', 'javascript:alert(1)'],
    ['width', '10px; background: url(x)'],
    ['fill', 'url(#gradient)'],
    ['fill', 'red'],
    ['fill', '#fff'],
    ['fill', 'var(--evil, url(https://x.test/a))'],
    ['stroke', 'javascript:alert(1)'],
    ['stroke', 'var(--chart-1, #2563eb); x: url(a)'],
    ['fill', 12],
    ['d', 'M0 0 L url(https://x.test)'],
    ['d', 'M0 0 <script>'],
    ['points', '0,0 javascript:1'],
    ['viewBox', '0 0 10 10" onload="alert(1)'],
    ['transform', 'matrix(1 0 0 1 0 0)'],
    ['transform', 'translate(1) url(x)'],
    ['transform', 'translate(javascript:1)'],
    ['aria-label', 'javascript:alert(1)'],
    ['aria-label', 'JaVa\tScRiPt:alert(1)'],
    ['aria-label', 'see data:text/html,<b>'],
    ['aria-label', 'u r l(https://x.test)'],
    ['font-weight', 'expression(alert(1))'],
    ['role', '@import "x"'],
    ['text-anchor', 'u\\rl(x)'],
    ['dominant-baseline', 'vbscript:x'],
  ])('drops %s = %j', (name, value) => {
    const out = svgToString(svg([{ tag: 'rect', attrs: { [name]: value, y: 3 } }]));
    expect(out).toBe('<svg><rect y="3"></rect></svg>');
  });

  it('keeps allowed attributes and values', () => {
    const out = svgToString(
      svg(
        [
          {
            tag: 'rect',
            attrs: {
              x: 1.23456,
              y: -0,
              width: '50%',
              height: '15mm',
              fill: 'var(--chart-3, #f59e0b)',
              stroke: 'currentColor',
              'stroke-width': 0.5,
              transform: 'translate(10, 5) rotate(-45) scale(2)',
            },
          },
          { tag: 'path', attrs: { d: 'M0 0 L10 10 A5 5 0 0 1 3 4 Z', fill: 'none' } },
          { tag: 'text', attrs: { 'text-anchor': 'end', 'font-weight': 'bold' }, text: 'Total' },
        ],
        { viewBox: '0 0 100 50', role: 'img', 'aria-label': 'Sales per month' },
      ),
    );
    expect(out).toBe(
      '<svg viewBox="0 0 100 50" role="img" aria-label="Sales per month">' +
        '<rect x="1.235" y="0" width="50%" height="15mm" fill="var(--chart-3, #f59e0b)" stroke="currentColor" stroke-width="0.5" transform="translate(10, 5) rotate(-45) scale(2)"></rect>' +
        '<path d="M0 0 L10 10 A5 5 0 0 1 3 4 Z" fill="none"></path>' +
        '<text text-anchor="end" font-weight="bold">Total</text></svg>',
    );
  });

  it('escapes text and attribute values', () => {
    const out = svgToString(
      svg([
        { tag: 'title', attrs: {}, text: `</title><script>alert("x" & 'y')</script>` },
        { tag: 'text', attrs: { 'aria-label': `a"b'c<d>&e` }, text: '<![CDATA[ ]]> <!-- -->' },
      ]),
    );
    expect(out).toBe(
      '<svg><title>&lt;/title&gt;&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39;)&lt;/script&gt;</title>' +
        '<text aria-label="a&quot;b&#39;c&lt;d&gt;&amp;e">&lt;![CDATA[ ]]&gt; &lt;!-- --&gt;</text></svg>',
    );
  });

  it('never writes xmlns, href or url( for hostile input, and never throws', () => {
    const hostile = forge({
      tag: 'svg',
      attrs: {
        xmlns: 'http://www.w3.org/2000/svg',
        'xmlns:xlink': 'http://www.w3.org/1999/xlink',
        style: 'background:url(https://x.test)',
      },
      children: [
        { tag: 'use', attrs: { href: '#a', 'xlink:href': 'https://x.test/a.svg#b' } },
        { tag: 'rect', attrs: { fill: 'url(https://x.test/p)', filter: 'url(#f)', onload: 'x()' } },
        { tag: 'text', attrs: { 'aria-label': 'url(https://x.test)' }, text: 'href url( xmlns' },
        null,
        42,
        { tag: 'g', attrs: null, children: 'not an array' },
        { attrs: {} },
      ],
    });
    const out = svgToString(hostile);
    const markup = out.replace(/>[^<]*</g, '><');
    expect(markup).not.toMatch(/xmlns|href|url\(|style|on[a-z]+=/i);
    expect(out).toContain('href url( xmlns');
    for (const kind of KINDS) {
      expect(svgToString(chartSvg(spec({ kind })))).not.toMatch(/xmlns|href|url\(/);
    }
    for (const format of ['code128', 'qr'] as const) {
      const code = barcodeSvg({ format, value: 'https://x.test/a?b=1' });
      expect(code).not.toBeNull();
      expect(svgToString(code as SvgNode)).not.toMatch(/xmlns|href|style/);
    }
  });

  it('ends a tree that refers to itself', () => {
    const loop: SvgNode = { tag: 'g', attrs: {}, children: [] };
    loop.children?.push(loop, loop);
    const out = svgToString(svg([loop]));
    expect(out.startsWith('<svg><g><g>')).toBe(true);
    expect(out.length).toBeLessThan(20 * PRINT_LIMITS.nodes);
  });
});
