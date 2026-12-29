// The lines of a quote follow the quote (repair F3 of `autobuild/reviews/chain-f/F-files-scripts.md`).
// The CRM template lets a seller change only the quotes they own, and a quote's stored total is the
// sum of its lines. Before the repair the role `sales` could create a line on any quote, so a
// seller put a line of minus 999.00 on a colleague's quote and its total went from 1 000.00 to
// 1.00. Now a line may be created, changed, removed or moved only on a quote the person may update
// (`via: [{ field: quote, action: 'update' }]` in `templates/crm/objects/roles.json`), and the
// record store judges it, so every way in is closed: the member procedures, a CSV import in the
// request and in the job, a change of many rows by a CSV import in mode `upsert`, and the public
// API. Each case plants the fault as seller B against a quote of seller A and shows that the
// quote's total stays; the controls show that the owner, the administrator and B on B's own quote
// keep what they had. Reading is unchanged: every seller still reads every line.
import { resetLoaderCaches } from '@erp/config/server';
import { closeConnections, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../src/jobs/index.ts';
import { testApp } from '../src/testing.ts';
import { keyFor, v1 } from './api-keys/support.ts';
import { overrideFeatures } from './permissions/support.ts';
import {
  answer,
  COMPANY,
  crmWorkspace,
  type Member,
  objectOf,
  ROLE_IDS,
  type Workspace,
} from './procedures/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const QUOTE = objectOf('record_type', 'quote').id;
const LINE = objectOf('record_type', 'quote_line').id;
const F = {
  companyName: objectOf('field', 'name', COMPANY).id,
  company: objectOf('field', 'company', QUOTE).id,
  status: objectOf('field', 'status', QUOTE).id,
  total: objectOf('field', 'total', QUOTE).id,
  notes: objectOf('field', 'notes', QUOTE).id,
  quote: objectOf('field', 'quote', LINE).id,
  position: objectOf('field', 'position', LINE).id,
  product: objectOf('field', 'product', LINE).id,
  quantity: objectOf('field', 'quantity', LINE).id,
  unitPrice: objectOf('field', 'unit_price', LINE).id,
};
interface Row {
  id: string;
  version: number;
  ownerId?: string | null;
  values: Record<string, unknown>;
}
interface Report {
  rows: number;
  created: number;
  updated: number;
  failed: number;
  errors: { row: number; field: string | null; message: string }[];
}
interface Status extends Report {
  status: string;
}

const app = testApp({ roles: createRoleCache({ ttlMs: 0 }), usage: async () => {} });
let ws: Workspace;
/** Seller A owns the quote; seller B is the colleague; the administrator may change everything. */
let a: Member;
let b: Member;
let admin: Member;
let company: string;

const call = <T>(m: Member, procedure: string, input: unknown) =>
  answer<T>(app.as(m.session, ws.host).call(procedure, input));
const runJobs = () => runJobsUntilIdle({ tenantIds: [ws.tenantId] });
const eur = (amount: number) => ({ amount, currency: 'EUR' });

/** A quote of `owner` with one line of 1 000.00; answers the quote and the line. */
async function quoteOf(owner: Member, label: string): Promise<{ quote: Row; line: Row }> {
  const quote = await call<Row>(owner, 'records.create', {
    typeId: QUOTE,
    values: { [F.company]: company, [F.status]: 'draft', [F.notes]: label },
  });
  expect(quote.status, JSON.stringify(quote.data)).toBe(200);
  const line = await lineOn(owner, quote.data.id, `${label} first line`, 100000);
  expect(line.status, JSON.stringify(line.data)).toBe(200);
  return { quote: quote.data, line: line.data };
}
/** `by` creates a line of `price` (minor units) on the quote. */
const lineOn = (by: Member, quoteId: string, product: string, price: number) =>
  call<Row>(by, 'records.create', {
    typeId: LINE,
    values: {
      [F.quote]: quoteId,
      [F.position]: 9,
      [F.product]: product,
      [F.quantity]: 1,
      [F.unitPrice]: eur(price),
    },
  });
/** The quote's stored total once the jobs have run, read by the administrator. */
async function totalOf(quoteId: string): Promise<unknown> {
  await runJobs();
  const got = await call<Row>(admin, 'records.get', { typeId: QUOTE, id: quoteId });
  expect(got.status).toBe(200);
  return got.data.values[F.total];
}
/** The lines of the quote as the administrator reads them: product and owner, by product. */
async function linesOf(quoteId: string): Promise<[string, string | null | undefined][]> {
  const got = await call<{ rows: Row[] }>(admin, 'records.list', {
    typeId: LINE,
    filter: { v: 1, root: { op: 'eq', left: { field: F.quote }, right: { value: quoteId } } },
    limit: 100,
  });
  expect(got.status, JSON.stringify(got.data)).toBe(200);
  return got.data.rows
    .map((r): [string, string | null | undefined] => [String(r.values[F.product]), r.ownerId])
    .sort((x, y) => (x[0] < y[0] ? -1 : 1));
}
const lineNow = async (id: string): Promise<Row> =>
  (await call<Row>(admin, 'records.get', { typeId: LINE, id })).data;
/**
 * A line that seller B owns on a quote of seller A, as a tenant may hold one from before the
 * repair: B creates it on a quote of their own and the administrator moves it.
 */
async function plantedLine(quoteId: string, product: string): Promise<Row> {
  const own = await quoteOf(b, `${product} holder`);
  const made = await lineOn(b, own.quote.id, product, 5000);
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  const moved = await call<Row>(admin, 'records.update', {
    typeId: LINE,
    id: made.data.id,
    expectedVersion: made.data.version,
    values: { [F.quote]: quoteId },
  });
  expect(moved.status, JSON.stringify(moved.data)).toBe(200);
  expect(moved.data.ownerId).toBe(b.userId);
  return moved.data;
}
const lineCsv = (rows: [quoteId: string, product: string, price: string][]): string =>
  [
    'quote,position,product,quantity,unit_price,unit_price_currency',
    ...rows.map(([quoteId, product, price]) => `${quoteId},9,${product},1,${price},EUR`),
  ].join('\r\n');
const upsertCsv = (rows: [id: string, quoteId: string][]): string =>
  ['id,quote', ...rows.map(([id, quoteId]) => `${id},${quoteId}`)].join('\r\n');

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  ws = await crmWorkspace();
  await overrideFeatures(ws.tenantId, { 'records.csv': true, 'api.keys': true });
  await setUserRoles(
    ws.db,
    { userId: null, staffId: null, requestId: 'test.quote-lines' },
    ws.mover.userId,
    [ROLE_IDS.sales],
  );
  resetLoaderCaches();
  a = ws.members.sales;
  b = ws.mover;
  admin = ws.members.admin;
  const made = await call<Row>(a, 'records.create', {
    typeId: COMPANY,
    values: { [F.companyName]: 'Quote lines Ltd' },
  });
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  company = made.data.id;
}, 180_000);

