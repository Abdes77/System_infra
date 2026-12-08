// @erp/print/html is the renderer's first wall: no text of the input may become markup, an
// attribute, a style or an address. Each string of the hostile corpus (fixtures/hostile.json) is
// placed, one place at a time, in every member of every node kind (in the body, header and footer
// trees), in the document's own members and in svg text and attributes; the output is parsed
// with happy-dom and compared, element by element and attribute by attribute, with the output
// for a harmless string in the same place.
import { Window } from 'happy-dom';
import { describe, expect, it } from 'vitest';
import { type BuildInput, buildDocument, escapeHtml } from '../src/html/index.ts';
import { DEFAULT_PAPER } from '../src/index.ts';
import HOSTILE from './fixtures/hostile.json';
import { TINY_PNG } from './fixtures/samples.ts';

const CORPUS: string[] = HOSTILE;
const HARMLESS = 'Harmless words 1';

const window = new Window({
  settings: {
    disableJavaScriptFileLoading: true,
    disableCSSFileLoading: true,
    disableIframePageLoading: true,
    disableComputedStyleRendering: true,
    navigation: {
      disableMainFrameNavigation: true,
      disableChildFrameNavigation: true,
      disableChildPageNavigation: true,
      disableFallbackToSetURL: true,
    },
  },
});
const parser = new window.DOMParser();

/** The characters `escapeHtml` drops: C0 controls but tab, LF, FF and CR; DEL; lone surrogates. */
function dropForbidden(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += text.slice(i, i + 2);
        i += 1;
      }
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) continue;
    if (code <= 0x08 || code === 0x0b || (code >= 0x0e && code <= 0x1f) || code === 0x7f) continue;
    out += text[i];
  }
  return out;
}

/** What the HTML parser makes of line ends: CR LF and a lone CR become LF. */
const lineEnds = (text: string) => text.replace(/\r\n?/g, '\n');

/** The text a member should show: `svgToString` also drops U+000C (it writes XML-safe text). */
function shownText(s: string, svg: boolean): string {
  const kept = dropForbidden(s);
  return lineEnds(svg ? kept.replaceAll('\f', '') : kept);
}

interface Element {
  tag: string;
  attrs: [string, string][];
}

interface Shape {
  elements: Element[];
  style: string;
  text: string;
}

function shapeOf(html: string): Shape {
  const doc = parser.parseFromString(html, 'text/html');
  const elements = [...doc.querySelectorAll('*')].map((e) => ({
    tag: e.tagName.toLowerCase(),
    attrs: e.getAttributeNames().map((n): [string, string] => [n, e.getAttribute(n) ?? '']),
  }));
  const style = [...doc.querySelectorAll('style')].map((s) => s.textContent).join('\n');
  return { elements, style, text: doc.documentElement.textContent ?? '' };
}

type Built = { html: string; headerHtml: string | null; footerHtml: string | null };
const outputs = (b: Built) => [b.html, b.headerHtml ?? '', b.footerHtml ?? ''];

/** Attribute values that may hold the placed text: the image's `alt` and the drawing's `aria-label`. */
const LABELS = new Set(['alt', 'aria-label']);
const ADDRESS = /(^|:)(src|href|srcset|action|formaction|data|poster|background)$/i;
/** The base64 rule of the brief: such a text is drawn as an image, any other as the alt alone. */
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

type Kind = 'text' | 'svgText' | 'fixed' | 'svgAttr';
interface Place {
  name: string;
  kind: Kind;
  build: (s: string) => BuildInput;
  /**
   * The attribute that carries the placed value itself: an allowed svg attribute keeps the
   * trimmed value or is dropped (`optional`); an image's `src` is the `data:` address.
   */
  placed?: { tag: string; attr: string; optional: boolean; value: (s: string) => string };
  /** A second harmless value giving the other shape the brief allows, and the strings that take it. */
  other?: { value: string; takes: (s: string) => boolean };
}

