// Right-to-left documents (step T10AS10; design part 10, 2.9 and 2.12, Q10.34): the same template
// built in `ar` and in `en`. Arabic gets `dir="rtl"`; the reading order of the blocks is the
// document's and the mirroring the browser's, so the logical order is the same in both; alignment
// is written as `start` and `end` only; numbers and dates follow the language.

import { newId } from '@erp/db/id';
import { formatDate, formatMoney } from '@erp/print/format';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildPrint } from '../../src/print/index.ts';
import { AMOUNT, DEAL, NAME, STAGE } from '../procedures/support.ts';
import {
  accessOf,
  dealField,
  type PrintWorkspace,
  pageWithRoot,
  printBlock,
  printWorkspace,
} from './support.ts';

const PARENT = newId();
const SIGNED = newId();
const SHEET = newId();

const sheet = printBlock(
  'print.document',
  { typeId: DEAL },
  {
    body: [
      printBlock(
        'print.columns',
        { widths: [1, 2] },
        {
          c1: [printBlock('print.text', { text: { en: 'FIRSTCOLUMN', ar: 'FIRSTCOLUMN' } })],
          c2: [printBlock('print.text', { text: { en: 'SECONDCOLUMN', ar: 'SECONDCOLUMN' } })],
        },
      ),
      printBlock('print.lines', {
        typeId: DEAL,
        refFieldId: PARENT,
        columns: [
          { key: 'name', fieldId: NAME, label: { en: 'NAMEHEAD' }, align: 'start' },
          { key: 'amount', fieldId: AMOUNT, label: { en: 'AMOUNTHEAD' }, align: 'end' },
        ],
        sort: [{ field: NAME, dir: 'asc' }],
      }),
      printBlock('print.fields', {
        fields: [{ fieldId: NAME }, { fieldId: AMOUNT }, { fieldId: SIGNED }],
        columns: 2,
      }),
    ],
  },
);

let ws: PrintWorkspace;
let admin: Awaited<ReturnType<typeof accessOf>>;
let dealId: string;

const build = (lang: string) =>
  buildPrint({
    access: admin.access,
    store: admin.store,
    db: ws.db,
    tenantId: ws.tenantId,
    lang,
    timeZone: 'UTC',
    root: 'print.document',
    pageId: SHEET,
    recordId: dealId,
    now: new Date('2026-12-10T10:00:00Z'),
  });

beforeAll(async () => {
  ws = await printWorkspace([
    dealField(PARENT, 'x_rtl_parent', { type: 'reference', targetTypeId: DEAL, onDelete: 'clear' }),
    dealField(SIGNED, 'x_rtl_signed', { type: 'date' }),
    pageWithRoot(SHEET, 'x_rtl_sheet', sheet, 'Sheet'),
  ]);
  admin = await accessOf(ws, ws.members.admin.userId);
  const money = (amount: number) => ({ amount, currency: 'EUR' });
  const deal = await admin.store.create(DEAL, {
    values: {
      [NAME]: 'Parent',
      [STAGE]: 'lead',
      [AMOUNT]: money(1234567),
      [SIGNED]: '2026-12-10',
    },
  });
  dealId = deal.id;
  await admin.store.create(DEAL, {
    values: { [NAME]: 'Child', [STAGE]: 'lead', [AMOUNT]: money(7654321), [PARENT]: deal.id },
  });
}, 180_000);

describe('a document in Arabic', () => {
  it('is right to left on the page and on its tables, and left to right in English', async () => {
    const ar = (await build('ar')).document?.html ?? '';
    const en = (await build('en')).document?.html ?? '';
    expect(ar).toMatch(/<html [^>]*dir="rtl"/);
    expect(en).toMatch(/<html [^>]*dir="ltr"/);
    for (const table of ar.match(/<table[^>]*>/g) ?? []) {
      expect(table).not.toMatch(/dir="ltr"/);
    }
    expect(en).not.toContain('dir="rtl"');
  });

  it('keeps the logical order of the columns and the table columns in both languages', async () => {
    const ar = (await build('ar')).document?.html ?? '';
    const en = (await build('en')).document?.html ?? '';
    for (const html of [ar, en]) {
      expect(html.indexOf('FIRSTCOLUMN')).toBeGreaterThan(-1);
      expect(html.indexOf('FIRSTCOLUMN')).toBeLessThan(html.indexOf('SECONDCOLUMN'));
      expect(html.indexOf('NAMEHEAD')).toBeLessThan(html.indexOf('AMOUNTHEAD'));
    }
  });

  it('writes alignment as start and end and no physical direction in the styles', async () => {
    const built = await build('ar');
    const html = built.document?.html ?? '';
    expect(html).toContain('align-start');
    expect(html).toContain('align-end');
    for (const part of [html, built.document?.headerHtml ?? '', built.document?.footerHtml ?? '']) {
      expect(part).not.toMatch(/\balign-(left|right)\b/);
      expect(part).not.toMatch(/text-align\s*:\s*(left|right)/);
      expect(part).not.toMatch(/\b(margin|padding)-(left|right)\b/);
      expect(part).not.toMatch(/\b(float|clear)\s*:\s*(left|right)/);
      expect(part).not.toMatch(/(?<![\w-])(left|right)\s*:/);
    }
  });

  it('formats numbers and dates for the language', async () => {
    const ar = (await build('ar')).document?.html ?? '';
    const en = (await build('en')).document?.html ?? '';
    const money = { amount: 1234567, currency: 'EUR' };
    expect(formatMoney(money, 'ar')).not.toBe(formatMoney(money, 'en'));
    expect(ar).toContain(formatMoney(money, 'ar'));
    expect(en).toContain(formatMoney(money, 'en'));
    expect(formatDate('2026-12-10', 'ar')).not.toBe(formatDate('2026-12-10', 'en'));
    expect(ar).toContain(formatDate('2026-12-10', 'ar'));
    expect(en).toContain(formatDate('2026-12-10', 'en'));
  });
});
