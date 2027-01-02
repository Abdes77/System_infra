// The way from a file to the report (TIMPSS10b; docs/design/part-40-core.md sections 5 and 9;
// autobuild/SPEC.md Q40.143, KIMP7, KIMP17): workbook, proposal, preview, confirmation, load and report
// of a salesperson, only through the API and the real jobs; the model alone is a stand-in. What the
// answers say is held against the records, links and imports in the database. Undo is
// `load-undo-path.test.ts`. Each test goes on where the one before ended.
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { NoiseKind } from '../../src/intake/store.ts';
import { COMPANY, objectOf } from '../procedures/support.ts';
import {
  chooseBehindTheRun,
  decisionsOf,
  type Noise,
  OLD_SYSTEM,
  openWay,
  PEOPLE_LATER,
  type Preview,
  SCORE_DEFAULT,
  type StoredRecord,
  type Way,
} from './path-support.ts';
import { call, okOf, refusalOf, sql } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
let way: Way;
let projectId: string;
let preview: Preview;
/** The records as the first load left them. */
let first: Record<string, StoredRecord>;

beforeAll(async () => {
  way = await openWay();
}, 120_000);
afterAll(async () => {
  await way?.close();
  await closeConnections();
  vi.resetModules();
}, 30_000);

// ---------- what is read ----------

/** An ordinary save by the person: a company of this name; the write as `noise` names it. */
async function saveByHand(name: string): Promise<string> {
  const values = { [objectOf('field', 'name', COMPANY).id]: name };
  const saved = okOf(await call(way.ws, way.me, 'records.create', { typeId: COMPANY, values }));
  return `${saved.id} 1`;
}
/** What came since `before`. */
async function noiseSince(before: Noise): Promise<Noise> {
  const now = await way.noise();
  const rest = (of: keyof Noise) => {
    const left = [...now[of]];
    for (const one of before[of]) left.splice(left.indexOf(one), 1);
    return left;
  };
  return { runs: rest('runs'), deliveries: rest('deliveries'), received: rest('received') };
}
/** One run and one delivery, and one call at the receiver, for each of these writes. */
const oneEach = (writes: string[]): Noise => {
  const all = [...writes].sort();
  const received = all.map((write) => write.split(' ')[0] as string).sort();
  return { runs: all, deliveries: all, received };
};
const withoutIds = (records: Record<string, StoredRecord>) =>
  Object.fromEntries(
    Object.entries(records).map(([label, { type, version, values }]) => [
      label,
      { type, version, ...values },
    ]),
  );
/** For each row the project knows (`<table> <key>`) the label of its record. */
async function linksOf(records: Record<string, StoredRecord>): Promise<Record<string, string>> {
  const rows = await sql<{ of: string; id: string }>(
    way.ws,
    `select source_object || ' ' || source_key as of, record_id::text as id
       from tenant.intake_links where tenant_id = $1::uuid and project_id = $2::uuid`,
    [projectId],
  );
  const labels = new Map(Object.entries(records).map(([label, { id }]) => [id, label]));
  return Object.fromEntries(rows.map(({ of, id }) => [of, labels.get(id) ?? `gone ${id}`]));
}
/** The rows a load handed over, as `<table> <mode of the import> <state>`, and how often each. */
async function handedBy(runId: string): Promise<Record<string, number>> {
  const rows = await sql<{ what: string; n: number }>(
    way.ws,
    `select w.source_object || ' ' || i.mode || ' ' || w.state as what, count(*)::int as n
       from tenant.intake_writes w
       join tenant.imports i on i.tenant_id = w.tenant_id and i.id = w.import_id
      where w.tenant_id = $1::uuid and w.run_id = $2::uuid group by 1`,
    [runId],
  );
  return Object.fromEntries(rows.map(({ what, n }) => [what, n]));
}
/** How often the history of the records holds each command id of a load. */
const writtenTimes = async (runId: string): Promise<number[]> =>
  (
    await sql<{ n: number }>(
      way.ws,
      `select (select count(*)::int from tenant.record_versions v
                where v.tenant_id = w.tenant_id and v.command_id = w.command_id) as n
         from tenant.intake_writes w where w.tenant_id = $1::uuid and w.run_id = $2::uuid`,
      [runId],
    )
  ).map(({ n }) => n);
