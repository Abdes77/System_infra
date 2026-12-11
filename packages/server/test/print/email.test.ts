// `renderEmailTemplate` (step T10AS08; design part 10, 2.4 and 10.1): an `email.document` page
// becomes a subject, an HTML body and a text body as one person may see it. `admin` sees every
// field; `limited`'s role hides the deal's AMOUNT, so the field, the subject's `{= }` segment and
// the preheader over it are blank for them in all three outputs. No record gives empty segments.
// The subject and the preheader are one plain line of at most 200 characters, and the HTML holds
// no markup from a record value. A person who is no member, a page that is no e-mail template and
// a record the person cannot read are refused with the codes of `PrintRenderError`.
import { newId } from '@erp/db/id';
import type { RecordRow } from '@erp/records';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  PrintRenderError,
  plainLine,
  type RenderEmailInput,
  renderEmailTemplate,
} from '../../src/print/index.ts';
import { AMOUNT, COMPANY, DEAL, NAME, objectOf, STAGE } from '../procedures/support.ts';
import {
  accessOf,
  type PrintWorkspace,
  pageWithRoot,
  printBlock,
  printWorkspace,
  TEMPLATES,
} from './support.ts';

const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
/** A text field refuses `\r` and `\n`, but takes a line separator and a tab. */
const BREAK = `${String.fromCharCode(0x2028)}\t`;
const MAIL = newId();
const LONG = newId();
const PLAIN = newId();

const mail = printBlock(
  'email.document',
  {
    typeId: DEAL,
    subject: { en: 'Deal {= name } at [{= amount }]', 'ar-XB': 'Arabic {= name }' },
    preheader: { en: 'Stage {= stage } [{= amount }]' },
  },
  {
    body: [
      printBlock('print.field', { fieldId: NAME }),
      printBlock('print.field', { fieldId: AMOUNT }),
    ],
  },
);
// A subject with a line break and a header injection attempt, then a 300-character record value;
// a preheader likewise (a template text is at most 200 characters, a text field 500).
const long = printBlock(
  'email.document',
  {
    typeId: DEAL,
    subject: { en: 'First line\r\nBcc: evil@example.test\n{= name }' },
    preheader: { en: 'Pre\nheader {= name }' },
  },
  { body: [printBlock('print.field', { fieldId: NAME })] },
);

let ws: PrintWorkspace;
let deal: RecordRow;
let evil: RecordRow;
let wide: RecordRow;
let company: RecordRow;

const money = (amount: number) => ({ amount, currency: 'EUR' });
const render = (userId: string, over: Partial<RenderEmailInput> = {}) =>
  renderEmailTemplate(ws.db, { tenantId: ws.tenantId, userId, pageId: MAIL, ...over });

/** The code of the `PrintRenderError` a call is refused with. */
async function codeOf(call: Promise<unknown>): Promise<string> {
  try {
    await call;
  } catch (error) {
    if (error instanceof PrintRenderError) return error.code;
    throw error;
  }
  throw new Error('the call was not refused');
}

beforeAll(async () => {
  ws = await printWorkspace([
    pageWithRoot(MAIL, 'x_email_mail', mail, 'Mail'),
    pageWithRoot(LONG, 'x_email_long', long, 'Long mail'),
    pageWithRoot(
      PLAIN,
      'x_email_plain',
      printBlock('print.document', { typeId: DEAL }, { header: [], body: [], footer: [] }),
      'Sheet',
    ),
  ]);
  const admin = await accessOf(ws, ws.members.admin.userId);
  deal = await admin.store.create(DEAL, {
    values: { [NAME]: 'Big deal', [STAGE]: 'lead', [AMOUNT]: money(123400) },
  });
  evil = await admin.store.create(DEAL, {
    values: {
      [NAME]: `<script>alert(1)</script>${BREAK}Bcc: x@example.test`,
      [STAGE]: 'lead',
      [AMOUNT]: money(500),
    },
  });
  wide = await admin.store.create(DEAL, {
    values: { [NAME]: 'y'.repeat(300), [STAGE]: 'lead', [AMOUNT]: money(1) },
  });
  company = await admin.store.create(COMPANY, { values: { [COMPANY_NAME]: 'Acme' } });
}, 180_000);

