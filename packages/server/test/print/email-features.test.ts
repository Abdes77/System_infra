// A company with `print.emails` and without `print.templates` (step TUI10S09; design part 10,
// section 7: it designs e-mail templates): the inner print blocks of an `email.document` carry the
// feature `print.templates`, and `buildPrint` builds an e-mail as if it were on, so the e-mail has
// its body. A print document stays refused, and with both features off nothing is built.
import { newId } from '@erp/db/id';
import type { RecordRow } from '@erp/records';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildPrint } from '../../src/print/build.ts';
import { PrintRenderError, renderEmailTemplate } from '../../src/print/index.ts';
import { testApp } from '../../src/testing.ts';
import {
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { accessOf, grantFeatures, pageWithRoot, printBlock } from './support.ts';

const MAIL = newId();
const mail = printBlock(
  'email.document',
  { typeId: DEAL, subject: { en: 'About {= name }' } },
  {
    body: [
      printBlock('print.text', { text: { en: 'Dear customer' } }),
      printBlock('print.field', { fieldId: NAME }),
    ],
  },
);
const SHEET = newId();
const sheet = printBlock(
  'print.document',
  { typeId: DEAL },
  { header: [], body: [printBlock('print.field', { fieldId: NAME })], footer: [] },
);

const pages = () => [
  pageWithRoot(MAIL, 'x_print_mail_only', mail),
  pageWithRoot(SHEET, 'x_print_sheet_only', sheet),
];

let app: ReturnType<typeof testApp>;
/** Has `print.emails` alone. */
let ws: Workspace;
/** Has neither print feature. */
let bare: Workspace;

/** Calls a procedure of `w` as `m`. */
async function call<T>(w: Workspace, m: Member, procedure: string, input: unknown) {
  const res = await app.fetch(
    new Request(`https://${w.host}/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${w.host}`,
        cookie: m.session.cookie,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const body = (await res.json()) as { json?: unknown };
  return { status: res.status, data: (body.json ?? body) as T };
}
let deal: RecordRow;
let name: string;

beforeAll(async () => {
  app = testApp();
  ws = await crmWorkspace('standard', pages());
  bare = await crmWorkspace('standard', pages());
  await grantFeatures(ws.tenantId, ['print.emails']);
  const found = await accessOf(ws, ws.members.admin.userId);
  name = 'Big deal';
  deal = await found.store.create(DEAL, { values: { [NAME]: name, [STAGE]: 'lead' } });
}, 180_000);

const build = async (pageId: string, root: 'print.document' | 'email.document', on: string[]) => {
  const found = await accessOf(ws, ws.members.admin.userId);
  return buildPrint({
    access: { ...found.access, features: on },
    store: found.store,
    db: ws.db,
    tenantId: ws.tenantId,
    pageId,
    recordId: deal.id,
    lang: 'en',
    timeZone: 'UTC',
    root,
  });
};

describe('an e-mail of a company with print.emails alone', () => {
  it('has its body from renderEmailTemplate', async () => {
    const built = await renderEmailTemplate(ws.db, {
      tenantId: ws.tenantId,
      userId: ws.members.admin.userId,
      pageId: MAIL,
      recordId: deal.id,
    });
    expect(built.subject).toBe(`About ${name}`);
    expect(built.text).toContain('Dear customer');
    expect(built.text).toContain(name);
    expect(built.html).toContain('Dear customer');
  });

  it('has its text from print.emailPreview', async () => {
    const res = await call<{ text: string }>(ws, ws.members.admin, 'print.emailPreview', {
      pageId: MAIL,
      recordId: deal.id,
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.text).toContain('Dear customer');
    expect(res.data.text).toContain(name);
  });

  it('refuses a print document, by the procedure and by buildPrint', async () => {
    const res = await call(ws, ws.members.admin, 'print.preview', {
      pageId: SHEET,
      recordId: deal.id,
    });
    expect(res.status).not.toBe(200);
    await expect(build(SHEET, 'print.document', ['print.emails'])).rejects.toBeInstanceOf(
      PrintRenderError,
    );
  });

  it('is not built by a procedure for a company with both features off', async () => {
    for (const [procedure, pageId] of [
      ['print.emailPreview', MAIL],
      ['print.preview', SHEET],
    ] as const) {
      const res = await call(bare, bare.members.admin, procedure, { pageId });
      const full = await call(bare, bare.members.admin, procedure, { pageId, recordId: deal.id });
      expect(res.status, procedure).not.toBe(200);
      expect(full.status, procedure).not.toBe(200);
      expect(JSON.stringify(full.data), procedure).not.toContain('Dear customer');
    }
  });

  it('gets no inner block and no print document from buildPrint without any feature', async () => {
    const built = await build(MAIL, 'email.document', []);
    expect(JSON.stringify(built.parts.body)).not.toContain('Dear customer');
    await expect(build(SHEET, 'print.document', [])).rejects.toBeInstanceOf(PrintRenderError);
  });
});
