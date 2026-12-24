// `buildPrint` (step T10AS16; design part 10, 2.13, 2.15, 2.16, 10.1): a template is built for one
// record exactly as one person may see it. `admin` sees every field; `limited`'s role hides the
// deal's AMOUNT, so a field, a column of `print.lines`, a `print.value` and a `{= }` segment over
// AMOUNT print blank for them. A record the person's store does not return is
// `print_record_missing`, strict or not. The e-mail branch resolves the subject's segments.
import { newId } from '@erp/db/id';
import type { RecordRow } from '@erp/records';
import { beforeAll, describe, expect, it } from 'vitest';
import { type BuildPrintInput, buildPrint, PrintRenderError } from '../../src/print/index.ts';
import { AMOUNT, COMPANY, DEAL, NAME, objectOf, STAGE } from '../procedures/support.ts';
import {
  accessOf,
  dealField,
  type PrintWorkspace,
  pageWithRoot,
  printBlock,
  printWorkspace,
  TEMPLATES,
} from './support.ts';

/** A reference of deals to their parent deal: the lines of a deal are its child deals. */
const PARENT = newId();
const SHEET = newId();
const MAIL = newId();
/** A template and a report page whose titles name AMOUNT, hidden from `limited` (TS10AS18). */
const SLIP = newId();
const SLIP_REPORT = newId();
const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;

const sheet = printBlock(
  'print.document',
  { typeId: DEAL, accent: '#336699' },
  {
    header: [printBlock('print.text', { text: { en: 'Deal sheet header' } })],
    body: [
      printBlock('print.field', { fieldId: NAME }),
      printBlock('print.field', { fieldId: AMOUNT }),
      printBlock('print.value', { formula: 'amount * 5', label: { en: 'Five times' } }),
      printBlock('print.text', { text: { en: 'Triple [{= amount * 3 }] done' } }),
      printBlock('print.lines', {
        typeId: DEAL,
        refFieldId: PARENT,
        columns: [
          { key: 'name', fieldId: NAME },
          { key: 'amount', fieldId: AMOUNT },
          { key: 'twice', formula: 'amount * 2', label: { en: 'Twice' } },
        ],
        sort: [{ field: NAME, dir: 'asc' }],
        maxRows: 2,
      }),
      // A page number belongs in the header or footer: left out with the notice `placement`.
      printBlock('print.pageNumber', {}),
    ],
    footer: [printBlock('print.pageNumber', {})],
  },
);

const mail = printBlock(
  'email.document',
  {
    typeId: DEAL,
    subject: { en: 'Deal {= name } at [{= amount }]', fr: 'Affaire {= name }' },
    preheader: { en: 'Stage {= stage }' },
  },
  { body: [printBlock('print.field', { fieldId: NAME })] },
);

let ws: PrintWorkspace;
let admin: Awaited<ReturnType<typeof accessOf>>;
let limited: Awaited<ReturnType<typeof accessOf>>;
let deal: RecordRow;
let company: RecordRow;

const money = (amount: number) => ({ amount, currency: 'EUR' });

type As = Awaited<ReturnType<typeof accessOf>>;
const build = (as: As, input: Partial<BuildPrintInput> & Pick<BuildPrintInput, 'pageId'>) =>
  buildPrint({
    access: as.access,
    store: as.store,
    db: ws.db,
    tenantId: ws.tenantId,
    lang: 'en',
    timeZone: 'UTC',
    root: 'print.document',
    ...input,
  });

beforeAll(async () => {
  ws = await printWorkspace([
    dealField(PARENT, 'x_parent', { type: 'reference', targetTypeId: DEAL, onDelete: 'clear' }),
    pageWithRoot(SHEET, 'x_build_sheet', sheet, 'Build sheet'),
    pageWithRoot(MAIL, 'x_build_mail', mail, 'Build mail'),
    pageWithRoot(SLIP, 'x_build_slip', sheet, 'Slip {= amount }'),
    pageWithRoot(
      SLIP_REPORT,
      'x_build_slip_report',
      printBlock('report.table', {
        typeId: DEAL,
        title: { en: 'By stage' },
        groupBy: { field: STAGE },
        measures: [{ key: 'n', fn: 'count' }],
      }),
      `Report ${AMOUNT}`,
    ),
  ]);
  admin = await accessOf(ws, ws.members.admin.userId);
  limited = await accessOf(ws, ws.members.limited.userId);
  deal = await admin.store.create(DEAL, {
    values: { [NAME]: 'Parent deal', [STAGE]: 'lead', [AMOUNT]: money(777777) },
  });
  for (const [name, amount] of [
    ['Child A', 111111],
    ['Child B', 222222],
    ['Child C', 333333],
  ] as const) {
    await admin.store.create(DEAL, {
      values: { [NAME]: name, [STAGE]: 'lead', [AMOUNT]: money(amount), [PARENT]: deal.id },
    });
  }
  company = await admin.store.create(COMPANY, { values: { [COMPANY_NAME]: 'Acme' } });
}, 180_000);