describe('renderEmailTemplate', () => {
  it('gives the admin the amount in the subject, the HTML and the text', async () => {
    const out = await render(ws.members.admin.userId, { recordId: deal.id });
    expect(out.subject).toBe('Deal Big deal at [€1,234.00]');
    expect(out.html).toContain('Big deal');
    expect(out.html).toContain('1,234.00');
    expect(out.text).toContain('Big deal');
    expect(out.text).toContain('1,234.00');
    expect(out.html).toMatch(/<html[^>]* lang="en"/);
  });

  it('prints the hidden amount blank in the subject, the HTML and the text for limited', async () => {
    const out = await render(ws.members.limited.userId, { recordId: deal.id });
    expect(out.subject).toBe('Deal Big deal at []');
    for (const part of [out.subject, out.html, out.text]) {
      expect(part).not.toContain('1,234');
      expect(part).not.toContain('123400');
    }
    expect(out.html).toContain('Big deal');
    expect(out.text).toContain('Big deal');
    // The preheader is built from the same hidden value: blank too.
    expect(out.html).toContain('Stage Lead []');
  });

  it('gives empty segments and no field values when no record is given', async () => {
    const out = await render(ws.members.admin.userId);
    expect(out.subject).toBe('Deal at []');
    expect(out.html).not.toContain('Big deal');
    expect(out.html).not.toContain('1,234');
    expect(out.text).not.toContain('Big deal');
  });

  it('picks the language: the template text and the document language', async () => {
    const out = await render(ws.members.admin.userId, { recordId: deal.id, lang: 'ar-XB' });
    expect(out.subject).toBe('Arabic Big deal');
    expect(out.html).toMatch(/<html[^>]* lang="ar-XB"/);
    expect(out.html).toMatch(/dir="rtl"/);
  });

  it('makes the subject and the preheader one line of at most 200 characters', async () => {
    const out = await render(ws.members.admin.userId, { pageId: LONG, recordId: wide.id });
    expect(out.subject).toHaveLength(200);
    expect(out.subject).not.toMatch(/[\p{Cc}\p{Zl}\p{Zp}]/u);
    expect(out.subject.startsWith('First line Bcc: evil@example.test yyy')).toBe(true);
    const preheader = /Pre header y+/.exec(out.html)?.[0] ?? '';
    expect(preheader).toHaveLength(200);
    expect(out.html).not.toMatch(/Pre\nheader/);
  });

  it('removes the breaks that a record value brings into the subject', async () => {
    const out = await render(ws.members.admin.userId, { recordId: evil.id });
    expect(out.subject).not.toMatch(/[\r\n]/);
    expect(out.subject).toContain('Bcc: x@example.test');
  });

  it('holds no markup of a record value in the HTML', async () => {
    const out = await render(ws.members.admin.userId, { recordId: evil.id });
    expect(out.html).not.toContain('<script');
    expect(out.html).toContain('&lt;script&gt;');
  });

  it('refuses with the code of what is missing', async () => {
    const admin = ws.members.admin.userId;
    expect(await codeOf(render(newId(), { recordId: deal.id }))).toBe('print_member_missing');
    expect(await codeOf(render(admin, { pageId: PLAIN, recordId: deal.id }))).toBe(
      'print_template_missing',
    );
    expect(await codeOf(render(admin, { pageId: TEMPLATES.deal }))).toBe('print_template_missing');
    expect(await codeOf(render(admin, { pageId: newId() }))).toBe('print_template_missing');
    expect(await codeOf(render(admin, { recordId: newId() }))).toBe('print_record_missing');
    expect(await codeOf(render(admin, { recordId: company.id }))).toBe('print_record_missing');
    // Control: the template of the workspace, with no record, builds.
    const out = await render(admin, { pageId: TEMPLATES.email });
    expect(out.subject).toBe('About your deal');
  });

  it('refuses to be used with the database of another tenant', async () => {
    await expect(
      renderEmailTemplate(ws.db, {
        tenantId: newId(),
        userId: ws.members.admin.userId,
        pageId: MAIL,
      }),
    ).rejects.toThrow('not of the tenant');
  });
});

describe('plainLine', () => {
  it('folds control characters and breaks into single spaces and cuts at 200 characters', () => {
    expect(plainLine('  a\r\nb\tc\u0000d  ')).toBe('a b c d');
    expect(plainLine('x'.repeat(250))).toHaveLength(200);
    // Never half of a character of two code units.
    expect([...plainLine('😀'.repeat(250))]).toHaveLength(200);
    expect(plainLine('\n\r')).toBe('');
  });
});
