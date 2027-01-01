// The document model of @erp/print: PrintNode of the MVP blocks is a DocNode, the MVP block
// outputs have the declared shapes, and the constants and helpers have their stated values.
import { describe, expect, expectTypeOf, it } from 'vitest';
import { detailSettings } from '../../blocks/src/blocks/detail/settings.ts';
import type { PrintNode } from '../../blocks/src/contract.ts';
import {
  createRegistry,
  type PrintContext,
  registerStandardBlocks,
} from '../../blocks/src/index.ts';
import { itemType, PRICE, QTY, row, STATUS, TITLE, TYPE } from '../../blocks/test/list/helpers.tsx';
import { dirOf } from '../../i18n/src/text.ts';
import {
  type Align,
  type ChartSpec,
  DEFAULT_PAPER,
  type DocNode,
  type ImageData,
  PAPER_SIZES,
  PRINT_LIMITS,
  PrintLimitError,
  type SvgNode,
  textDir,
  type XlsxCell,
  type XlsxSheet,
} from '../src/index.ts';

const KINDS = [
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
] as const;

describe('the types', () => {
  it('accepts every PrintNode as a DocNode and refuses an unknown kind', () => {
    expectTypeOf<PrintNode>().toExtend<DocNode>();
    const node: PrintNode = {
      kind: 'stack',
      children: [{ kind: 'text', text: 'x', style: 'body' }],
    };
    const doc: DocNode = node;
    expect(doc.kind).toBe('stack');
    // @ts-expect-error an unknown kind is not a DocNode
    const bad: DocNode = { kind: 'banner', text: 'x' };
    expect(bad).toBeDefined();
  });

  it('names the supporting types', () => {
    const align: Align = 'center';
    const image: ImageData = { mime: 'image/png', base64: '' };
    const svg: SvgNode = {
      tag: 'svg',
      attrs: { width: 1 },
      children: [{ tag: 'title', attrs: {}, text: 't' }],
    };
    const cell: XlsxCell = { money: 100, currency: 'EUR', digits: 2 };
    const sheet: XlsxSheet = {
      name: 'S',
      columns: [{ title: 'a' }],
      rows: [[cell, null, 'x', 1, true, { date: '2030-01-01' }]],
    };
    const chart: ChartSpec = {
      kind: 'bar',
      categories: ['a'],
      series: [{ name: 's', values: [1, null] }],
      widthPx: 100,
      heightPx: 50,
      dir: 'ltr',
      valueLabel: String,
    };
    expect([align, image.mime, svg.tag, sheet.name, chart.kind]).toHaveLength(5);
  });
});

// ---------- structural check of a block's print output ----------

const isStr = (v: unknown): v is string => typeof v === 'string';
const isNum = (v: unknown): v is number => typeof v === 'number';
const opt = (v: unknown, ok: (x: unknown) => boolean) => v === undefined || ok(v);
const ALIGN = ['start', 'center', 'end'];
const isAlign = (v: unknown) => ALIGN.includes(v as string);
const strRows = (v: unknown) =>
  Array.isArray(v) && v.every((r) => Array.isArray(r) && r.every(isStr));

/** Returns the problems of a node: its kind must be one of the 13, its members must fit. */
function problems(node: unknown, path = '$'): string[] {
  if (typeof node !== 'object' || node === null) return [`${path}: not an object`];
  const n = node as Record<string, unknown>;
  const bad = (what: string) => [`${path}: ${what}`];
  const kids = () =>
    Array.isArray(n.children)
      ? n.children.flatMap((c, i) => problems(c, `${path}.children[${i}]`))
      : bad('children is not an array');
  switch (n.kind) {
    case 'text':
      return isStr(n.text) &&
        opt(n.style, (s) => ['title', 'heading', 'body', 'muted', 'small'].includes(s as string)) &&
        opt(n.align, isAlign) &&
        opt(n.bold, (b) => typeof b === 'boolean')
        ? []
        : bad('text members');
    case 'field':
      return isStr(n.label) && isStr(n.value) ? [] : bad('field members');
    case 'table':
      return Array.isArray(n.columns) &&
        n.columns.every(isStr) &&
        strRows(n.rows) &&
        opt(n.foot, strRows) &&
        opt(n.align, (a) => Array.isArray(a) && a.every(isAlign)) &&
        opt(n.widths, (w) => Array.isArray(w) && w.every(isNum)) &&
        opt(n.header, (h) => typeof h === 'boolean')
        ? []
        : bad('table members');
    case 'stack':
      return kids();
    case 'row':
      return opt(n.gapMm, isNum) ? kids() : bad('row gapMm');
    case 'divider':
    case 'pageBreak':
      return [];
    case 'columns':
      return Array.isArray(n.widths) && n.widths.every(isNum) ? kids() : bad('columns widths');
    case 'keyValues':
      return Array.isArray(n.rows) &&
        n.rows.every(
          (r) =>
            isStr((r as Record<string, unknown>).label) &&
            isStr((r as Record<string, unknown>).value) &&
            opt((r as Record<string, unknown>).strong, (s) => typeof s === 'boolean'),
        ) &&
        opt(n.align, isAlign)
        ? []
        : bad('keyValues members');
    case 'image':
      return (n.data === null || typeof n.data === 'object') && isStr(n.alt)
        ? []
        : bad('image members');
    case 'svg':
      return typeof n.node === 'object' && isNum(n.widthMm) && isNum(n.heightMm) && isStr(n.alt)
        ? []
        : bad('svg members');
    case 'spacer':
      return isNum(n.mm) ? [] : bad('spacer mm');
    case 'pageNumber':
      return isStr(n.text) ? [] : bad('pageNumber text');
    default:
      return bad(`unknown kind ${String(n.kind)}`);
  }
}

