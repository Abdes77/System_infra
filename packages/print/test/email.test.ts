// `buildEmail` is a second escaping surface beside `buildDocument`. Snapshots of three samples,
// the rules of an e-mail (no <style>, no class, no address but data:, direction), and the oracle
// of escape.test.ts: each string of the hostile corpus is placed, one place at a time, in every
// member of every node kind, in the preheader and in `lang`; the output is parsed with happy-dom
// and compared, element by element and attribute by attribute, with the output for a harmless
// string in the same place. The plain-text version must hold the string and nothing added.
import { Window } from 'happy-dom';
import { describe, expect, it } from 'vitest';
import { buildEmail } from '../src/email.ts';
import { escapeHtml } from '../src/html/index.ts';
import { PRINT_LIMITS, PrintLimitError } from '../src/index.ts';
import HOSTILE from './fixtures/hostile.json';
import { SAMPLES, TINY_PNG } from './fixtures/samples.ts';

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
const parse = (html: string) => parser.parseFromString(html, 'text/html');

/** What `escapeHtml` drops: C0 controls but tab, LF, FF and CR; DEL; lone surrogates. */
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

interface Element {
  tag: string;
  attrs: [string, string][];
}

function shapeOf(html: string): { elements: Element[]; text: string } {
  const doc = parse(html);
  const elements = [...doc.querySelectorAll('*')].map((e) => ({
    tag: e.tagName.toLowerCase(),
    attrs: e.getAttributeNames().map((n): [string, string] => [n, e.getAttribute(n) ?? '']),
  }));
  return { elements, text: doc.documentElement.textContent ?? '' };
}

const any = (v: unknown) => v as never;
const email = (body: unknown, over: Record<string, unknown> = {}) =>
  buildEmail(any({ body, lang: 'en', ...over }));

// ---- the rules of an e-mail ----------------------------------------------------------------

const ADDRESS = /(^|:)(src|href|srcset|action|formaction|data|poster|background|cite|ping)$/i;