/** Differences between the output for `s` and the baseline, as readable lines. */
function compare(place: Place, s: string, base: Built, baseShapes: Shape[]): string[] {
  const problems: string[] = [];
  const built = buildDocument(place.build(s));
  const now = outputs(built);
  const old = outputs(base);
  const shapes: Shape[] = [];
  now.forEach((html, part) => {
    const was = old[part] ?? '';
    const baseShape = baseShapes[part] as Shape;
    if ((html === '') !== (was === '')) {
      problems.push(`part ${part}: present ${html !== ''}, baseline ${was !== ''}`);
      return;
    }
    if (html === '') return;
    const shape = html === was ? baseShape : shapeOf(html);
    shapes.push(shape);
    if (shape.elements.length !== baseShape.elements.length) {
      problems.push(
        `part ${part}: ${shape.elements.length} elements, baseline ${baseShape.elements.length}`,
      );
      return;
    }
    shape.elements.forEach((el, i) => {
      const b = baseShape.elements[i] as Element;
      if (el.tag !== b.tag)
        problems.push(`part ${part} element ${i}: <${el.tag}>, baseline <${b.tag}>`);
      const names = el.attrs.map(([n]) => n);
      const baseNames = b.attrs.map(([n]) => n);
      const placed = place.placed?.tag === el.tag ? place.placed : undefined;
      const without = (list: string[]) =>
        list.filter((n) => !(placed?.optional && n === placed.attr));
      if (without(names).join(' ') !== without(baseNames).join(' ')) {
        problems.push(
          `part ${part} <${el.tag}>: attributes ${names.join(',')} vs ${baseNames.join(',')}`,
        );
      }
      for (const [n, v] of el.attrs) {
        if (ADDRESS.test(n) && !v.startsWith('data:'))
          problems.push(`part ${part}: ${n}="${v.slice(0, 40)}"`);
        if (LABELS.has(n)) continue;
        if (n === placed?.attr) {
          if (lineEnds(v) !== placed.value(s)) {
            problems.push(`part ${part}: ${n} changed the value`);
          }
          continue;
        }
        const bv = b.attrs.find(([bn]) => bn === n)?.[1];
        if (v !== bv) problems.push(`part ${part} <${el.tag}> ${n}: differs from baseline`);
      }
    });
    if (shape.style !== baseShape.style) problems.push(`part ${part}: <style> text differs`);
  });
  if (place.kind === 'text' || place.kind === 'svgText') {
    const expected = shownText(s, place.kind === 'svgText');
    if (!shapes.some((sh) => lineEnds(sh.text).includes(expected))) {
      problems.push('text not shown as text');
    }
  }
  return problems;
}

// ---- places -------------------------------------------------------------------------------

const any = (v: unknown) => v as never;
const plain = { kind: 'text', text: 'Body' } as const;
const png = { mime: 'image/png', base64: TINY_PNG };
const svgOf = (children: unknown[], attrs: Record<string, unknown> = { viewBox: '0 0 10 10' }) => ({
  tag: 'svg',
  attrs,
  children,
});
const svgNode = (node: unknown, alt = 'Drawing') => ({
  kind: 'svg',
  node,
  widthMm: 20,
  heightMm: 10,
  alt,
});
const rect = (attrs: Record<string, unknown>) =>
  svgOf([{ tag: 'rect', attrs: { x: 1, y: 1, ...attrs } }]);