describe('buildPrint: a print document', () => {
  it("prints AMOUNT's value, its formulas and the lines for admin", async () => {
    const built = await build(admin, { pageId: SHEET, recordId: deal.id });
    const html = built.document?.html ?? '';
    expect(built.title).toBe('Build sheet');
    expect(html).toContain('Parent deal');
    expect(html).toContain('7,777.77');
    // print.value: amount * 5; the text segment: amount * 3.
    expect(html).toContain('38,888.85');
    expect(html).toContain('Triple [€23,333.31] done');
    // print.lines: the first two children by name, their amounts and the formula column.
    expect(html).toContain('Child A');
    expect(html).toContain('Child B');
    expect(html).not.toContain('Child C');
    expect(html).toContain('1,111.11');
    expect(html).toContain('4,444.44');
    expect(built.document?.headerHtml).toContain('Deal sheet header');
    expect(built.document?.footerHtml).toContain('pageNumber');
    expect(built.hiddenFieldIds).toEqual([]);
    expect(built.usedFieldIds).toEqual(expect.arrayContaining([NAME, AMOUNT, PARENT]));
    expect(built.parts.subject).toBeUndefined();
  });

  it('prints AMOUNT, print.lines, print.value and a {= } segment over it blank for limited', async () => {
    const built = await build(limited, { pageId: SHEET, recordId: deal.id });
    const html = built.document?.html ?? '';
    expect(html).toContain('Parent deal');
    for (const value of [
      '7,777.77',
      '38,888.85',
      '23,333.31',
      '1,111.11',
      '2,222.22',
      '4,444.44',
    ]) {
      expect(html).not.toContain(value);
    }
    expect(html).toContain('Triple [] done');
    // The lines themselves print, without the hidden column's values.
    expect(html).toContain('Child A');
    expect(built.hiddenFieldIds).toEqual([AMOUNT]);
  });

  it('counts the notices `placement` and `truncated`', async () => {
    const built = await build(admin, { pageId: SHEET, recordId: deal.id });
    expect(built.notices).toEqual([
      { key: 'print:notice.placement', count: 1 },
      { key: 'print:notice.truncated', count: 1 },
    ]);
  });

  it('throws print_record_missing for a record the person cannot read, strict or not', async () => {
    // limited reads no company (admin does); a deal id that does not exist is no record either.
    expect(await admin.store.get(COMPANY, company.id)).not.toBeNull();
    expect(await build(admin, { pageId: TEMPLATES.company, recordId: company.id })).toBeTruthy();
    for (const strict of [false, true]) {
      await expect(
        build(limited, { pageId: TEMPLATES.company, recordId: company.id, strict }),
      ).rejects.toMatchObject({ name: 'PrintRenderError', code: 'print_record_missing' });
      await expect(
        build(admin, { pageId: SHEET, recordId: newId(), strict }),
      ).rejects.toBeInstanceOf(PrintRenderError);
    }
  });

  it('throws print_template_missing for a page that is no template of that root', async () => {
    await expect(
      build(admin, { pageId: TEMPLATES.plain, recordId: deal.id }),
    ).rejects.toMatchObject({ code: 'print_template_missing' });
    await expect(
      build(admin, { pageId: MAIL, recordId: deal.id, root: 'print.document' }),
    ).rejects.toMatchObject({ code: 'print_template_missing' });
  });

  it('refuses the report root (not built here)', async () => {
    await expect(
      build(admin, { pageId: SHEET, recordId: deal.id, root: 'report' }),
    ).rejects.toThrow(/not built/);
  });
});

describe('buildPrint: a title that names a hidden field', () => {
  it('is empty in the result and in the document of a template, and stays for who may read it', async () => {
    const ours = await build(limited, { pageId: SLIP, recordId: deal.id });
    expect(ours.title).toBe('');
    expect(ours.document?.html).toContain('Parent deal');
    expect(ours.document?.html).not.toContain('Slip');
    // The body stays the stored one: the hidden field is blanked, not cut out.
    expect(ours.document?.html).toContain('Triple [] done');
    expect(ours.hiddenFieldIds).toEqual([AMOUNT]);
    const theirs = await build(admin, { pageId: SLIP, recordId: deal.id });
    expect(theirs.title).toBe('Slip {= amount }');
    expect(theirs.document?.html).toContain('Slip {= amount }');
  });

  // TUI10S04: a report file is the page the person sees, and this page is not given to them.
  it.each(['pdf', 'xlsx'] as const)(
    'makes no report as %s: the page is dropped',
    async (format) => {
      const input = { pageId: SLIP_REPORT, root: 'report', format } as const;
      await expect(build(limited, input)).rejects.toMatchObject({ code: 'print_template_missing' });
      const theirs = await build(admin, input);
      expect(theirs.title).toBe(`Report ${AMOUNT}`);
      if (format === 'pdf') expect(theirs.document?.html).toContain(`Report ${AMOUNT}`);
    },
  );
});

describe('buildPrint: an e-mail', () => {
  it('resolves the subject and preheader segments, document null', async () => {
    const built = await build(admin, { pageId: MAIL, recordId: deal.id, root: 'email.document' });
    expect(built.document).toBeNull();
    expect(built.parts.subject).toBe('Deal Parent deal at [€7,777.77]');
    expect(built.parts.preheader).toBe('Stage Lead');
    expect(built.parts.header).toBeNull();
    expect(JSON.stringify(built.parts.body)).toContain('Parent deal');
    const fr = await build(admin, {
      pageId: MAIL,
      recordId: deal.id,
      root: 'email.document',
      lang: 'fr',
    });
    expect(fr.parts.subject).toBe('Affaire Parent deal');
  });

  it('prints a segment over AMOUNT empty for limited', async () => {
    const built = await build(limited, {
      pageId: MAIL,
      recordId: deal.id,
      root: 'email.document',
    });
    expect(built.document).toBeNull();
    expect(built.parts.subject).toBe('Deal Parent deal at []');
    expect(built.hiddenFieldIds).toEqual([AMOUNT]);
  });
});