/** Rules every output must keep, whatever the input. */
function expectEmailRules(html: string, where: string): void {
  const doc = parse(html);
  expect(
    doc.querySelectorAll('style, script, link, a, iframe, object, embed, form, base'),
    where,
  ).toHaveLength(0);
  expect(doc.querySelectorAll('[class]'), where).toHaveLength(0);
  expect(doc.querySelectorAll('meta[http-equiv]'), where).toHaveLength(0);
  for (const el of doc.querySelectorAll('*')) {
    for (const name of el.getAttributeNames()) {
      const value = el.getAttribute(name) ?? '';
      if (ADDRESS.test(name)) {
        expect(value.startsWith('data:'), `${where} <${el.tagName}> ${name}`).toBe(true);
      }
      expect(name.startsWith('on'), `${where} ${name}`).toBe(false);
      if (name === 'style') {
        expect(value, where).not.toMatch(/url\(|@import|expression\(|\b(left|right)\s*:/i);
        expect(value, where).not.toMatch(/(^|[\s;])(margin|padding|border)-(left|right)\b/i);
        expect(value, where).not.toMatch(/text-align:\s*(left|right)/i);
      }
    }
  }
  for (const table of doc.querySelectorAll('table')) {
    expect(['ltr', 'rtl'], where).toContain(table.getAttribute('dir'));
    expect(table.getAttribute('dir'), where).toBe(doc.documentElement.getAttribute('dir'));
  }
  expect(doc.documentElement.getAttribute('dir'), where).toMatch(/^(ltr|rtl)$/);
}

describe('buildEmail samples', () => {
  for (const name of ['english', 'arabicFields', 'invoiceTable', 'everyKind'] as const) {
    it(`builds ${name}`, () => {
      const sample = SAMPLES[name];
      if (!sample) throw new Error(name);
      const built = buildEmail({ body: sample.body, lang: sample.lang, preheader: 'Preview line' });
      expect(built.html).toMatchSnapshot('html');
      expect(built.text).toMatchSnapshot('text');
      expectEmailRules(built.html, name);
    });
  }

  it('is a full document with lang and dir, tables, inline styles and a hidden preheader', () => {
    const sample = SAMPLES.everyKind;
    if (!sample) throw new Error('everyKind');
    const { html } = buildEmail({ body: sample.body, lang: 'en', preheader: 'Preview <b>' });
    expect(html.startsWith('<!doctype html>\n<html lang="en" dir="ltr">')).toBe(true);
    const doc = parse(html);
    expect(doc.querySelectorAll('style')).toHaveLength(0);
    expect(html).not.toContain('class=');
    expect(html).not.toContain('href');
    expect(html).not.toContain('<script');
    expect(html).not.toMatch(/\ssrc="(?!data:)/);
    const outer = doc.querySelector('table[width="600"]');
    expect(outer?.getAttribute('role')).toBe('presentation');
    expect(outer?.getAttribute('style')).toContain('width: 600px');
    const hidden = doc.querySelector('body > div');
    expect(hidden?.getAttribute('style')).toContain('display: none');
    expect(hidden?.textContent).toBe('Preview <b>');
    expect(doc.querySelector('img')?.getAttribute('src')).toBe(`data:image/png;base64,${TINY_PNG}`);
    expect(html).toContain('text-align: start');
    expect(html).toContain('text-align: end');
  });

  it('is rtl for Arabic on <html> and on every table', () => {
    const sample = SAMPLES.arabicFields;
    if (!sample) throw new Error('arabicFields');
    for (const lang of ['ar', 'ar-EG', 'he', 'fa', 'ur']) {
      const { html } = buildEmail({ body: sample.body, lang });
      const doc = parse(html);
      expect(doc.documentElement.getAttribute('dir'), lang).toBe('rtl');
      expect(html).toContain(`<html lang="${lang}" dir="rtl">`);
      const tables = [...doc.querySelectorAll('table')];
      expect(tables.length).toBeGreaterThan(1);
      for (const t of tables) expect(t.getAttribute('dir')).toBe('rtl');
    }
    for (const lang of ['en', 'de-DE', 'xx-not a tag', '', 7]) {
      const { html } = email({ kind: 'text', text: 'x' }, { lang });
      expect(html).toContain(lang === 'de-DE' ? '<html lang="de-DE" dir="ltr">' : 'dir="ltr"');
    }
  });

  it('sets no physical side: every padding or margin shorthand is the same at start and end', () => {
    for (const [name, sample] of Object.entries(SAMPLES)) {
      const { html } = buildEmail({ body: sample.body, lang: 'ar' });
      for (const m of html.matchAll(/(?<![\w-])(padding|margin):\s*([^;"]+)/g)) {
        const parts = (m[2] ?? '').trim().split(/\s+/);
        if (parts.length === 4) expect(parts[1], `${name}: ${m[0]}`).toBe(parts[3]);
      }
    }
  });

  it('replaces a lang that is not a language tag with en', () => {
    for (const lang of ['', 'e', 'ar"', 'ar dir=rtl', 'ar-', 42, null, undefined]) {
      expect(email({ kind: 'text', text: 'x' }, { lang }).html).toContain(
        '<html lang="en" dir="ltr">',
      );
    }
  });

  it('writes the preheader only when it is a string, hidden, as text', () => {
    expect(email({ kind: 'text', text: 'x' }).html).not.toContain('display: none');
    expect(email({ kind: 'text', text: 'x' }, { preheader: 5 }).html).not.toContain(
      'display: none',
    );
    const doc = parse(email({ kind: 'text', text: 'x' }, { preheader: 'a & <b>' }).html);
    expect(doc.querySelector('body > div')?.textContent).toBe('a & <b>');
  });
});

describe('nodes', () => {
  it('writes an image only as a data: address of the four types and valid base64', () => {
    const image = (data: unknown) => parse(email({ kind: 'image', data, alt: 'Logo <b>' }).html);
    const ok = image({ mime: 'image/png', base64: TINY_PNG });
    expect(ok.querySelector('img')?.getAttribute('src')).toBe(`data:image/png;base64,${TINY_PNG}`);
    expect(ok.querySelector('img')?.getAttribute('alt')).toBe('Logo <b>');
    for (const data of [
      { mime: 'image/svg+xml', base64: TINY_PNG },
      { mime: 'text/html', base64: TINY_PNG },
      { mime: 'image/png', base64: 'abc def' },
      { mime: 'image/png', base64: 'a"b' },
      { mime: 'image/png', base64: '' },
      { mime: 'image/png' },
      null,
      'data:image/png;base64,AAAA',
    ]) {
      const doc = image(data);
      expect(doc.querySelector('img')).toBeNull();
      expect(doc.body.textContent).toContain('Logo <b>');
    }
  });

  it('turns svg, pageBreak and pageNumber into alt text or nothing', () => {
    const built = email({
      kind: 'stack',
      children: [
        {
          kind: 'svg',
          node: { tag: 'svg', attrs: {} },
          widthMm: 10,
          heightMm: 10,
          alt: 'Chart alt',
        },
        { kind: 'pageBreak' },
        { kind: 'pageNumber', text: 'Page {page} of {pages}' },
        { kind: 'text', text: 'After' },
      ],
    });
    const doc = parse(built.html);
    expect(doc.querySelector('svg')).toBeNull();
    expect(doc.body.textContent).toContain('Chart alt');
    expect(doc.body.textContent).not.toContain('Page');
    expect(built.text).toBe('Chart alt\n\nAfter\n');
  });

  it('leaves out an unknown kind, a member of the wrong type and a bad number', () => {
    const { html, text } = email({
      kind: 'stack',
      children: [
        { kind: 'script', text: 'gone' },
        { kind: '__proto__' },
        { kind: 'spacer', mm: Number.NaN },
        { kind: 'spacer', mm: -3 },
        { kind: 'text', text: 42, style: 'constructor', align: 'toString', bold: 'true' },
        { kind: 'row', gapMm: -1, children: 'x' },
        {
          kind: 'table',
          columns: ['a'],
          rows: [['1']],
          widths: [Number.NaN],
          align: ['__proto__'],
        },
        'text',
        null,
      ],
    });
    expect(html).not.toMatch(/NaN|Infinity|undefined|-3px|gone/);
    expect(text).toBe('a\n1\n');
    expect(parse(html).querySelector('colgroup')).toBeNull();
  });

  it('renders the plain text of every kind', () => {
    const sample = SAMPLES.everyKind;
    if (!sample) throw new Error('everyKind');
    expect(buildEmail({ body: sample.body, lang: 'en' }).text).toBe(
      [
        'Quote Q-1042',
        'Prepared for Acme Ltd',
        'Terms',
        'Valid for 30 days.\nPrices without tax.',
        'Small print',
        'Customer: Acme Ltd',
        '---',
        'Address: Main Street 1\n10115 Berlin',
        'Date: 9 Mar 2030\nNumber: Q-1042',
        'Owner: Dana Smith',
        'Status: Open',
        'Item | Qty | Price\nWidget | 2 | €10.00\nGadget | 1 | €25.50\nTotal | 3 | €45.50',
        'Logo',
        'Missing image',
        'Sales by quarter',
        'Q-1042',
        'QR code',
      ]
        .join('\n\n')
        .concat('\n'),
    );
  });

  it('keeps the limits of the document model', () => {
    const wide = {
      kind: 'stack',
      children: Array.from({ length: PRINT_LIMITS.nodes + 1 }, () => 0),
    };
    expect(() => email(wide)).toThrow(PrintLimitError);
    let deep: unknown = { kind: 'text', text: 'x' };
    for (let i = 0; i < PRINT_LIMITS.depth + 1; i += 1) deep = { kind: 'stack', children: [deep] };
    expect(() => email(deep)).toThrow(PrintLimitError);
    const rows = Array.from({ length: PRINT_LIMITS.tableRows + 1 }, () => ['x']);
    expect(() => email({ kind: 'table', columns: ['a'], rows })).toThrow(PrintLimitError);
    const big = 'x'.repeat(PRINT_LIMITS.tableTextBytes + 1);
    expect(() => email({ kind: 'table', columns: [big], rows: [] })).toThrow(PrintLimitError);
    const image = { mime: 'image/png', base64: 'A'.repeat(4 * 1024 * 1024) };
    const images = Array.from({ length: 4 }, () => ({ kind: 'image', data: image, alt: 'a' }));
    expect(() => email({ kind: 'stack', children: images })).toThrow(PrintLimitError);
  });
});

// ---- the hostile corpus --------------------------------------------------------------------

type Kind = 'text' | 'fixed' | 'alt' | 'hidden';
interface Place {
  name: string;
  kind: Kind;
  build: (s: string) => ReturnType<typeof buildEmail>;
  /** A second harmless value giving the other shape the rule allows, and the strings that take it. */
  other?: { value: string; takes: (s: string) => boolean };
  /** The attribute that carries the placed value itself (the image's `src`). */
  placed?: { tag: string; attr: string; value: (s: string) => string };
}

const plain = { kind: 'text', text: 'Body' } as const;
const png = { mime: 'image/png', base64: TINY_PNG };
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const svgNode = (alt: unknown, over: Record<string, unknown> = {}) => ({
  kind: 'svg',
  node: { tag: 'svg', attrs: { viewBox: '0 0 10 10' }, children: [] },
  widthMm: 20,
  heightMm: 10,
  alt,
  ...over,
});

const inBody = (node: unknown) => (s: string) =>
  email({ kind: 'stack', children: [plain, (node as (s: string) => unknown)(s)] });

const NODES: { name: string; kind: Kind; node: (s: string) => unknown; extra?: Partial<Place> }[] =
  [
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
      name: 'table.rows cells (fixed)',
      kind: 'fixed',
      node: (s) => ({ kind: 'table', columns: ['A'], rows: s, foot: s }),
    },
    {
      name: 'stack.children',
      kind: 'text',
      node: (s) => ({ kind: 'stack', children: [{ kind: 'text', text: s }] }),
    },
    {
      name: 'stack.children (fixed)',
      kind: 'fixed',
      node: (s) => ({ kind: 'stack', children: s }),
    },
    {
      name: 'row.children',
      kind: 'text',
      node: (s) => ({ kind: 'row', children: [plain, { kind: 'text', text: s }] }),
    },
    {
      name: 'row.gapMm',
      kind: 'fixed',
      node: (s) => ({ kind: 'row', children: [plain], gapMm: s }),
    },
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
      kind: 'alt',
      node: (s) => ({ kind: 'image', data: png, alt: s, widthMm: 10 }),
    },
    {
      name: 'image.alt without data',
      kind: 'text',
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
      extra: {
        placed: { tag: 'img', attr: 'src', value: (s) => `data:image/png;base64,${s}` },
        other: { value: TINY_PNG, takes: (s) => s !== '' && BASE64.test(s) },
      },
    },
    { name: 'image.data', kind: 'fixed', node: (s) => ({ kind: 'image', data: s, alt: 'a' }) },
    { name: 'svg.alt', kind: 'text', node: (s) => svgNode(s) },
    { name: 'svg.widthMm', kind: 'fixed', node: (s) => svgNode('a', { widthMm: s }) },
    { name: 'svg.heightMm', kind: 'fixed', node: (s) => svgNode('a', { heightMm: s }) },
    { name: 'svg.node', kind: 'fixed', node: (s) => svgNode('a', { node: s }) },
    {
      name: 'svg.node.tag',
      kind: 'fixed',
      node: (s) =>
        svgNode('a', { node: { tag: s, attrs: { [s]: s }, children: [{ tag: s }], text: s } }),
    },
    { name: 'spacer.mm', kind: 'fixed', node: (s) => ({ kind: 'spacer', mm: s }) },
    {
      name: 'divider members',
      kind: 'fixed',
      node: (s) => ({ kind: 'divider', style: s, text: s }),
    },
    { name: 'pageBreak members', kind: 'fixed', node: (s) => ({ kind: 'pageBreak', text: s }) },
    { name: 'pageNumber.text', kind: 'fixed', node: (s) => ({ kind: 'pageNumber', text: s }) },
    { name: 'kind', kind: 'fixed', node: (s) => ({ kind: s, text: s, label: s, value: s }) },
  ];

const PLACES: Place[] = [
  ...NODES.map(
    (n): Place => ({ name: `body ${n.name}`, kind: n.kind, build: inBody(n.node), ...n.extra }),
  ),
  { name: 'body as the node', kind: 'text', build: (s) => email({ kind: 'text', text: s }) },
  { name: 'body (fixed)', kind: 'fixed', build: (s) => email(s) },
  { name: 'preheader', kind: 'hidden', build: (s) => email(plain, { preheader: s }) },
  { name: 'lang', kind: 'fixed', build: (s) => email(plain, { lang: s }) },
  { name: 'preheader (fixed type)', kind: 'fixed', build: (s) => email(plain, { preheader: [s] }) },
];

interface Baseline {
  built: ReturnType<typeof buildEmail>;
  shape: ReturnType<typeof shapeOf>;
}

/** Differences between the output for `s` and the baseline, as readable lines. */
function compare(place: Place, s: string, base: Baseline): string[] {
  const problems: string[] = [];
  const built = place.build(s);
  const shape = built.html === base.built.html ? base.shape : shapeOf(built.html);
  if (shape.elements.length !== base.shape.elements.length) {
    return [`${shape.elements.length} elements, baseline ${base.shape.elements.length}`];
  }
  shape.elements.forEach((el, i) => {
    const b = base.shape.elements[i] as Element;
    if (el.tag !== b.tag) problems.push(`element ${i}: <${el.tag}>, baseline <${b.tag}>`);
    const names = el.attrs.map(([n]) => n).join(' ');
    if (names !== b.attrs.map(([n]) => n).join(' ')) {
      problems.push(`<${el.tag}>: attributes ${names}`);
    }
    for (const [n, v] of el.attrs) {
      if (ADDRESS.test(n) && !v.startsWith('data:')) problems.push(`${n}="${v.slice(0, 40)}"`);
      if (n === 'alt') {
        const want = place.kind === 'alt' ? lineEnds(dropForbidden(s)) : null;
        if (want !== null && lineEnds(v) !== want) problems.push('alt attribute changed');
        continue;
      }
      if (n === place.placed?.attr && el.tag === place.placed.tag) {
        if (lineEnds(v) !== place.placed.value(s)) problems.push(`${n} changed the value`);
        continue;
      }
      const bv = b.attrs.find(([bn]) => bn === n)?.[1];
      if (v !== bv) problems.push(`<${el.tag}> ${n}: differs from baseline`);
    }
  });
  if (place.kind === 'text' || place.kind === 'hidden') {
    if (!lineEnds(shape.text).includes(lineEnds(dropForbidden(s)))) {
      problems.push('text not shown as text');
    }
  }
  // The plain text: the string with nothing added, and no other change.
  const shown = place.kind === 'text' || place.kind === 'alt';
  const cleaned = dropForbidden(s);
  if (shown && cleaned === '') {
    // an empty text draws no block of plain text
    if (built.text.includes(HARMLESS) || /[<>&]/.test(built.text))
      problems.push('plain text differs');
  } else {
    const expected = shown ? base.built.text.split(HARMLESS).join(cleaned) : base.built.text;
    if (built.text !== expected) problems.push('plain text differs');
  }
  return problems;
}

describe('the hostile corpus in the e-mail', () => {
  it('has enough strings', () => {
    expect(CORPUS.length).toBeGreaterThanOrEqual(200);
  });

  it('names every place once', () => {
    expect(new Set(PLACES.map((p) => p.name)).size).toBe(PLACES.length);
    expect(PLACES.length).toBeGreaterThan(40);
  });

  for (const place of PLACES) {
    it(place.name, () => {
      const baselineOf = (value: string): Baseline => {
        const built = place.build(value);
        return { built, shape: shapeOf(built.html) };
      };
      const harmless = baselineOf(HARMLESS);
      const other = place.other ? baselineOf(place.other.value) : harmless;
      const failures: string[] = [];
      CORPUS.forEach((s, i) => {
        const base = place.other?.takes(s) ? other : harmless;
        const problems = compare(place, s, base);
        if (problems.length > 0) {
          failures.push(
            `#${i} ${JSON.stringify(s.slice(0, 60))}: ${problems.slice(0, 3).join('; ')}`,
          );
        }
        if (i % 10 === 0) expectEmailRules(place.build(s).html, `${place.name} #${i}`);
      });
      expect(failures.slice(0, 10)).toEqual([]);
    });
  }

  it('escapes with escapeHtml: the HTML of a text node holds exactly its output', () => {
    for (const s of CORPUS) {
      const { html } = email({ kind: 'text', text: s });
      expect(html).toContain(`>${escapeHtml(s)}</p>`);
    }
  });

  it('holds only numbers it made itself in a style', () => {
    for (const s of CORPUS) {
      const { html } = email({
        kind: 'stack',
        children: [
          { kind: 'spacer', mm: s },
          { kind: 'row', gapMm: s, children: [plain] },
          { kind: 'image', data: png, alt: 'a', widthMm: s, heightMm: s },
        ],
      });
      expect(html).not.toMatch(/NaN|Infinity|undefined/);
    }
  });
});