afterAll(async () => {
  await closeJobsHarness();
  if (ws) {
    await withConn('dispatch', 'tenant', async (c) => {
      await c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]);
      await c.query('delete from jobs.due where tenant_id = $1::uuid', [ws.tenantId]);
    });
  }
  resetJobs();
}, 30_000);

describe('a seller and the lines of a colleague’s quote', () => {
  it('reads them as before, and may not change the quote', async () => {
    const { quote, line } = await quoteOf(a, 'Read');
    const got = await call<Row>(b, 'records.get', { typeId: LINE, id: line.id });
    expect(got.status).toBe(200);
    expect(got.data.values[F.product]).toBe('Read first line');
    const listed = await call<{ rows: Row[] }>(b, 'records.list', {
      typeId: LINE,
      filter: { v: 1, root: { op: 'eq', left: { field: F.quote }, right: { value: quote.id } } },
      limit: 10,
    });
    expect(listed.data.rows.map((r) => r.id)).toEqual([line.id]);
    const changed = await call<Row>(b, 'records.update', {
      typeId: QUOTE,
      id: quote.id,
      expectedVersion: quote.version,
      values: { [F.notes]: 'changed by B' },
    });
    expect(changed.status).toBe(403);
  }, 120_000);

  it('creates no line on it; the owner, the administrator and B on B’s own quote do', async () => {
    const { quote } = await quoteOf(a, 'Create');
    expect(await totalOf(quote.id)).toEqual(eur(100000));
    // The fault: a line of minus 999.00 on a colleague's quote.
    const planted = await lineOn(b, quote.id, 'B line', -99900);
    expect(planted.status, JSON.stringify(planted.data)).toBe(403);
    expect(await totalOf(quote.id)).toEqual(eur(100000));
    expect(await linesOf(quote.id)).toEqual([['Create first line', a.userId]]);
    // The controls.
    expect((await lineOn(a, quote.id, 'A second line', 2500)).status).toBe(200);
    expect((await lineOn(admin, quote.id, 'Admin line', 100)).status).toBe(200);
    expect(await totalOf(quote.id)).toEqual(eur(102600));
    const own = await quoteOf(b, 'B own');
    expect((await lineOn(b, own.quote.id, 'B second line', 300)).status).toBe(200);
    expect(await totalOf(own.quote.id)).toEqual(eur(100300));
  }, 120_000);

  it('changes and removes no line there, also one they own', async () => {
    const { quote, line } = await quoteOf(a, 'Change');
    const theirs = await plantedLine(quote.id, 'Planted');
    expect(await totalOf(quote.id)).toEqual(eur(105000));
    // A's line: refused before the repair too (not the owner).
    const onA = await call<Row>(b, 'records.update', {
      typeId: LINE,
      id: line.id,
      expectedVersion: line.version,
      values: { [F.quantity]: 5 },
    });
    expect(onA.status).toBe(403);
    // B's own line on A's quote: the fault.
    const onOwn = await call<Row>(b, 'records.update', {
      typeId: LINE,
      id: theirs.id,
      expectedVersion: theirs.version,
      values: { [F.unitPrice]: eur(-100000) },
    });
    expect(onOwn.status, JSON.stringify(onOwn.data)).toBe(403);
    const removed = await call<unknown>(b, 'records.remove', {
      typeId: LINE,
      id: theirs.id,
      expectedVersion: theirs.version,
    });
    expect(removed.status, JSON.stringify(removed.data)).toBe(403);
    expect(await totalOf(quote.id)).toEqual(eur(105000));
    expect((await lineNow(theirs.id)).version).toBe(theirs.version);
    // The controls: the owner of the quote changes and removes their own line.
    const mine = await call<Row>(a, 'records.update', {
      typeId: LINE,
      id: line.id,
      expectedVersion: line.version,
      values: { [F.quantity]: 2 },
    });
    expect(mine.status, JSON.stringify(mine.data)).toBe(200);
    expect(await totalOf(quote.id)).toEqual(eur(205000));
    const gone = await call<unknown>(a, 'records.remove', {
      typeId: LINE,
      id: line.id,
      expectedVersion: mine.data.version,
    });
    expect(gone.status, JSON.stringify(gone.data)).toBe(200);
    expect(await totalOf(quote.id)).toEqual(eur(5000));
  }, 120_000);

  it('moves no line onto it and none away from it', async () => {
    const { quote } = await quoteOf(a, 'Move');
    const own = await quoteOf(b, 'Move own');
    const mine = await lineOn(b, own.quote.id, 'B moving line', -99900);
    expect(mine.status).toBe(200);
    // Onto the colleague's quote: the new row is on a quote B may not update.
    const onto = await call<Row>(b, 'records.update', {
      typeId: LINE,
      id: mine.data.id,
      expectedVersion: mine.data.version,
      values: { [F.quote]: quote.id },
    });
    expect(onto.status, JSON.stringify(onto.data)).toBe(403);
    expect((await lineNow(mine.data.id)).values[F.quote]).toBe(own.quote.id);
    expect(await totalOf(quote.id)).toEqual(eur(100000));
    // Away from it: the stored row is on a quote B may not update.
    const theirs = await plantedLine(quote.id, 'Planted to move');
    expect(await totalOf(quote.id)).toEqual(eur(105000));
    const away = await call<Row>(b, 'records.update', {
      typeId: LINE,
      id: theirs.id,
      expectedVersion: theirs.version,
      values: { [F.quote]: own.quote.id },
    });
    expect(away.status, JSON.stringify(away.data)).toBe(403);
    expect((await lineNow(theirs.id)).values[F.quote]).toBe(quote.id);
    expect(await totalOf(quote.id)).toEqual(eur(105000));
    // The control: B moves a line between two quotes of their own.
    const second = await quoteOf(b, 'Move own 2');
    const between = await call<Row>(b, 'records.update', {
      typeId: LINE,
      id: mine.data.id,
      expectedVersion: mine.data.version,
      values: { [F.quote]: second.quote.id },
    });
    expect(between.status, JSON.stringify(between.data)).toBe(200);
  }, 120_000);

  it('imports no line onto it, in the request and in the job', async () => {
    const { quote } = await quoteOf(a, 'Import');
    const own = await quoteOf(b, 'Import own');
    const csv = lineCsv([
      [quote.id, 'Imported onto A', '-99900'],
      [own.quote.id, 'Imported onto B', '300'],
    ]);
    const inline = await call<Report>(b, 'records.importCsv', {
      typeId: LINE,
      mode: 'create',
      dryRun: false,
      csv,
    });
    expect(inline.status, JSON.stringify(inline.data)).toBe(200);
    expect(inline.data.errors).toEqual([{ row: 2, field: null, message: 'forbidden' }]);
    expect(inline.data).toMatchObject({ rows: 2, created: 1, failed: 1 });
    const started = await call<{ importId: string }>(b, 'records.importStart', {
      typeId: LINE,
      mode: 'create',
      csv,
    });
    expect(started.status, JSON.stringify(started.data)).toBe(200);
    await runJobs();
    const status = await call<Status>(b, 'records.importStatus', {
      importId: started.data.importId,
    });
    expect(status.data).toMatchObject({ status: 'done', rows: 2, created: 1, failed: 1 });
    expect(status.data.errors).toEqual([{ row: 2, field: null, message: 'forbidden' }]);
    expect(await totalOf(quote.id)).toEqual(eur(100000));
    expect(await linesOf(quote.id)).toEqual([['Import first line', a.userId]]);
    expect(await totalOf(own.quote.id)).toEqual(eur(100600));
  }, 180_000);

  it('changes many lines at once only where it may: the import in mode upsert', async () => {
    const { quote } = await quoteOf(a, 'Bulk');
    const own = await quoteOf(b, 'Bulk own');
    const second = await quoteOf(b, 'Bulk own 2');
    const lines: Row[] = [];
    for (const n of [1, 2, 3]) {
      const made = await lineOn(b, own.quote.id, `Bulk line ${n}`, -30000);
      expect(made.status).toBe(200);
      lines.push(made.data);
    }
    const [first, middle, last] = lines as [Row, Row, Row];
    // Two of the three rows move a line onto the colleague's quote, one onto B's other quote.
    const csv = upsertCsv([
      [first.id, quote.id],
      [middle.id, second.quote.id],
      [last.id, quote.id],
    ]);
    const inline = await call<Report>(b, 'records.importCsv', {
      typeId: LINE,
      mode: 'upsert',
      dryRun: false,
      csv,
    });
    expect(inline.status, JSON.stringify(inline.data)).toBe(200);
    expect(inline.data).toMatchObject({ rows: 3, updated: 1, failed: 2 });
    expect(inline.data.errors).toEqual([
      { row: 2, field: null, message: 'forbidden' },
      { row: 4, field: null, message: 'forbidden' },
    ]);
    // The same through the job, moving the middle line back and the others onto A's quote again.
    const started = await call<{ importId: string }>(b, 'records.importStart', {
      typeId: LINE,
      mode: 'upsert',
      csv: upsertCsv([
        [first.id, quote.id],
        [middle.id, own.quote.id],
        [last.id, quote.id],
      ]),
    });
    expect(started.status, JSON.stringify(started.data)).toBe(200);
    await runJobs();
    const status = await call<Status>(b, 'records.importStatus', {
      importId: started.data.importId,
    });
    expect(status.data).toMatchObject({ status: 'done', rows: 3, updated: 1, failed: 2 });
    expect(await totalOf(quote.id)).toEqual(eur(100000));
    expect(await linesOf(quote.id)).toEqual([['Bulk first line', a.userId]]);
    for (const line of lines) expect((await lineNow(line.id)).values[F.quote]).toBe(own.quote.id);
  }, 180_000);

  it('the public API: a key of the role sales writes no line, a key of the administrator does', async () => {
    const { quote, line } = await quoteOf(a, 'API');
    const values = {
      [F.quote]: quote.id,
      [F.position]: 9,
      [F.product]: 'Key line',
      [F.quantity]: 1,
      [F.unitPrice]: eur(-99900),
    };
    // A key is nobody: no quote is its own, so it may update none and gets no line onto one.
    const sales = (await keyFor(ws, ROLE_IDS.sales, { createdBy: b.userId })).key;
    const refused = await v1(app, ws.host, sales, 'records/create', { typeId: LINE, values });
    expect(refused.status, JSON.stringify(refused.body)).toBe(403);
    const change = await v1(app, ws.host, sales, 'records/update', {
      typeId: LINE,
      id: line.id,
      expectedVersion: line.version,
      values: { [F.quantity]: 7 },
    });
    expect(change.status, JSON.stringify(change.body)).toBe(403);
    // It still reads the lines.
    const read = await v1(app, ws.host, sales, 'records/get', { typeId: LINE, id: line.id });
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    expect(await totalOf(quote.id)).toEqual(eur(100000));
    // The control: the administrator's key.
    const key = (await keyFor(ws, ROLE_IDS.admin)).key;
    const made = await v1(app, ws.host, key, 'records/create', {
      typeId: LINE,
      values: { ...values, [F.unitPrice]: eur(100) },
    });
    expect(made.status, JSON.stringify(made.body)).toBe(200);
    expect(await totalOf(quote.id)).toEqual(eur(100100));
  }, 120_000);
});
