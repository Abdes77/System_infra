// @vitest-environment node
// The print renderer: a page's block tree gives a PrintNode (`print` of each block that has one),
// and the PrintNode becomes a PDF. The detail block prints the fields the user sees; a block
// without `print` is skipped without an error.

import {
  createRegistry,
  type PrintContext,
  type PrintNode,
  registerStandardBlocks,
} from '@erp/blocks';
import type { BlockNode } from '@erp/config';
import { describe, expect, it } from 'vitest';
import {
  itemType,
  PRICE,
  QTY,
  row,
  SECRET,
  STATUS,
  TITLE,
  TYPE,
} from '../../../blocks/test/list/helpers.tsx';
import { pdfText } from '../../../blocks/test/print/pdfText.ts';
import { renderPdf } from '../../src/print/pdf.tsx';
import { printTree } from '../../src/print/tree.ts';

const registry = createRegistry();
registerStandardBlocks(registry);

const record = { ...row(7), values: { ...row(7).values, [SECRET]: 'TOP-SECRET-VALUE' } };
const ctx: PrintContext = {
  lang: 'en',
  scope: { user: { id: null }, now: '2030-01-01T00:00:00.000Z', page: {}, vars: {} },
  recordTypes: [itemType()],
  record: (typeId, id) => (typeId === TYPE && id === record.id ? record : null),
  label: () => undefined,
  t: (key) => ({ 'field.empty': '—', 'field.yes': 'Yes', 'field.no': 'No' })[key] ?? key,
};
const walk = { registry, features: ['core'], scope: ctx.scope };

const detail: BlockNode = {
  id: '0190a2c4-0000-7000-8000-0000000000d1',
  type: 'detail',
  v: 1,
  settings: {
    typeId: TYPE,
    recordId: { value: record.id },
    sections: [
      { title: { en: 'Main' }, fields: [TITLE, QTY, PRICE, STATUS] },
      { title: { en: 'Hidden' }, fields: [SECRET] },
    ],
  },
};
const chart: BlockNode = {
  id: '0190a2c4-0000-7000-8000-0000000000d2',
  type: 'figure',
  v: 1,
  settings: {},
};
const page: BlockNode = {
  id: '0190a2c4-0000-7000-8000-0000000000d3',
  type: 'tabs',
  v: 1,
  settings: { variable: 'tab', tabs: [{ id: 'a', label: { en: 'A' } }] },
  slots: {
    a: [
      {
        id: '0190a2c4-0000-7000-8000-0000000000d4',
        type: 'text',
        v: 1,
        settings: { text: { en: 'Intro' } },
      },
      chart,
      detail,
    ],
  },
};

function flat(n: PrintNode): PrintNode[] {
  return 'children' in n ? [n, ...n.children.flatMap(flat)] : [n];
}

describe('printTree', () => {
  it('prints the detail block with labels and formatted values, only for visible fields', () => {
    const fields = flat(printTree(page, walk, ctx)).filter((n) => n.kind === 'field');
    expect(fields).toEqual([
      { kind: 'field', label: 'Title', value: 'Item 7' },
      { kind: 'field', label: 'Quantity', value: '7' },
      { kind: 'field', label: 'Price', value: '€70.00' },
      { kind: 'field', label: 'Status', value: 'Open' },
    ]);
    expect(JSON.stringify(printTree(page, walk, ctx))).not.toContain('TOP-SECRET-VALUE');
  });

  it('skips a block without print, and keeps the blocks around it, without an error', () => {
    const tree = printTree(page, walk, ctx);
    const texts = flat(tree).filter((n) => n.kind === 'text');
    expect(texts.map((n) => (n.kind === 'text' ? n.text : ''))).toEqual(['Intro', 'Main']);
    expect(registry.get('figure')?.print).toBeUndefined();
  });

  it('leaves out a block whose feature the tenant lacks and an unknown block', () => {
    const unknown = { ...chart, type: 'nothing_here' };
    expect(flat(printTree(unknown, walk, ctx))).toHaveLength(1);
    expect(flat(printTree(page, { ...walk, features: [] }, ctx))).toHaveLength(1);
  });
});

describe('the PDF', () => {
  it('contains the record and its visible field labels, and no hidden value', async () => {
    const blob = await renderPdf(printTree(page, walk, ctx), 'Item page');
    const bytes = Buffer.from(await blob.arrayBuffer());
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
    const text = pdfText(bytes);
    for (const wanted of ['Item page', 'Item 7', 'Title', 'Quantity', 'Price', 'Status', 'Intro']) {
      expect(text).toContain(wanted);
    }
    expect(text).not.toContain('TOP-SECRET-VALUE');
  }, 60_000);
});
