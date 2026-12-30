// TS9CS05d (design part 32, 2.14): only a report export asks `exportAccess` for stored totals. A
// server PDF and an e-mail count on the records, also for a tenant with `totals.rollups` and a live
// rollup that holds the very totals they print. A print template has no block that asks the store
// for `totals` (its totals block prints fields, here computed from the related deals, and formulas
// over them), so each store a document was built with is asked for those totals afterwards: with
// the option it would answer from the rollup, as the control does.
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { platformApi, type TenantDb, type TenantReadTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import type * as RecordsModule from '@erp/records';
import type { RecordRow, RecordStore, RecordStoreDeps } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildAll,
  definition,
  horizonPast,
  runPass,
  startRollup,
} from '../../../records/test/rollup/support.ts';
import { TOTALS_ROLLUPS_FEATURE } from '../../src/context.ts';
import { registerServerJobs } from '../../src/index.ts';
import { exportAccess } from '../../src/print/access.ts';
import { renderDocumentPdf, renderEmailTemplate } from '../../src/print/index.ts';
import { AMOUNT, COMPANY, DEAL, NAME, objectOf, STAGE } from '../procedures/support.ts';
import {
  accessOf,
  dealField,
  grantFeatures,
  type PrintWorkspace,
  pageWithRoot,
  printBlock,
  printWorkspace,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

/** Every record store made, in order. */
const made = vi.hoisted(() => ({ stores: [] as RecordStore[] }));

vi.mock('@erp/records', async (importOriginal) => {
  const real = await importOriginal<typeof RecordsModule>();
  return {
    ...real,
    createRecordStore: (deps: RecordStoreDeps): RecordStore => {
      const store = real.createRecordStore(deps);
      made.stores.push(store);
      return store;
    },
  };
});

const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
/** The company of a deal, indexed: a stored rollup needs that. */
const DEAL_COMPANY = newId();
const SHEET = newId();
const MAIL = newId();
/** Computed on the company from its deals. */
const DEALS = newId();
const WORTH = newId();

/** Two totals over the deals of the printed company. */
const figures = () =>
  printBlock('print.totals', {
    rows: [
      { label: { en: 'Deals' }, fieldId: DEALS },
      { label: { en: 'Worth' }, fieldId: WORTH, strong: true },
    ],
  });
const sheet = printBlock(
  'print.document',
  { typeId: COMPANY },
  { header: [], body: [figures()], footer: [] },
);
const mail = printBlock(
  'email.document',
  { typeId: COMPANY, subject: { en: 'Worth {= x_live_worth }' } },
  { body: [figures()] },
);
/** 1,200.25 and 34.50 of the printed company; the deal of the other one is in no figure. */
const WORTH_TEXT = '1,234.75';

let ws: PrintWorkspace;
let company: RecordRow;

/** The tenant's database, and the statements read through it. */
function watched(): { db: TenantDb; sent: string[] } {
  const sent: string[] = [];
  const db: TenantDb = {
    ...ws.db,
    tenantId: ws.db.tenantId,
    read: (fn) =>
      ws.db.read((tx) =>
        fn({
          ...tx,
          query: ((text: string, params?: unknown[]) => {
            sent.push(text);
            return tx.query(text, params);
          }) as TenantReadTx['query'],
        } as TenantReadTx),
      ),
  };
  return { db, sent };
}
const onStored = (sent: string[]) => sent.filter((text) => text.includes('tenant.totals_rollup'));

/** The totals of the template as one query, which the rollup of this file holds. */
const FITS = {
  typeId: DEAL,
  groupBy: { field: DEAL_COMPANY },
  measures: [{ fn: 'count' as const }, { fn: 'sum' as const, field: AMOUNT }],
};
/** The figures of the printed company in the answer of `store`, and the time of a stored one. */
async function fitting(store: RecordStore) {
  const { groups, computedAt } = await store.totals(FITS);
  return { values: groups.find((g) => g.key === company.id)?.values, computedAt };
}
const FIGURES = [2, [{ currency: 'EUR', amount: 123475 }]];
/** Every store made for the last document answers that query live. */
async function expectStoresLive(): Promise<void> {
  const stores = made.stores.splice(0);
  expect(stores.length).toBeGreaterThan(0);
  for (const store of stores) {
    expect(await fitting(store)).toEqual({ values: FIGURES, computedAt: undefined });
  }
}

beforeAll(async () => {
  const money = {
    type: 'money',
    computed: { formula: 'SUM(deal_by_x_live_company.amount)', stored: true },
  };
  const count = {
    type: 'number',
    computed: { formula: 'COUNT(deal_by_x_live_company)', stored: true },
  };
  const reference = { type: 'reference', targetTypeId: COMPANY, indexed: true };
  ws = await printWorkspace([
    dealField(DEAL_COMPANY, 'x_live_company', reference),
    dealField(DEALS, 'x_live_deals', count, COMPANY),
    dealField(WORTH, 'x_live_worth', money, COMPANY),
    pageWithRoot(SHEET, 'x_live_sheet', sheet, 'Company figures'),
    pageWithRoot(MAIL, 'x_live_mail', mail, 'Company mail'),
  ]);
  resetJobs();
  registerServerJobs();
  const { store, access } = await accessOf(ws, ws.members.admin.userId);
  company = await store.create(COMPANY, { values: { [COMPANY_NAME]: 'Printed' } });
  const other = await store.create(COMPANY, { values: { [COMPANY_NAME]: 'Other' } });
  for (const [of, amount] of [
    [company, 120025],
    [company, 3450],
    [other, 99900],
  ] as const) {
    await store.create(DEAL, {
      values: {
        [NAME]: 'Counted',
        [STAGE]: 'lead',
        [AMOUNT]: { amount, currency: 'EUR' },
        [DEAL_COMPANY]: of.id,
      },
    });
  }
  // The formula jobs store the company's figures.
  await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
  const deal = access.schema.types.find((t) => t.id === DEAL);
  if (!deal) throw new Error('no deals');
  const def = definition(deal, { dims: [DEAL_COMPANY], measures: [AMOUNT] });
  const id = await startRollup(ws.db, def);
  await buildAll(ws.db, id, deal);
  await horizonPast(ws.db);
  await runPass(ws.db, id, deal);
  await grantFeatures(ws.tenantId, [TOTALS_ROLLUPS_FEATURE]);
}, 180_000);

beforeEach(() => {
  made.stores = [];
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('APP_ENV', 'test');
  vi.stubEnv('FILES_S3_BUCKET', '');
  vi.stubEnv('FILES_DIR', mkdtempSync(join(tmpdir(), 'erp-live-objects-')));
  vi.stubEnv('FAKE_PDF_DIR', mkdtempSync(join(tmpdir(), 'erp-live-pdf-')));
  vi.stubEnv('PDF_RENDERER_URL', '');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await closeJobsHarness();
  resetJobs();
});

describe('a server PDF and an e-mail for a tenant with stored totals', () => {
  const input = () => ({
    tenantId: ws.tenantId,
    userId: ws.members.admin.userId,
    recordId: company.id,
  });

  it('print-stays-live: control: a store with the option answers those totals from the rollup', async () => {
    const { db, sent } = watched();
    const { userId } = input();
    const { access } = await accessOf(ws, userId);
    const features = (await platformApi().tenant_runtime(ws.tenantId))?.features;
    expect(features).toContain(TOTALS_ROLLUPS_FEATURE);
    const actor = { userId, staffId: null, requestId: `print-live-${newId()}` };
    const { store } = exportAccess(db, access, actor, { rollups: true });
    const stored = await fitting(store);
    expect(stored).toEqual({ values: FIGURES, computedAt: expect.any(String) });
    expect(onStored(sent).length).toBeGreaterThan(0);
  });

  it('print-stays-live: a server PDF with a totals block has the right figures and reads no stored total', async () => {
    const { db, sent } = watched();
    const { html } = await renderDocumentPdf(db, { ...input(), pageId: SHEET, lang: 'en' });
    expect(html).toContain(WORTH_TEXT);
    expect(html).toMatch(/Deals<\/[^>]+>\s*<[^>]+>2</);
    await expectStoresLive();
    expect(sent.length).toBeGreaterThan(0);
    expect(onStored(sent)).toEqual([]);
  });

  it('print-stays-live: an e-mail with a totals block and a total in its subject too', async () => {
    const { db, sent } = watched();
    const email = await renderEmailTemplate(db, { ...input(), pageId: MAIL, lang: 'en' });
    expect(email.subject).toContain(WORTH_TEXT);
    expect(email.html).toContain(WORTH_TEXT);
    await expectStoresLive();
    expect(sent.length).toBeGreaterThan(0);
    expect(onStored(sent)).toEqual([]);
  });

  it('print-stays-live: no caller of `exportAccess` but the report export gives it a fourth argument', () => {
    const src = join(import.meta.dirname, '../../src');
    const given: Record<string, number[]> = {};
    for (const file of readdirSync(src, { recursive: true, encoding: 'utf8' })) {
      if (!file.endsWith('.ts')) continue;
      const text = readFileSync(join(src, file), 'utf8');
      const counts = [...text.matchAll(/(?<!function )\bexportAccess\(/g)].map((m) =>
        argumentsAt(text, m.index + m[0].length),
      );
      if (counts.length > 0) given[relative(src, join(src, file))] = counts;
    }
    expect(given).toEqual({
      'print/email.ts': [3],
      'print/render.ts': [3],
      'procedures/print.ts': [3],
      'procedures/screens-shared.ts': [3],
      'reports/export.ts': [4, 4],
      'share/copy.ts': [3],
      'share/send.ts': [3],
    });
  });
});

/** How many arguments the call has whose first one starts at `from` of `text`. */
function argumentsAt(text: string, from: number): number {
  let depth = 0;
  let arg = '';
  let n = 0;
  for (const c of text.slice(from)) {
    if (depth === 0 && (c === ',' || c === ')')) {
      // A comma after the last argument starts none.
      if (arg.trim() !== '') n += 1;
      if (c === ')') return n;
      arg = '';
      continue;
    }
    if ('([{'.includes(c)) depth += 1;
    if (')]}'.includes(c)) depth -= 1;
    arg += c;
  }
  throw new Error('a call without an end');
}