/** One member of one node kind, given the string. */
const NODE_PLACES: ({ node: (s: string) => unknown } & Omit<Place, 'build'>)[] = [
  { name: 'text.text', kind: 'text', node: (s) => ({ kind: 'text', text: s }) },
  { name: 'text.style', kind: 'fixed', node: (s) => ({ kind: 'text', text: 'x', style: s }) },
  { name: 'text.align', kind: 'fixed', node: (s) => ({ kind: 'text', text: 'x', align: s }) },
  { name: 'text.bold', kind: 'fixed', node: (s) => ({ kind: 'text', text: 'x', bold: s }) },
  { name: 'field.label', kind: 'text', node: (s) => ({ kind: 'field', label: s, value: 'v' }) },
  { name: 'field.value', kind: 'text', node: (s) => ({ kind: 'field', label: 'l', value: s }) },
  ...(['columns', 'rows', 'foot'] as const).map((member) => ({
    name: `table.${member}`,
    kind: 'text' as Kind,
    node: (s: string) => ({
      kind: 'table',
      columns: member === 'columns' ? ['A', s] : ['A', 'B'],
      rows: member === 'rows' ? [['1', s]] : [['1', '2']],
      foot: member === 'foot' ? [[s, '3']] : [['T', '3']],
    }),
  })),
  ...(['align', 'widths', 'header', 'rows', 'foot', 'columns'] as const).map((member) => ({
    name: `table.${member} (fixed)`,
    kind: 'fixed' as Kind,
    node: (s: string) => ({
      kind: 'table',
      columns: ['A', 'B'],
      rows: [['1', '2']],
      foot: [['T', '3']],
      widths: [1, 2],
      [member]:
        member === 'header' || member === 'rows' || member === 'foot' || member === 'columns'
          ? s
          : [s, s],
    }),
  })),
  {
    name: 'stack.children',
    kind: 'text',
    node: (s) => ({ kind: 'stack', children: [{ kind: 'text', text: s }] }),
  },
  { name: 'stack.children (fixed)', kind: 'fixed', node: (s) => ({ kind: 'stack', children: s }) },
  {
    name: 'row.children',
    kind: 'text',
    node: (s) => ({ kind: 'row', children: [plain, { kind: 'text', text: s }] }),
  },
  { name: 'row.gapMm', kind: 'fixed', node: (s) => ({ kind: 'row', children: [plain], gapMm: s }) },
  {
    name: 'columns.children',
    kind: 'text',
    node: (s) => ({
      kind: 'columns',
      widths: [1, 2],
      children: [plain, { kind: 'field', label: s, value: s }],
    }),
  },
  {
    name: 'columns.widths',
    kind: 'fixed',
    node: (s) => ({ kind: 'columns', widths: [s, 2], children: [plain, plain] }),
  },
  {
    name: 'columns.children (fixed)',
    kind: 'fixed',
    node: (s) => ({ kind: 'columns', widths: [1, 1], children: s }),
  },
  {
    name: 'keyValues.label',
    kind: 'text',
    node: (s) => ({ kind: 'keyValues', rows: [{ label: s, value: 'v' }] }),
  },
  {
    name: 'keyValues.value',
    kind: 'text',
    node: (s) => ({ kind: 'keyValues', rows: [{ label: 'l', value: s }] }),
  },
  {
    name: 'keyValues.align',
    kind: 'fixed',
    node: (s) => ({ kind: 'keyValues', rows: [{ label: 'l', value: 'v' }], align: s }),
  },
  {
    name: 'keyValues.strong',
    kind: 'fixed',
    node: (s) => ({ kind: 'keyValues', rows: [{ label: 'l', value: 'v', strong: s }] }),
  },
  { name: 'keyValues.rows', kind: 'fixed', node: (s) => ({ kind: 'keyValues', rows: s }) },
  {
    name: 'image.alt',
    kind: 'fixed',
    node: (s) => ({ kind: 'image', data: png, alt: s, widthMm: 10 }),
  },
  {
    name: 'image.alt without data',
    kind: 'fixed',
    node: (s) => ({ kind: 'image', data: null, alt: s }),
  },
  {
    name: 'image.align',
    kind: 'fixed',
    node: (s) => ({ kind: 'image', data: png, alt: 'a', align: s }),
  },
  {
    name: 'image.widthMm',
    kind: 'fixed',
    node: (s) => ({ kind: 'image', data: png, alt: 'a', widthMm: s }),
  },
  {
    name: 'image.heightMm',
    kind: 'fixed',
    node: (s) => ({ kind: 'image', data: png, alt: 'a', heightMm: s }),
  },
  {
    name: 'image.data.mime',
    kind: 'fixed',
    node: (s) => ({ kind: 'image', data: { ...png, mime: s }, alt: 'a' }),
  },
  {
    name: 'image.data.base64',
    kind: 'fixed',
    node: (s) => ({ kind: 'image', data: { ...png, base64: s }, alt: 'a' }),
    placed: {
      tag: 'img',
      attr: 'src',
      optional: false,
      value: (s) => `data:image/png;base64,${s}`,
    },
    other: { value: TINY_PNG, takes: (s) => s !== '' && BASE64.test(s) },
  },
  { name: 'image.data', kind: 'fixed', node: (s) => ({ kind: 'image', data: s, alt: 'a' }) },
  { name: 'svg.alt', kind: 'fixed', node: (s) => svgNode(rect({}), s) },
  { name: 'svg.widthMm', kind: 'fixed', node: (s) => ({ ...svgNode(rect({})), widthMm: s }) },
  { name: 'svg.heightMm', kind: 'fixed', node: (s) => ({ ...svgNode(rect({})), heightMm: s }) },
  { name: 'svg.node', kind: 'fixed', node: (s) => ({ ...svgNode(rect({})), node: s }) },
  {
    name: 'svg.node.tag',
    kind: 'fixed',
    node: (s) =>
      svgNode(
        svgOf([
          { tag: s, attrs: {} },
          { tag: 'g', attrs: {} },
        ]),
      ),
  },
  {
    name: 'svg text',
    kind: 'svgText',
    node: (s) => svgNode(svgOf([{ tag: 'text', attrs: { x: 1, y: 5 }, text: s }])),
  },
  {
    name: 'svg title',
    kind: 'svgText',
    node: (s) => svgNode(svgOf([{ tag: 'title', attrs: {}, text: s }])),
  },
  { name: 'svg attribute name', kind: 'fixed', node: (s) => svgNode(rect({ [s]: '1' })) },
  { name: 'spacer.mm', kind: 'fixed', node: (s) => ({ kind: 'spacer', mm: s }) },
  { name: 'pageNumber.text', kind: 'text', node: (s) => ({ kind: 'pageNumber', text: s }) },
  { name: 'kind', kind: 'fixed', node: (s) => ({ kind: s, text: 'x', children: [plain] }) },
  { name: 'divider.kind', kind: 'fixed', node: (s) => ({ kind: 'divider', text: s }) },
  { name: 'pageBreak.kind', kind: 'fixed', node: (s) => ({ kind: 'pageBreak', text: s }) },
];

