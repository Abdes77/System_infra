// The three starters of the builder's menu "New page" on a real workspace (TUI10S17; SPEC, "Rows 73
// and 76"): the operations they make go through `builder.draftApply` and `builder.publish`, and what
// they made is then used as a person uses it: the print template by `print.render` and its job, the
// e-mail template by `print.emailPreview`, the report page by `reports.export` in both formats and
// from the menu. The renderer is the fake one. No browser does this: a publish on the gallery changes
// the permissions version other browser tests share.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type ConfigLayer, type DraftOp, effectiveConfig, type LiveObject } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache } from '@erp/permissions/server';
import type { RecordRow } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRegistry, registerStandardBlocks } from '../../../blocks/src/index.ts';
import { pdfText } from '../../../blocks/test/print/pdfText.ts';
import { builderRegistry } from '../../../builder/src/print/registry.ts';
import { typesOf } from '../../../builder/src/schema-editor/model.ts';
import {
  emailTemplate,
  printTemplate,
  reportPage,
  type Starter,
} from '../../../builder/src/starters/model.ts';
import en from '../../../i18n/locales/en.json' with { type: 'json' };
import { initI18n } from '../../../i18n/src/index.ts';
import { objectStore } from '../../src/adapters/object-store.ts';
import { registerServerJobs } from '../../src/index.ts';
import { readOutput } from '../../src/print/outputs.ts';
import { testApp } from '../../src/testing.ts';
import { callAs } from '../isolation/api.ts';
import { AMOUNT, DEAL, NAME, STAGE } from '../procedures/support.ts';
import { REPORT_FEATURES, readXlsx } from '../reports/support.ts';
import {
  accessOf,
  grantFeatures,
  PRINT_FEATURES,
  type PrintWorkspace,
  printWorkspace,
} from './support.ts';

const FEATURES = [...PRINT_FEATURES, ...REPORT_FEATURES];
const STARTERS = [
  [printTemplate, 'Deal (print)'],
  [emailTemplate, 'Deal (e-mail)'],
  [reportPage, 'Deal report'],
] as const;

let ws: PrintWorkspace;
let app: ReturnType<typeof testApp>;
let deal: RecordRow;
/** The pages the starters made, by the starter's key. */
const pages: Record<string, string> = {};
const DEAL_NAME = `Starter deal ${Date.now().toString(36)}`;

const folder = () => mkdtempSync(join(tmpdir(), 'erp-starters-'));
const dirs = { objects: folder(), pdf: folder() };
const stubEnv = () => {
  vi.stubEnv('FILES_S3_BUCKET', '');
  vi.stubEnv('FILES_SCAN', 'eicar');
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('APP_ENV', 'test');
  vi.stubEnv('FILES_DIR', dirs.objects);
  vi.stubEnv('FAKE_PDF_DIR', dirs.pdf);
  vi.stubEnv('PDF_RENDERER_URL', '');
};