const registry = createRegistry();
registerStandardBlocks(registry);
const record = row(3);
const ctx: PrintContext = {
  lang: 'en',
  scope: { user: { id: null }, now: '2030-01-01T00:00:00.000Z', page: {}, vars: {} },
  recordTypes: [itemType()],
  record: (typeId, id) => (typeId === TYPE && id === record.id ? record : null),
  label: () => undefined,
  t: (key) => ({ 'field.empty': '—', 'list.system.createdAt': 'Created' })[key] ?? key,
};

describe('the print output of the MVP blocks', () => {
  it('has the declared shape for detail', async () => {
    const settings = detailSettings.parse({
      typeId: TYPE,
      recordId: { value: record.id },
      sections: [{ title: { en: 'Main' }, fields: [TITLE, QTY, PRICE, STATUS, 'createdAt'] }],
    });
    const detail = await registry.get('detail')?.lazyPrint?.();
    const node = detail?.print({ id: 'b1', settings, emit: () => undefined }, ctx);
    expect(node?.kind).toBe('stack');
    expect(JSON.stringify(node)).toContain('Item 3');
    expect(problems(node)).toEqual([]);
    const asDoc: DocNode | undefined = node;
    expect(asDoc).toBeDefined();
  });

  it('has the declared shape for text', () => {
    const def = registry.get('text');
    const node = def?.print?.(
      { id: 't1', settings: { text: { en: 'Hello' } }, emit: () => undefined },
      ctx,
    );
    expect(node).toEqual({ kind: 'text', text: 'Hello' });
    expect(problems(node)).toEqual([]);
  });

  it('the structural check refuses a wrong node', () => {
    expect(problems({ kind: 'banner' })).not.toEqual([]);
    expect(problems({ kind: 'text', text: 3 })).not.toEqual([]);
    expect(problems({ kind: 'stack', children: [{ kind: 'field', label: 'a' }] })).not.toEqual([]);
    expect(KINDS).toHaveLength(13);
  });
});

describe('the constants', () => {
  it('has the paper sizes', () => {
    expect(PAPER_SIZES).toEqual({
      A4: { widthMm: 210, heightMm: 297 },
      A5: { widthMm: 148, heightMm: 210 },
      Letter: { widthMm: 215.9, heightMm: 279.4 },
      Legal: { widthMm: 215.9, heightMm: 355.6 },
    });
  });

  it('has the limits', () => {
    expect(PRINT_LIMITS).toEqual({
      nodes: 20000,
      depth: 30,
      imageBytes: 10 * 1024 * 1024,
      tableTextBytes: 2 * 1024 * 1024,
      tableRows: 1000,
      chartCategories: 50,
      chartSeries: 8,
      xlsxSheets: 20,
      xlsxRows: 100000,
      xlsxSheetName: 31,
    });
  });

  it('has the default paper', () => {
    expect(DEFAULT_PAPER).toEqual({
      size: 'A4',
      orientation: 'portrait',
      marginsMm: { top: 20, end: 15, bottom: 20, start: 15 },
    });
  });

  it('PrintLimitError carries the limit and the actual value', () => {
    const e = new PrintLimitError('tableRows', 1001);
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe('PrintLimitError');
    expect(e.limit).toBe('tableRows');
    expect(e.actual).toBe(1001);
  });
});

describe('textDir', () => {
  it.each(['en', 'ar', 'ar-XB', 'he-IL', 'fa', 'ur-PK', 'fr', 'AR'])(
    'equals dirOf for %s',
    (lang) => {
      expect(textDir(lang)).toBe(dirOf(lang));
    },
  );

  it('is rtl for ar, he, fa, ur and ltr for en', () => {
    expect(['ar', 'he-IL', 'fa', 'ur-PK'].map(textDir)).toEqual(['rtl', 'rtl', 'rtl', 'rtl']);
    expect(textDir('en')).toBe('ltr');
  });
});