const noticesOf = (runId: string) =>
  sql(
    way.ws,
    `select kind, user_id::text as person from tenant.notifications
      where tenant_id = $1::uuid and subject->>'runId' = $2`,
    [runId],
  );
const NO_HOME = {
  ...{ objects: [], options: [] },
  columns: [{ object: 'Companies', column: 'Legacy code', filled: 2, reason: 'not_in_plan' }],
};
/** The counts of a table of a preview or a report; what is not given is 0 or empty. */
const table = (given: object) => ({
  ...{ create: 0, update: 0, unchanged: 0, skip: 0, created: 0, updated: 0, skipped: 0 },
  ...{ reasons: {}, issues: {}, identicalRows: 0 },
  ...given,
});
const total = (currency: string, source: number, written: number | null) => ({
  ...{ object: 'Deals', fieldKey: 'amount', currency },
  ...{ source, written },
});

// ---------- the way ----------

describe('from a workbook to the report', () => {
  let before: Awaited<ReturnType<Way['fingerprint']>>;

  it('comes from the file to a finished preview with at most three decisions', async () => {
    await saveByHand('There before');
    await way.jobs();
    before = await way.fingerprint();
    projectId = await way.newProject('Old system');
    await way.toStaged(projectId, 'old system.xlsx', OLD_SYSTEM);
    await way.toPlan(projectId);
    preview = await way.toPreview(projectId);

    // KIMP7; what counts as a decision is said at `decisionsOf`: the file, the help of the model and
    // the one correction of the plan. The other calls are starts and carry no choice.
    const decisions = decisionsOf(way.made);
    expect(decisions).toEqual(['files.start', 'plan.propose', 'plan.save']);
    expect(decisions.length).toBeLessThanOrEqual(3);
    expect(way.made.map(({ path }) => path)).toEqual([
      ...['files.start', 'files.complete', 'collect.start', 'plan.propose', 'plan.propose'],
      ...['plan.save', 'preview.start'],
    ]);

    expect(preview.counts.objects).toEqual({
      Companies: table({ rows: 3, create: 2, skip: 1, reasons: { required: 1 }, clears: {} }),
      People: table({
        ...{ rows: 5, create: 4, skip: 1, reasons: { required: 1 }, clears: {} },
        issues: { invalid_email: 1, reference_not_found: 1 },
      }),
      Deals: table({
        ...{ rows: 4, create: 3, skip: 1, reasons: { required: 1 }, clears: {} },
        issues: { reference_not_imported: 1 },
      }),
    });
    // The source as it is, with the deal that is left out.
    expect(preview.totals).toEqual([total('EUR', 22_75, null), total('SEK', 1510_50, null)]);
    // The person took `Legacy code` out of the plan: it is named, and not asked about again.
    expect(preview.noHome).toEqual(NO_HOME);
    expect([preview.unusedColumns, preview.unusedTables]).toEqual([[], []]);
    expect(preview.needs).toEqual({ types: 0, fields: 0, options: 0 });
    expect(await way.fingerprint(), 'a preview writes no record').toEqual(before);
  }, 60_000);

  it('writes exactly the rows it showed, once, and the report says so', async () => {
    const noise = await way.noise();
    const runId = await way.startLoad(projectId, preview);
    const byHand = await saveByHand('Saved beside');
    await way.jobs();
    first = await way.records();
    expect(withoutIds(first)).toEqual({
      'There before': { type: 'company', version: 1, name: 'There before' },
      'Saved beside': { type: 'company', version: 1, name: 'Saved beside' },
      Acme: {
        ...{ type: 'company', version: 1, name: 'Acme', website: 'https://acme.example' },
        ...{ phone: '+468123456', email: 'info@acme.example' },
      },
      Bolt: { type: 'company', version: 1, name: 'Bolt', website: 'https://bolt.example' },
      'Ada Ek': {
        ...{ type: 'contact', version: 1, first_name: 'Ada', last_name: 'Ek' },
        ...{ email: 'ada@example.com', job_title: 'Buyer', company: 'Acme', x_score: 40 },
      },
      'Bo Lund': {
        ...{ type: 'contact', version: 1, first_name: 'Bo', last_name: 'Lund' },
        ...{ email: 'bo@example.com', job_title: 'Seller', company: 'Bolt' },
        x_score: SCORE_DEFAULT,
      },
      'Di Holm': {
        ...{ type: 'contact', version: 1, first_name: 'Di', last_name: 'Holm' },
        ...{ email: 'di@example.com', x_score: 5 },
      },
      'Ed Berg': {
        ...{ type: 'contact', version: 1, first_name: 'Ed', last_name: 'Berg' },
        ...{ company: 'Bolt', x_score: SCORE_DEFAULT },
      },
      Roof: {
        ...{ type: 'deal', version: 1, name: 'Roof', company: 'Acme', contact: 'Ada Ek' },
        ...{ stage: 'lead', amount: { amount: 1500_50, currency: 'SEK' } },
      },
      Wall: {
        ...{ type: 'deal', version: 1, name: 'Wall', company: 'Bolt', contact: 'Bo Lund' },
        ...{ stage: 'won', amount: { amount: 2_75, currency: 'EUR' } },
      },
      Gate: {
        ...{ type: 'deal', version: 1, name: 'Gate', company: 'Bolt' },
        ...{ stage: 'lead', amount: { amount: 10_00, currency: 'SEK' } },
      },
    });
    const after = await way.fingerprint();
    expect(after.records, 'what was there before').toMatchObject(before.records);
    expect(Object.keys(after.records)).toHaveLength(Object.keys(before.records).length + 10);
    expect(await linksOf(first)).toEqual({
      ...{ 'Companies i:1': 'Acme', 'Companies i:2': 'Bolt' },
      ...{ 'People i:1': 'Ada Ek', 'People i:2': 'Bo Lund' },
      ...{ 'People i:4': 'Di Holm', 'People i:5': 'Ed Berg' },
      ...{ 'Deals i:1': 'Roof', 'Deals i:2': 'Wall', 'Deals i:3': 'Gate' },
    });
    expect(await handedBy(runId)).toEqual({
      ...{ 'Companies create written': 2, 'People create written': 4, 'Deals create written': 3 },
    });
    expect(await writtenTimes(runId)).toEqual(Array.from({ length: 9 }, () => 1));

    const report = await way.ok('report.get', { projectId, runId });
    expect(report).toMatchObject({ kind: 'load', state: 'done', errorCode: null });
    expect([report.done, report.total]).toEqual([9, 9]);
    expect(report.counts).toEqual({
      objects: {
        Companies: table({
          ...{ rows: 3, create: 2, skip: 1, created: 2, skipped: 1 },
          reasons: { required: 1 },
        }),
        People: table({
          ...{ rows: 5, create: 4, skip: 1, created: 4, skipped: 1, reasons: { required: 1 } },
          issues: { invalid_email: 1, reference_not_found: 1 },
        }),
        Deals: table({
          ...{ rows: 4, create: 3, skip: 1, created: 3, skipped: 1, reasons: { required: 1 } },
          issues: { reference_not_imported: 1 },
        }),
      },
      totals: [total('EUR', 22_75, 2_75), total('SEK', 1510_50, 1510_50)],
      noHome: NO_HOME,
    });
    const files: string[] = [];
    for (let cursor: string | undefined, isEnd = false; !isEnd; ) {
      const page = await way.ok('report.skipped', { projectId, runId, ...(cursor && { cursor }) });
      files.push(page.csv);
      cursor = page.nextCursor ?? undefined;
      isEnd = cursor === undefined;
    }
    expect(files).toEqual([
      'Id,Name,Website,Phone,Email,Legacy code,erp_import_problem\r\n' +
        '3,,https://noname.example,,,L-3,required\r\n',
      'Id,First name,Last name,Email,Company,Score,Does,erp_import_problem\r\n' +
        '3,Cy,,cy@example.com,Acme,,Boss,required\r\n',
      'Id,Name,Company,Contact,Stage,Amount,Currency,erp_import_problem\r\n' +
        '4,Yard,Acme,4,,20.00,EUR,required\r\n',
    ]);

    // KIMP17: nothing of the import, both for the one ordinary save beside it.
    expect(await noiseSince(noise)).toEqual(oneEach([byHand]));
    const person = way.ws.members.sales.userId;
    expect(await noticesOf(runId)).toEqual([{ kind: 'intake.finished', person }]);
  }, 60_000);
});