/** A call of the workspace's admin that has to succeed. */
async function ask<T>(procedure: string, input: unknown = {}): Promise<T> {
  const { cookie } = ws.members.admin.session;
  const res = await callAs(app, { host: ws.host, cookie }, procedure as never, input as never);
  expect(res.status, `${procedure}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data as T;
}

interface Draft {
  draft: { rev: number; baseVersion: number; doc: never };
  layers?: ConfigLayer[];
}
/** The live objects of the draft, as the builder works them out. */
async function draftNow(): Promise<{ rev: number; baseVersion: number; objects: LiveObject[] }> {
  const { draft, layers } = await ask<Draft>('builder.draftGet');
  const { rev, baseVersion, doc } = draft;
  return { rev, baseVersion, objects: effectiveConfig({ layers: layers ?? [], doc }).objects };
}

/** Makes the page of `starter` as the dialog "New page" does, in the draft. */
async function make(starter: Starter, title: string): Promise<void> {
  const { rev, objects } = await draftNow();
  const blocks = createRegistry();
  registerStandardBlocks(blocks);
  const type = typesOf(objects, new Set()).find((t) => t.id === DEAL);
  const { ops, pageId } = starter.ops({
    type,
    title: { en: title },
    takenKeys: new Set(objects.map((o) => o.key)),
    prefix: 'x_',
    registry: builderRegistry(blocks, FEATURES),
    objects,
    features: FEATURES,
    toMenu: true,
  });
  await ask('builder.draftApply', { expectedRev: rev, ops: ops as DraftOp[] });
  pages[starter.key] = pageId;
}

/** The bytes of the file `outputId` once its job ran. */
async function fileOf(outputId: string): Promise<Uint8Array> {
  resetLoaderCaches();
  await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
  const done = await readOutput(ws.db, outputId);
  expect(done?.state, done?.error ?? '').toBe('done');
  const bytes = await objectStore()?.read({
    tenantId: ws.tenantId,
    fileId: done?.fileId as string,
  });
  return bytes as Uint8Array;
}

beforeAll(async () => {
  stubEnv();
  await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  resetJobs();
  registerServerJobs();
  ws = await printWorkspace();
  await grantFeatures(ws.tenantId, REPORT_FEATURES);
  app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
  const admin = await accessOf(ws, ws.members.admin.userId);
  deal = await admin.store.create(DEAL, {
    values: { [NAME]: DEAL_NAME, [STAGE]: 'lead', [AMOUNT]: { amount: 424242, currency: 'EUR' } },
  });
  for (const [starter, title] of STARTERS) await make(starter, title);
  const { rev, baseVersion } = await draftNow();
  await ask('builder.publish', { baseVersion, expectedRev: rev });
  resetLoaderCaches();
}, 240_000);

beforeEach(stubEnv);
afterEach(() => {
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await closeJobsHarness();
  resetJobs();
}, 60_000);

describe('what the starters make, published', () => {
  it('stands in the configuration: the templates of the type, the report in the menu', async () => {
    const { config } = await ask<{
      config: { pages: { id: string }[]; navigation: { pageId?: string }[] };
    }>('config.resolved');
    expect(config.pages.map((p) => p.id)).toEqual(expect.arrayContaining(Object.values(pages)));
    const linked = config.navigation.map((n) => n.pageId);
    expect(linked).toContain(pages.report);
    expect(linked).not.toContain(pages.print);
    const { templates } = await ask<{ templates: { pageId: string; title: string }[] }>(
      'print.templates',
      { typeId: DEAL },
    );
    expect(templates).toContainEqual({ pageId: pages.print, title: 'Deal (print)' });
  });

  it('print template: `print.render` makes a PDF with the first fields of the record', async () => {
    const { outputId } = await ask<{ outputId: string }>('print.render', {
      pageId: pages.print,
      recordId: deal.id,
    });
    const text = pdfText(Buffer.from(await fileOf(outputId)));
    expect(text).toContain(DEAL_NAME);
    expect(text).toContain('4,242.42');
  });

  it('e-mail template: `print.emailPreview` gives its subject and its line', async () => {
    const mail = await ask<{ subject: string; html: string; text: string }>('print.emailPreview', {
      pageId: pages.email,
      recordId: deal.id,
    });
    expect(mail.subject).toBe('Deal (e-mail)');
    const line = en.builder.starters.email.body;
    expect(mail.text).toContain(line);
    expect(mail.html).toContain(line);
  });

  it('report page: `reports.export` makes the PDF and the spreadsheet of the counted groups', async () => {
    // Every deal, whatever date the period goes by.
    const input = { pageId: pages.report, vars: { from: null, to: null } };
    const pdf = await ask<{ outputId: string }>('reports.export', { ...input, format: 'pdf' });
    const text = pdfText(Buffer.from(await fileOf(pdf.outputId)));
    expect(text).toContain('Stage Count');
    expect(text).toContain('Lead 1');
    const xlsx = await ask<{ outputId: string }>('reports.export', { ...input, format: 'xlsx' });
    const { sheets } = readXlsx(await fileOf(xlsx.outputId));
    const cells = sheets.flatMap((s) => [...s.rows.values()].flatMap((r) => [...r.values()]));
    expect(cells.map((c) => c.v)).toEqual(expect.arrayContaining(['Lead', '1']));
  });
});