/** Svg attributes: the allow-listed ones of every kind of value, and some that are never written. */
const SVG_ATTRS = [
  'x',
  'width',
  'stroke-width',
  'opacity',
  'font-size',
  'fill',
  'stroke',
  'd',
  'points',
  'viewBox',
  'transform',
  'stroke-dasharray',
  'stroke-linecap',
  'text-anchor',
  'dominant-baseline',
  'font-weight',
  'role',
  'aria-label',
  'preserveAspectRatio',
  'shape-rendering',
  'href',
  'xlink:href',
  'onload',
  'style',
  'class',
  'id',
  'src',
  'xmlns',
];

const base = (over: Record<string, unknown>): BuildInput =>
  any({ body: plain, paper: DEFAULT_PAPER, lang: 'en', title: 'Document', ...over });

const PLACES: Place[] = [
  ...NODE_PLACES.flatMap(({ node, ...p }): Place[] => [
    {
      ...p,
      name: `body ${p.name}`,
      build: (s) => base({ body: { kind: 'stack', children: [plain, node(s)] } }),
    },
    { ...p, name: `header ${p.name}`, build: (s) => base({ header: node(s), footer: plain }) },
    { ...p, name: `footer ${p.name}`, build: (s) => base({ header: plain, footer: node(s) }) },
  ]),
  ...SVG_ATTRS.map(
    (attr): Place => ({
      name: `svg attribute ${attr}`,
      kind: 'svgAttr',
      placed: { tag: 'rect', attr, optional: true, value: (s) => shownText(s.trim(), true) },
      build: (s) =>
        base({ body: svgNode(rect({ [attr]: s })), header: svgNode(rect({ [attr]: s })) }),
    }),
  ),
  {
    name: 'svg root attribute aria-label',
    kind: 'fixed',
    build: (s) => base({ body: svgNode(svgOf([], { 'aria-label': s, role: s })) }),
  },
  { name: 'title', kind: 'text', build: (s) => base({ title: s }) },
  { name: 'lang', kind: 'fixed', build: (s) => base({ lang: s, header: plain }) },
  { name: 'accent', kind: 'fixed', build: (s) => base({ accent: s, header: plain }) },
  { name: 'paper', kind: 'fixed', build: (s) => base({ paper: s }) },
  {
    name: 'paper.size',
    kind: 'fixed',
    build: (s) => base({ paper: { ...DEFAULT_PAPER, size: s } }),
  },
  {
    name: 'paper.orientation',
    kind: 'fixed',
    build: (s) => base({ paper: { ...DEFAULT_PAPER, orientation: s } }),
  },
  ...(['top', 'end', 'bottom', 'start'] as const).map(
    (side): Place => ({
      name: `paper.marginsMm.${side}`,
      kind: 'fixed',
      build: (s) =>
        base({
          header: plain,
          paper: { ...DEFAULT_PAPER, marginsMm: { ...DEFAULT_PAPER.marginsMm, [side]: s } },
        }),
    }),
  ),
];

/** Whether a string holds a UTF-16 code unit that `test` accepts. */
function hasCode(s: string, test: (code: number) => boolean): boolean {
  for (let i = 0; i < s.length; i += 1) if (test(s.charCodeAt(i))) return true;
  return false;
}