describe('a second, smaller load of a project that wants to be heard', () => {
  /** What the project may set off, as it stands there now. */
  const chosen = async () => (await way.ok('projects.get', { projectId })).options.setsOff;

  it('writes new and changed rows of one table, and sets off one of each a record', async () => {
    const setsOff: NoiseKind[] = ['workflows', 'webhooks'];
    await way.ok('projects.update', { projectId, options: { setsOff } });
    await way.toStaged(projectId, 'people later.xlsx', PEOPLE_LATER);
    const later = await way.toPreview(projectId);
    expect(later.counts.objects).toEqual({
      Companies: table({ rows: 3, unchanged: 2, skip: 1, reasons: { required: 1 }, clears: {} }),
      People: table({
        // The empty score of Bo means what it says: his link knows what was written.
        ...{ rows: 6, create: 2, update: 1, unchanged: 3, clears: { x_score: 1 } },
        issues: { invalid_email: 1, reference_not_found: 1 },
      }),
      // Deal 3 finds its contact now.
      Deals: table({
        ...{ rows: 4, update: 1, unchanged: 2, skip: 1, reasons: { required: 1 }, clears: {} },
      }),
    });

    const noise = await way.noise();
    const runId = await way.startLoad(projectId, later);
    // Taken back after the start. The API refuses that while the load runs, so it is done behind it.
    const back = await way.as('projects.update', { projectId, options: { setsOff: [] } });
    expect(refusalOf(back)).toBe('CONFLICT run_active');
    await chooseBehindTheRun(way.ws, projectId, []);
    await way.jobs();
    expect(await chosen(), 'the run keeps its own copy').toEqual([]);

    const now = await way.records();
    const { x_score: _, ...bo } = withoutIds(first)['Bo Lund'] as Record<string, unknown>;
    expect(withoutIds(now)).toEqual({
      ...withoutIds(first),
      'Bo Lund': { ...bo, version: 2, job_title: 'Manager' },
      'Cy Dahl': {
        ...{ type: 'contact', version: 1, first_name: 'Cy', last_name: 'Dahl' },
        ...{ email: 'cy@example.com', job_title: 'Boss', company: 'Acme' },
        x_score: SCORE_DEFAULT,
      },
      'Fia Gren': {
        ...{ type: 'contact', version: 1, first_name: 'Fia', last_name: 'Gren' },
        ...{ email: 'fia@example.com', company: 'Acme', x_score: 7 },
      },
      Gate: { ...withoutIds(first).Gate, version: 2, contact: 'Cy Dahl' },
    });
    for (const label of ['Bo Lund', 'Gate']) expect(now[label]?.id).toBe(first[label]?.id);

    // Both modes, each import with one of them.
    expect(await handedBy(runId)).toEqual({
      ...{ 'People create written': 2, 'People upsert written': 1, 'Deals upsert written': 1 },
    });
    expect(await writtenTimes(runId)).toEqual([1, 1, 1, 1]);
    const report = await way.ok('report.get', { projectId, runId });
    expect(report).toMatchObject({ state: 'done', errorCode: null });
    expect(report.counts.objects).toMatchObject({
      Companies: { created: 0, updated: 0, unchanged: 2, skipped: 1 },
      People: { created: 2, updated: 1, unchanged: 3, skipped: 0 },
      Deals: { created: 0, updated: 1, unchanged: 2, skipped: 1 },
    });
    expect(report.counts.totals).toEqual([total('EUR', 22_75, 0), total('SEK', 1510_50, 10_00)]);

    const writes = ['Bo Lund', 'Cy Dahl', 'Fia Gren', 'Gate'].map(
      (label) => `${now[label]?.id} ${now[label]?.version}`,
    );
    expect(await noiseSince(noise)).toEqual(oneEach(writes));
  }, 60_000);
});
