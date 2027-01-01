// @erp/print/html: the document of every sample (snapshots), its direction, the exact
// Content-Security-Policy, the checks of accent, language and paper, the margins by direction,
// the limits, the header and footer documents, and the MVP detail block's live print output.
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';
import { describe, expect, it } from 'vitest';
import { createRegistry, type PrintContext, registerStandardBlocks } from '../../blocks/src';
import { detailSettings } from '../../blocks/src/blocks/detail/settings.ts';
import {
  itemType,
  PRICE,
  QTY,
  row,
  SECRET,
  STATUS,
  TITLE,
  TYPE,
} from '../../blocks/test/list/helpers.tsx';
import { type BuildInput, buildDocument } from '../src/html/index.ts';
import { DEFAULT_PAPER, type DocNode, PRINT_LIMITS, PrintLimitError } from '../src/index.ts';
import { ARABIC_LINE, arabic, SAMPLES, TINY_PNG, twoPage } from './fixtures/samples.ts';

const CSP_META =
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; font-src data:">';

const parser = new new Window().DOMParser();
const parse = (html: string) => parser.parseFromString(html, 'text/html');

const doc = (body: unknown, over: Partial<Record<keyof BuildInput, unknown>> = {}): BuildInput =>
  ({ body, paper: DEFAULT_PAPER, lang: 'en', title: 'T', ...over }) as BuildInput;
const text = (t: string): DocNode => ({ kind: 'text', text: t });

/** The text of the document's `<style>` element. */
const styleOf = (html: string) => parse(html).querySelector('style')?.textContent ?? '';

describe('samples', () => {
  it('has at least eight, with twoPage and arabic', () => {
    expect(Object.keys(SAMPLES).length).toBeGreaterThanOrEqual(8);
    expect(SAMPLES.twoPage).toBe(twoPage);
    expect(SAMPLES.arabic).toBe(arabic);
    const breaks = JSON.stringify(twoPage.body).match(/"pageBreak"/g) ?? [];
    expect(breaks).toHaveLength(1);
    expect(JSON.stringify(arabic.body)).toContain(ARABIC_LINE);
    expect(ARABIC_LINE).toBe('مرحبا بالعالم');
  });

  it('imports nothing from packages/blocks', () => {
    const source = readFileSync('packages/print/test/fixtures/samples.ts', 'utf8');
    expect(source).not.toMatch(/from '[^']*blocks/);
  });

  it('draws every node kind', () => {
    const kinds = new Set(
      Object.values(SAMPLES).flatMap((s) =>
        [s.body, s.header, s.footer].flatMap(
          (n) => JSON.stringify(n ?? null).match(/"kind":"\w+"/g) ?? [],
        ),
      ),
    );
    for (const kind of [
      'text',
      'field',
      'table',
      'stack',
      'row',
      'divider',
      'columns',
      'keyValues',
      'image',
      'svg',
      'spacer',
      'pageBreak',
      'pageNumber',
    ]) {
      expect(kinds.has(`"kind":"${kind}"`), kind).toBe(true);
    }
  });

  for (const [name, input] of Object.entries(SAMPLES)) {
    it(`builds ${name}`, () => {
      const built = buildDocument(input);
      expect(built.html).toMatchSnapshot('html');
      expect(built.headerHtml).toMatchSnapshot('headerHtml');
      expect(built.footerHtml).toMatchSnapshot('footerHtml');
      expect(built.paper).toMatchSnapshot('paper');
    });
  }
});