describe('the hostile corpus', () => {
  it('holds at least 200 strings of every family the brief names', () => {
    expect(CORPUS.length).toBeGreaterThanOrEqual(200);
    const families: [string, (s: string) => boolean][] = [
      ['markup', (s) => /<[a-z]+[\s>]/i.test(s)],
      ['</style>', (s) => s.toLowerCase().includes('</style')],
      ['</title>', (s) => s.toLowerCase().includes('</title')],
      ['<!--', (s) => s.includes('<!--')],
      [']]>', (s) => s.includes(']]>')],
      ['<![CDATA[', (s) => s.includes('<![CDATA[')],
      ['<script>', (s) => /<script/i.test(s)],
      ['javascript:', (s) => /javascript:/i.test(s)],
      ['url(', (s) => /url\(/i.test(s)],
      ['@import', (s) => /@import/i.test(s)],
      ['expression(', (s) => s.includes('expression(')],
      ['} breaker', (s) => s.includes('}')],
      ['; breaker', (s) => s.includes(';')],
      ['attribute breaker', (s) => /["'`]/.test(s)],
      ['entity', (s) => /&#?[a-z0-9]+;/i.test(s)],
      ['NUL', (s) => s.includes('\0')],
      [
        'control',
        (s) =>
          hasCode(
            s,
            (c) => (c > 0 && c < 0x09) || c === 0x0b || (c > 0x0d && c < 0x20) || c === 0x7f,
          ),
      ],
      ['bidi mark', (s) => hasCode(s, (c) => c === 0x202e || c === 0x200f || c === 0x2067)],
      [
        'zero-width mark',
        (s) => hasCode(s, (c) => c === 0x200b || c === 0x200c || c === 0x200d || c === 0xfeff),
      ],
      ['10,000 characters', (s) => s.length >= 10000],
    ];
    for (const [name, test] of families) expect(CORPUS.some(test), name).toBe(true);
  });
});

describe('escapeHtml', () => {
  it('replaces the five characters of markup', () => {
    expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe(
      '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;',
    );
  });

  it('drops the characters HTML forbids and keeps tab, line ends and form feed', () => {
    const forbidden = [
      ...Array(9).keys(),
      0x0b,
      ...Array.from({ length: 18 }, (_, i) => 0x0e + i),
      0x7f,
    ];
    for (const code of forbidden) expect(escapeHtml(`a${String.fromCharCode(code)}b`)).toBe('ab');
    expect(escapeHtml('a\tb\nc\rd\fe')).toBe('a\tb\nc\rd\fe');
  });

  it('drops lone surrogates and keeps pairs', () => {
    expect(escapeHtml(`x${String.fromCharCode(0xd800)}y`)).toBe('xy');
    expect(escapeHtml(`x${String.fromCharCode(0xdc00)}y`)).toBe('xy');
    expect(escapeHtml(`${String.fromCharCode(0xdc00, 0xd800)}`)).toBe('');
    expect(escapeHtml('a😀b')).toBe('a😀b');
  });

  it('writes no markup character of any corpus string', () => {
    for (const s of CORPUS) expect(escapeHtml(s)).not.toMatch(/[<>"']|&(?!(amp|lt|gt|quot|#39);)/);
  });
});

describe('buildDocument with a hostile string in each place', () => {
  it('names every place once', () => {
    expect(new Set(PLACES.map((p) => p.name)).size).toBe(PLACES.length);
    expect(PLACES.length).toBeGreaterThan(150);
  });

  for (const place of PLACES) {
    it(place.name, () => {
      const baselineOf = (value: string) => {
        const built = buildDocument(place.build(value));
        return { built, shapes: outputs(built).map(shapeOf) };
      };
      const harmless = baselineOf(HARMLESS);
      const other = place.other ? baselineOf(place.other.value) : harmless;
      const failures: string[] = [];
      CORPUS.forEach((s, i) => {
        const { built, shapes } = place.other?.takes(s) ? other : harmless;
        const problems = compare(place, s, built, shapes);
        if (problems.length > 0)
          failures.push(
            `#${i} ${JSON.stringify(s.slice(0, 60))}: ${problems.slice(0, 3).join('; ')}`,
          );
      });
      expect(failures.slice(0, 10)).toEqual([]);
    });
  }
});