describe('the document', () => {
  it('starts with the doctype and holds the exact Content-Security-Policy', () => {
    const built = buildDocument(SAMPLES.headerFooter as BuildInput);
    for (const html of [built.html, built.headerHtml, built.footerHtml]) {
      expect(html?.startsWith('<!doctype html>\n')).toBe(true);
      expect(html).toContain(CSP_META);
      expect(html).toContain('<meta charset="utf-8">');
    }
    const meta = parse(built.html).querySelector('meta[http-equiv]');
    expect(meta?.getAttribute('content')).toBe(
      "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:",
    );
  });

  it('is rtl for ar, he, fa and ur with any region, ltr otherwise', () => {
    for (const lang of ['ar', 'he', 'fa', 'ur', 'ar-EG', 'he-IL', 'fa-IR', 'ur-PK', 'AR-sa']) {
      const built = buildDocument(doc(text('x'), { lang, header: text('h') }));
      expect(built.dir, lang).toBe('rtl');
      expect(built.html).toContain(`<html lang="${lang}" dir="rtl">`);
      expect(built.headerHtml).toContain(`<html lang="${lang}" dir="rtl">`);
    }
    for (const lang of ['en', 'de-DE', 'fr', 'en-US']) {
      expect(buildDocument(doc(text('x'), { lang })).dir, lang).toBe('ltr');
    }
  });

  it('replaces a lang that is not a language tag with en', () => {
    for (const lang of [
      '',
      'e',
      'english',
      'ar"',
      'ar dir=rtl',
      'ar-',
      'ar--EG',
      42,
      null,
      'ar-toolongpart',
    ]) {
      const built = buildDocument(doc(text('x'), { lang }));
      expect(built.html).toContain('<html lang="en" dir="ltr">');
      expect(built.dir).toBe('ltr');
    }
  });

  it('writes the accent only when it is #rrggbb', () => {
    const valid = buildDocument(doc(text('x'), { accent: '#A1b2C3', header: text('h') }));
    expect(styleOf(valid.html)).toContain(':root { --accent: #a1b2c3; }');
    expect(valid.headerHtml).toContain('--accent: #a1b2c3;');
    for (const accent of [
      '#fff',
      '#1234567',
      'red',
      '#12345g',
      'var(--x)',
      '#123456; x: y',
      7,
      undefined,
    ]) {
      const built = buildDocument(doc(text('x'), { accent, header: text('h') }));
      expect(styleOf(built.html)).not.toContain('--accent:');
      expect(built.headerHtml).not.toContain('--accent:');
    }
  });

  it('escapes the title', () => {
    const built = buildDocument(doc(text('x'), { title: '</title><script>x</script>' }));
    expect(built.html).toContain('<title>&lt;/title&gt;&lt;script&gt;x&lt;/script&gt;</title>');
    expect(parse(built.html).title).toBe('</title><script>x</script>');
  });

  it('has one <style> with the fonts, logical properties and a screen rule', () => {
    const { html } = buildDocument(SAMPLES.everyKind as BuildInput);
    const page = parse(html);
    expect(page.querySelectorAll('style')).toHaveLength(1);
    const css = styleOf(html);
    expect(css).toContain(
      'font-family: "Noto Sans", "Noto Sans Arabic", "DejaVu Sans", sans-serif',
    );
    expect(css).toContain('@media screen');
    expect(css).toContain('dashed');
    expect(css).toContain('text-align: start');
    expect(css).toContain('margin-inline');
    expect(css).not.toMatch(
      /(^|[\s;{])(left|right)\s*:|-(left|right)\b|text-align:\s*(left|right)/,
    );
  });

  it('maps the start and end margins to the physical sides by direction', () => {
    const paper = { ...DEFAULT_PAPER, marginsMm: { top: 11, end: 22, bottom: 33, start: 44 } };
    const ltr = buildDocument(doc(text('x'), { paper, lang: 'en' }));
    expect(styleOf(ltr.html)).toContain(
      '@page { size: 210mm 297mm; margin: 11mm 22mm 33mm 44mm; }',
    );
    const rtl = buildDocument(doc(text('x'), { paper, lang: 'ar' }));
    expect(styleOf(rtl.html)).toContain(
      '@page { size: 210mm 297mm; margin: 11mm 44mm 33mm 22mm; }',
    );
    expect(rtl.paper.marginsMm).toEqual({ top: 11, end: 22, bottom: 33, start: 44 });
  });

  it('turns a landscape page and keeps the portrait size in paper', () => {
    const built = buildDocument(SAMPLES.landscapeLetter as BuildInput);
    expect(built.paper).toEqual({
      widthMm: 215.9,
      heightMm: 279.4,
      marginsMm: { top: 12.7, end: 12.7, bottom: 12.7, start: 25.4 },
      landscape: true,
    });
    expect(styleOf(built.html)).toContain('size: 279.4mm 215.9mm;');
  });

  it('falls back to A4 portrait and the default margins for paper it cannot read', () => {
    for (const paper of [
      null,
      'A4',
      {
        size: 'constructor',
        orientation: '__proto__',
        marginsMm: { top: -1, end: Number.NaN, bottom: '9', start: Infinity },
      },
    ]) {
      const built = buildDocument(doc(text('x'), { paper }));
      expect(built.paper).toEqual({
        widthMm: 210,
        heightMm: 297,
        marginsMm: DEFAULT_PAPER.marginsMm,
        landscape: false,
      });
    }
    const big = buildDocument(
      doc(text('x'), {
        paper: { ...DEFAULT_PAPER, marginsMm: { top: 1e9, end: 0, bottom: 0, start: 0 } },
      }),
    );
    expect(big.paper.marginsMm.top).toBe(100);
  });
});

describe('nodes', () => {
  it('leaves out an unknown kind, a member of the wrong type and a bad number', () => {
    const { html } = buildDocument(
      doc({
        kind: 'stack',
        children: [
          { kind: 'script', text: 'gone' },
          { kind: '__proto__' },
          { kind: 'spacer', mm: Number.NaN },
          { kind: 'spacer', mm: -3 },
          { kind: 'spacer', mm: Infinity },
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
      }),
    );
    const body = parse(html).body;
    expect(body.textContent).not.toContain('gone');
    expect(body.querySelectorAll('.p-spacer')).toHaveLength(0);
    const p = body.querySelector('p');
    expect(p?.className).toBe('p-text p-text-body');
    expect(p?.textContent).toBe('');
    expect(body.querySelector('.p-row')?.getAttribute('style')).toBeNull();
    expect(body.querySelector('colgroup')).toBeNull();
    expect(body.querySelector('th')?.className).toBe('p-table-head');
    expect(html).not.toMatch(/NaN|Infinity|undefined|-3mm/);
  });

  it('draws a table with align, widths, foot and an optional header row', () => {
    const { html } = buildDocument(SAMPLES.everyKind as BuildInput);
    const table = parse(html).querySelector('table.p-table');
    expect([...(table?.querySelectorAll('col') ?? [])].map((c) => c.getAttribute('style'))).toEqual(
      ['inline-size: 60%', 'inline-size: 20%', 'inline-size: 20%'],
    );
    expect(table?.querySelector('thead th:nth-child(2)')?.className).toBe(
      'p-table-head p-align-end',
    );
    expect(table?.querySelector('tfoot td')?.textContent).toBe('Total');
    const noHeader = parse(buildDocument(SAMPLES.invoiceTable as BuildInput).html);
    expect(noHeader.querySelector('thead')).toBeNull();
    expect(noHeader.querySelectorAll('tfoot tr')).toHaveLength(2);
  });

  it('writes an image only as a data: address of the four types and valid base64', () => {
    const image = (data: unknown) =>
      parse(buildDocument(doc({ kind: 'image', data, alt: 'Logo <b>' })).html).body;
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
      const body = image(data);
      expect(body.querySelector('img')).toBeNull();
      expect(body.querySelector('.p-image-alt')?.textContent).toBe('Logo <b>');
    }
  });

  it('draws an svg through svgToString with role img and an escaped label', () => {
    const node = {
      tag: 'svg',
      attrs: { viewBox: '0 0 10 10', role: 'presentation', 'aria-label': 'x', onload: 'alert(1)' },
      children: [
        { tag: 'script', attrs: {}, text: 'x' },
        { tag: 'rect', attrs: { width: 5, href: 'http://x' } },
      ],
    };
    const { html } = buildDocument(
      doc({ kind: 'svg', node, widthMm: 30, heightMm: Number.NaN, alt: 'Sales "Q1"' }),
    );
    const svg = parse(html).querySelector('svg');
    expect(svg?.getAttribute('role')).toBe('img');
    expect(svg?.getAttribute('aria-label')).toBe('Sales "Q1"');
    expect(svg?.getAttribute('width')).toBe('30mm');
    expect(svg?.hasAttribute('height')).toBe(false);
    expect(svg?.hasAttribute('onload')).toBe(false);
    expect(html).not.toContain('script');
    expect(html).not.toContain('http://x');
    const notSvg = buildDocument(
      doc({ kind: 'svg', node: { tag: 'g', attrs: {} }, widthMm: 1, heightMm: 1, alt: 'a' }),
    );
    expect(parse(notSvg.html).querySelector('svg')).toBeNull();
  });
});

describe('header and footer', () => {
  it('are null without a header or footer', () => {
    const built = buildDocument(doc(text('x')));
    expect(built.headerHtml).toBeNull();
    expect(built.footerHtml).toBeNull();
    expect(buildDocument(doc(text('x'), { header: { kind: 'nothing' } })).headerHtml).toBeNull();
  });

  it('fill pageNumber with the classes the renderer fills', () => {
    const built = buildDocument(SAMPLES.headerFooter as BuildInput);
    expect(built.footerHtml).toContain(
      'Page <span class="pageNumber"></span> of <span class="totalPages"></span>',
    );
    expect(built.headerHtml).toContain(
      '<span class="pageNumber"></span> / <span class="totalPages"></span>',
    );
  });

  it('hold no class but pageNumber and totalPages, no <style> element and a font size', () => {
    for (const input of Object.values(SAMPLES)) {
      const built = buildDocument(input);
      for (const html of [built.headerHtml, built.footerHtml]) {
        if (html === null) continue;
        const page = parse(html);
        expect(page.querySelectorAll('style')).toHaveLength(0);
        for (const el of page.querySelectorAll('[class]')) {
          expect(['pageNumber', 'totalPages']).toContain(el.getAttribute('class'));
        }
        // On the one element inside, not on `<body>`: Chromium drops that tag (e2e/print/margins).
        expect(page.body.getAttribute('style')).toBe('margin: 0');
        const [part, ...more] = page.body.children;
        expect(more).toHaveLength(0);
        expect(part?.getAttributeNames()).toEqual(['lang', 'dir', 'style']);
        const root = page.documentElement;
        expect(part?.getAttribute('lang')).toBe(root.getAttribute('lang'));
        expect(part?.getAttribute('dir')).toBe(root.getAttribute('dir'));
        const style = part?.getAttribute('style');
        expect(style).toContain('font-size: 9pt');
        expect(style).toContain("'Noto Sans Arabic'");
        expect(style).toMatch(/padding-inline: [\d.]+mm [\d.]+mm/);
        expect(html).not.toMatch(/class="(date|title|url)"/);
      }
    }
  });

  it('keep each inline style inside its one quoted attribute', () => {
    const built = buildDocument(SAMPLES.headerFooter as BuildInput);
    const page = parse(built.footerHtml ?? '');
    for (const el of page.querySelectorAll('[style]')) {
      const known = ['style', 'src', 'alt'];
      // The one element that holds the part.
      if (el.parentElement === page.body) known.push('lang', 'dir');
      expect(el.getAttributeNames().filter((n) => !known.includes(n))).toEqual([]);
    }
  });
});

describe('limits', () => {
  const nest = (depth: number): DocNode =>
    depth <= 1 ? text('leaf') : { kind: 'stack', children: [nest(depth - 1)] };
  const expectLimit = (input: BuildInput, limit: keyof typeof PRINT_LIMITS) => {
    let error: unknown;
    try {
      buildDocument(input);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(PrintLimitError);
    expect((error as PrintLimitError).limit).toBe(limit);
  };

  it('nodes', () => {
    const children = Array.from(
      { length: PRINT_LIMITS.nodes },
      () => ({ kind: 'divider' }) as const,
    );
    expectLimit(doc({ kind: 'stack', children }), 'nodes');
    expect(() => buildDocument(doc({ kind: 'stack', children: children.slice(1) }))).not.toThrow();
    // The header and footer count with the body.
    const half = children.slice(0, PRINT_LIMITS.nodes / 2);
    expectLimit(
      doc({ kind: 'stack', children: half }, { footer: { kind: 'stack', children: half } }),
      'nodes',
    );
  });

  it('depth', () => {
    expect(() => buildDocument(doc(nest(PRINT_LIMITS.depth)))).not.toThrow();
    expectLimit(doc(nest(PRINT_LIMITS.depth + 1)), 'depth');
    const loop: { kind: 'stack'; children: unknown[] } = { kind: 'stack', children: [] };
    loop.children.push(loop);
    expectLimit(doc(loop), 'depth');
  });

  it('imageBytes, counted as decoded bytes', () => {
    const half = 'A'.repeat(Math.ceil(((PRINT_LIMITS.imageBytes / 2) * 4) / 3) + 4);
    const image = { kind: 'image', data: { mime: 'image/png', base64: half }, alt: 'a' } as const;
    expect(() => buildDocument(doc(image))).not.toThrow();
    expectLimit(doc({ kind: 'stack', children: [image, image] }), 'imageBytes');
    expectLimit(doc(image, { header: image }), 'imageBytes');
  });

  it('tableTextBytes, counted in UTF-8', () => {
    const cell = 'é'.repeat(PRINT_LIMITS.tableTextBytes / 2);
    expect(() => buildDocument(doc({ kind: 'table', columns: [], rows: [[cell]] }))).not.toThrow();
    expectLimit(doc({ kind: 'table', columns: ['x'], rows: [[cell]] }), 'tableTextBytes');
    expectLimit(
      doc({ kind: 'table', columns: [], rows: [], foot: [[cell, 'x']] }),
      'tableTextBytes',
    );
  });

  it('tableRows', () => {
    const rows = Array.from({ length: PRINT_LIMITS.tableRows }, (_, i) => [String(i)]);
    expect(() => buildDocument(doc({ kind: 'table', columns: ['n'], rows }))).not.toThrow();
    expectLimit(doc({ kind: 'table', columns: ['n'], rows: [...rows, ['x']] }), 'tableRows');
    expectLimit(doc({ kind: 'table', columns: ['n'], rows, foot: [['total']] }), 'tableRows');
  });
});

describe('the MVP detail block', () => {
  it('builds its live print output without error', async () => {
    const registry = createRegistry();
    registerStandardBlocks(registry);
    const record = { ...row(3), values: { ...row(3).values, [SECRET]: 'TOP-SECRET-VALUE' } };
    const ctx: PrintContext = {
      lang: 'en',
      scope: { user: { id: null }, now: '2030-01-01T00:00:00.000Z', page: {}, vars: {} },
      recordTypes: [itemType()],
      record: (typeId, id) => (typeId === TYPE && id === record.id ? record : null),
      label: () => undefined,
      t: (key) => ({ 'field.empty': '—', 'list.system.createdAt': 'Created' })[key] ?? key,
    };
    const detail = await registry.get('detail')?.lazyPrint?.();
    const node = detail?.print(
      {
        id: 'b1',
        settings: detailSettings.parse({
          typeId: TYPE,
          recordId: { value: record.id },
          sections: [{ title: { en: 'Main' }, fields: [TITLE, QTY, PRICE, STATUS, 'createdAt'] }],
        }),
        emit: () => undefined,
      },
      ctx,
    );
    expect(node).toBeDefined();
    const built = buildDocument(doc(node, { title: 'Item 3' }));
    const body = parse(built.html).body;
    expect(body.querySelector('h2')?.textContent).toBe('Main');
    expect([...body.querySelectorAll('.p-field-label')].map((e) => e.textContent)).toEqual([
      'Title',
      'Quantity',
      'Price',
      'Status',
      'Created',
    ]);
    expect(body.textContent).toContain('€30.00');
    expect(body.textContent).not.toContain('TOP-SECRET-VALUE');
  });
});
