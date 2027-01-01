// KIMP4, exactly once (TIMPSS10; autobuild/SPEC.md, "KPIs of this track"; docs/design/part-40-core.md
// section 9): a load of 5,000 rows, new ones, updates and a second pass, is stopped 100 times and
// ends as one that nobody stopped. A slow test: collected only with `ERP_SLOW_TESTS=1`
// (vitest.config.ts).
//
//   ERP_SLOW_TESTS=1 pnpm test packages/server/test/intake/load-once.slow.test.ts [-t 'nobody|seed 1']
//
// One seed goes with 'nobody', the load without a stop held against the source: a seed alone is compared
// with that load only, so it does not see what goes wrong in both.
//
// A stop is an error thrown at a commit, as a process that dies there: before the transaction begins,
// inside it when everything is written (it is rolled back), or right after it landed. The job is then
// taken up again by the real queue. The seed chooses 100 commits among all of the load: those of
// T06C's job that write a row, for a new row and for an update, those that begin, move and end an
// import, and the load's own (settled, handed over, ended).
//
// Every load has a workspace of its own, so a record without a link, or one too many, is found
// wherever it came from. Ids differ between two workspaces: everything is compared by the place a row
// has in the source.
import type { ConfigDoc } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import {
  AUDIT_LOG_SOURCE,
  type Change,
  getTenantDb,
  registerPreCommitCheck,
  type TenantDb,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, grantTenantFeature } from '@erp/db/testing';
import type { IntakePlan, PlanField, Transform } from '@erp/intake';
import { closeJobsHarness, type RanJob, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { recordTables } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { accessFor } from '../../src/context.ts';
import { registerServerJobs } from '../../src/index.ts';
import { startLoad } from '../../src/intake/load-start.ts';
import { PREVIEW_JOB, type RunCounts } from '../../src/intake/store.ts';
import { unusedOf } from '../../src/intake/unused.ts';
import { registerIntakeLoadJob } from '../../src/jobs/intake-load.ts';
import { runIntakePreview } from '../../src/jobs/intake-preview.ts';
import { registerRecordsImportJob } from '../../src/jobs/records-import.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { seedTenant } from '../../src/testing.ts';
import { contextOf } from '../files/jobs-support.ts';
import { addRun, sql } from './support.ts';

/** The seeds to run: one of your own with `KIMP4_SEED=<n>`. */
const SEEDS = process.env.KIMP4_SEED ? [Number(process.env.KIMP4_SEED)] : [1, 2, 3];
/** The stops of a load at each kind of commit, 100 together. */
const STOPS = { create: 35, update: 30, import: 22, load: 13 };
const STOPS_IN_ALL = Object.values(STOPS).reduce((a, b) => a + b, 0);
/** The rows of each table: 5,000 to write, every third of them there already. */
const ROWS = { firms: 1_200, people: 2_300, deals: 1_500 };
const isOld = (n: number): boolean => n % 3 === 0;
/** The firm above a firm, written in the second pass; one of four has none. */
const parentOf = (n: number): number | null =>
  n % 4 === 0 ? null : ((n * 7 + 3) % ROWS.firms) + 1;
/** Rows of one slice of T06C's job: a batch of 1,000 has nine commits of progress in between. */
const IMPORT_SLICE = 100;

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

// ---------- the stops ----------

type Kind = keyof typeof STOPS;
type How = 'before' | 'inside' | 'after';
const watched = vi.hoisted(() => ({
  isOn: false,
  /** The commits tried since `watch`, by kind. */
  tried: {} as Record<string, number>,
  /** The stops still to come, by kind, in the order of `at`. */
  due: {} as Record<string, { at: number; how: string }[]>,
  /** The stops made: at which action, and how. */
  made: [] as { action: string; how: string }[],
  /** The stops the job at work has had. */
  ofJob: 0,
  /** Set while a transaction runs that is to be rolled back. */
  isDoomed: false,
}));
const STOPPED = 'stopped by the test';
/**
 * The queue gives a job five runs, and a load whose fifth fails has ended (`internal`): that is no stop
 * any more. A stop that would be the fifth of a job waits for a commit of the jobs after it.
 */
const STOPS_OF_A_JOB = 4;
/** The commits a run of a job ends with. */
const LAST_OF_A_RUN = [
  'records.import.progress',
  'records.import.done',
  'intake.run.batch',
  'intake.run.end',
];
const kindOf = (action: string): Kind => {
  if (action === 'record.create') return 'create';
  if (action === 'record.update') return 'update';
  return action.startsWith('records.import.') ? 'import' : 'load';
};
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    commitChange: async <T>(db: TenantDb, change: Change<T>): Promise<T> => {
      if (!watched.isOn) return real.commitChange(db, change);
      const { action } = change;
      const kind = kindOf(action);
      watched.tried[kind] = (watched.tried[kind] ?? 0) + 1;
      const next = watched.due[kind]?.[0];
      const isDue = next !== undefined && next.at <= (watched.tried[kind] ?? 0);
      if (isDue) watched.due[kind]?.shift();
      const isTooMuch = watched.ofJob >= STOPS_OF_A_JOB;
      if (isDue && isTooMuch) watched.due.load?.unshift({ ...next, at: 0 });
      if (!isDue || isTooMuch) {
        const result = await real.commitChange(db, change);
        if (LAST_OF_A_RUN.includes(action)) watched.ofJob = 0;
        return result;
      }
      watched.ofJob += 1;
      watched.made.push({ action, how: next.how });
      if (next.how === 'before') throw new Error(STOPPED);
      watched.isDoomed = next.how === 'inside';
      try {
        await real.commitChange(db, change);
      } finally {
        watched.isDoomed = false;
      }
      throw new Error(STOPPED);
    },
  };
});

/** Numbers from 0 to 1, the same ones every time (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}
/** Counts the commits from here on; with a seed it stops at 100 of the `among` there are. */
function watch(seed?: number, among: Readonly<Record<string, number>> = {}): void {
  const random = seeded(seed ?? 0);
  const due = (kind: Kind) => {
    const chosen = new Set<number>();
    const n = among[kind] ?? 0;
    if (n < STOPS[kind]) throw new Error(`${n} commits of the kind ${kind}, too few`);
    while (chosen.size < STOPS[kind]) chosen.add(1 + Math.floor(random() * n));
    const how = (): How =>
      (['before', 'inside', 'after'] as const)[Math.floor(random() * 3)] ?? 'after';
    return [...chosen].sort((a, b) => a - b).map((at) => ({ at, how: how() }));
  };
  Object.assign(watched, {
    ...{ isOn: true, made: [], ofJob: 0, isDoomed: false },
    tried: {},
    due:
      seed === undefined
        ? {}
        : Object.fromEntries((Object.keys(STOPS) as Kind[]).map((kind) => [kind, due(kind)])),
  });
}

// ---------- a workspace ----------

const [FIRM, PERSON, DEAL] = [newId(), newId(), newId()];
const FIELDS: Record<string, Record<string, object>> = {
  [FIRM]: {
    x_name: { type: 'text' },
    x_code: { type: 'text', unique: true },
    x_parent: { type: 'reference', targetTypeId: FIRM },
  },
  [PERSON]: {
    x_name: { type: 'text' },
    x_level: { type: 'number', defaultValue: { formula: '7' } },
    x_firm: { type: 'reference', targetTypeId: FIRM },
  },
  [DEAL]: {
    x_name: { type: 'text' },
    x_value: { type: 'money' },
    x_person: { type: 'reference', targetTypeId: PERSON },
  },
};
const FIELD_KEYS = new Map<string, string>();
const ROLE = newId();
const yes = { allow: true };
const all = { read: yes, create: yes, update: yes, delete: yes, fields: {} };
const en = (name: string) => ({ en: name });
const doc = {
  schemaVersion: 1,
  objects: [
    ...Object.entries({ x_firm: FIRM, x_person: PERSON, x_deal: DEAL }).map(([key, id]) => ({
      ...{ id, kind: 'record_type', key, rev: 1 },
      body: { name: en(key), pluralName: en(key), storage: 'json' },
    })),
    ...Object.entries(FIELDS).flatMap(([typeId, fields]) =>
      Object.entries(fields).map(([key, body], i) => {
        const id = newId();
        FIELD_KEYS.set(id, key);
        const more = { typeId, name: en(key), order: 10 * (i + 1), ...body };
        return { id, kind: 'field', key, rev: 1, body: more };
      }),
    ),
    {
      ...{ id: ROLE, kind: 'role', key: 'x_all', rev: 1 },
      body: { name: en('all'), grants: {}, rules: { [FIRM]: all, [PERSON]: all, [DEAL]: all } },
    },
  ],
} as unknown as ConfigDoc;

const actor = { userId: null, staffId: null, requestId: 'load-once-test' };
const FEATURES = ['intake.core', 'records.csv', 'notifications.inbox'];
interface Place {
  tenantId: string;
  db: TenantDb;
  userId: string;
  projectId: string;
}
const idle = ({ tenantId }: Pick<Place, 'tenantId'>): Promise<RanJob[]> =>
  runJobsUntilIdle({ tenantIds: [tenantId], maxPasses: 1_000 });

async function workspace(): Promise<Place> {
  const email = `me.${newId()}@example.test`;
  const subdomain = `once${newId().replaceAll('-', '').slice(-12)}`;
  const { tenantId, users } = await seedTenant({ subdomain, plan: 'standard', users: [email] });
  const db = getTenantDb(tenantId);
  const userId = users[email] as string;
  for (const feature of FEATURES) await grantTenantFeature(tenantId, feature);
  await commitVersion(db, actor, {
    ...{ source: 'provision', expectedVersion: null, pins: [], doc },
  });
  await setUserRoles(db, actor, userId, [ROLE]);
  // The index that keeps the codes of firms apart, then only the jobs a load needs.
  resetJobs();
  registerServerJobs();
  await idle({ tenantId });
  resetJobs();
  registerRecordsImportJob({ batchRows: IMPORT_SLICE, sliceMs: 60_000 });
  registerIntakeLoadJob();
  const projectId = newId();
  await sql(
    { tenantId },
    `insert into tenant.intake_projects
       (tenant_id, id, name, owner_user_id, source_kind, plan, version, options)
     values ($1::uuid, $2::uuid, 'Old system', $3::uuid, 'files', $4::jsonb, 1, '{}')`,
    [projectId, userId, JSON.stringify(PLAN)],
  );
  return { tenantId, db, userId, projectId };
}

// ---------- the source ----------

const TEXT: Transform = { kind: 'text' };
const to = (object: string): Transform => ({ kind: 'reference', object, by: 'sourceId' });
const table = (
  source: string,
  typeKey: string,
  fields: [fieldKey: string, column: string, transform: Transform][],
): IntakePlan['objects'][0] => ({
  ...{ source, target: { typeKey }, sourceId: 'Id', match: { by: 'link' } },
  fields: fields.map(
    ([fieldKey, column, transform]): PlanField => ({
      ...{ to: { fieldKey }, from: { column }, transform, onError: 'skip_value' },
    }),
  ),
});
const PLAN: IntakePlan = {
  version: 1,
  objects: [
    table('firms', 'x_firm', [
      ['x_name', 'Name', TEXT],
      ['x_code', 'Code', TEXT],
      ['x_parent', 'Parent', to('firms')],
    ]),
    table('people', 'x_person', [
      ['x_name', 'Name', TEXT],
      ['x_level', 'Level', { kind: 'number', decimal: '.' }],
      ['x_firm', 'Firm', to('firms')],
    ]),
    table('deals', 'x_deal', [
      ['x_name', 'Name', TEXT],
      ['x_value', 'Value', { kind: 'money', decimal: '.', currency: { fixed: 'EUR' } }],
      ['x_person', 'Person', to('people')],
    ]),
  ],
};
const COLUMNS: Record<string, string[]> = {
  firms: ['Id', 'Name', 'Code', 'Parent'],
  people: ['Id', 'Name', 'Level', 'Firm'],
  deals: ['Id', 'Name', 'Value', 'Person'],
};
/** What a row of the source has to be in the workspace, a reference as the place it leads to. */
type Values = Record<string, unknown>;
const firmOf = (n: number): number => ((n * 11 + 5) % ROWS.firms) + 1;
const personOf = (n: number): number => ((n * 13 + 1) % ROWS.people) + 1;
/** The cells of row `n`, and the record they make; `round` 1 is the load before, 2 the one measured. */
const ROW_OF: Record<string, (n: number, round: 1 | 2) => { cells: string[]; values: Values }> = {
  firms: (n, round) => {
    const [name, code, parent] = [`Firm ${n} of ${round}`, `F-${n}`, parentOf(n)];
    // Those of the first load are among themselves.
    const isThere = parent !== null && (round === 2 || isOld(parent));
    return {
      cells: [`${n}`, name, code, isThere ? `${parent}` : ''],
      values: { x_name: name, x_code: code, ...(isThere && { x_parent: `firms i:${parent}` }) },
    };
  },
  people: (n, round) => {
    const [name, firm] = [`Person ${n} of ${round}`, firmOf(n)];
    const isThere = round === 2 || isOld(firm);
    const hasLevel = n % 5 !== 0;
    // An empty cell: a new record gets the default, an update empties the field (C10).
    const level = hasLevel ? n : round === 2 && isOld(n) ? undefined : 7;
    return {
      cells: [`${n}`, name, hasLevel ? `${n}` : '', isThere ? `${firm}` : ''],
      values: {
        ...{ x_name: name, ...(level !== undefined && { x_level: level }) },
        ...(isThere && { x_firm: `firms i:${firm}` }),
      },
    };
  },
  deals: (n, round) => {
    const [name, person, amount] = [`Deal ${n} of ${round}`, personOf(n), n * 100 + round];
    const isThere = round === 2 || isOld(person);
    return {
      cells: [`${n}`, name, (amount / 100).toFixed(2), isThere ? `${person}` : ''],
      values: {
        ...{ x_name: name, x_value: { amount, currency: 'EUR' } },
        ...(isThere && { x_person: `people i:${person}` }),
      },
    };
  },
};
const numbersOf = (rows: number, round: 1 | 2): number[] =>
  Array.from({ length: rows }, (_, i) => i + 1).filter((n) => round === 2 || isOld(n));

/** Puts the rows of the round in the place of what is staged, as a new collect leaves them. */
async function stage(ws: Place, round: 1 | 2): Promise<void> {
  for (const part of ['keys', 'rows', 'objects']) {
    await sql(
      ws,
      `delete from tenant.intake_${part} where tenant_id = $1::uuid and project_id = $2::uuid`,
      [ws.projectId],
    );
  }
  for (const [i, [name, rows]] of Object.entries(ROWS).entries()) {
    const cells = numbersOf(rows, round).map((n) => ROW_OF[name]?.(n, round).cells);
    await sql(
      ws,
      `with rows as (
         insert into tenant.intake_rows (tenant_id, project_id, object_no, row_no, cells)
         select $1::uuid, $2::uuid, $3::int, r.n, r.cells
           from jsonb_array_elements($6::jsonb) with ordinality as r(cells, n))
       insert into tenant.intake_objects
         (tenant_id, project_id, object_no, object_key, name, columns, signature, rows, bytes,
          profiles, state)
       values ($1::uuid, $2::uuid, $3::int, $4, $4, $5::jsonb, '', jsonb_array_length($6::jsonb),
               octet_length(($6::jsonb)::text), '[]', 'ready')`,
      [ws.projectId, i + 1, name, JSON.stringify(COLUMNS[name]), JSON.stringify(cells)],
    );
  }
}

// ---------- a load ----------

async function previewed(ws: Place): Promise<{ runId: string; counts: RunCounts }> {
  const runId = await addRun(ws, { projectId: ws.projectId, kind: 'preview' });
  while (await runIntakePreview(contextOf(PREVIEW_JOB, ws.db, { runId })));
  const [run] = await sql<{ state: string; counts: RunCounts }>(
    ws,
    'select state, counts from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid',
    [runId],
  );
  expect(run?.state).toBe('done');
  return { runId, counts: run?.counts as RunCounts };
}
/** Previews what is staged and starts its load, with every consent; nothing of it has run yet. */
async function started(ws: Place): Promise<string> {
  const { tenantId, db, userId, projectId } = ws;
  const { runId: previewRunId } = await previewed(ws);
  const by = { userId, staffId: null, requestId: 'load-once-test' };
  const access = await accessFor(
    { tenantId, user: { id: userId }, features: FEATURES, db, actor: by },
    { roles: createRoleCache({ ttlMs: 0 }) },
  );
  const context = {
    ...access,
    ...{ tenant: { id: tenantId }, session: { supportStaffId: null }, limits: {} },
    ...{ user: { id: userId }, db, actor: by, features: FEATURES },
  } as unknown as TenantContext;
  const unused = await db.read((tx) => unusedOf(tx, { id: projectId }));
  const confirm = {
    ...{ updates: Object.keys(ROWS), leaveOut: true, unusedColumns: unused.columns },
    unusedTables: unused.tables.map(({ object }) => object),
  };
  return (await startLoad(context, { projectId, previewRunId, confirm })).runId;
}
/** A workspace whose old rows are there, and the load of all 5,000 about to begin. */
async function ready(): Promise<{ ws: Place; runId: string }> {
  const ws = await workspace();
  await stage(ws, 1);
  await started(ws);
  await idle(ws);
  await stage(ws, 2);
  return { ws, runId: await started(ws) };
}

// ---------- what it left ----------

/** Everything a load leaves, each thing by its place in the source; one line a thing. */
async function leftBy(ws: Place, runId: string): Promise<Map<string, unknown>> {
  const left = new Map<string, unknown>();
  /** Two things of one place are both kept: the second is one too many. */
  const put = (place: string, what: unknown) => {
    let name = place;
    while (left.has(name)) name += ' again';
    left.set(name, what);
  };
  const { projectId } = ws;

  type Link = {
    place: string;
    typeId: string;
    recordId: string;
    version: number;
    hashed: boolean;
  };
  const links = await sql<Link>(
    ws,
    `select source_object || ' ' || source_key as place, type_id::text as "typeId",
            record_id::text as "recordId", record_version as version,
            content_hash is not null as hashed
       from tenant.intake_links where tenant_id = $1::uuid and project_id = $2::uuid order by 1`,
    [projectId],
  );
  const linkOf = new Map(links.map((link) => [link.recordId, link]));
  const placeOf = new Map(links.map(({ recordId, place }) => [recordId, place]));
  // Two rows that lead to one record would be one here.
  expect(placeOf.size).toBe(links.length);
  const records = await ws.db.read((tx) =>
    tx.query<{ id: string; typeId: string; version: number; data: Values; isGone: boolean }>(
      `select id::text as id, type_id::text as "typeId", version, data,
              deleted_at is not null as "isGone"
         from ${recordTables()[0]} where tenant_id = $1::uuid order by id`,
      [tx.tenantId],
    ),
  );
  for (const { id, typeId, version, data, isGone } of records) {
    const values = Object.entries(data).flatMap(([key, value]) =>
      value === null
        ? []
        : [[FIELD_KEYS.get(key) ?? key, placeOf.get(value as string) ?? value] as const],
    );
    const link = linkOf.get(id);
    put(`record ${placeOf.get(id) ?? 'without a link'}`, {
      ...{ typeId, version, isGone, values: Object.fromEntries(values) },
      link: link && { typeId: link.typeId, version: link.version, hashed: link.hashed },
    });
  }
  const there = new Set(records.map(({ id }) => id));
  for (const { place, recordId } of links) {
    if (!there.has(recordId)) put(`link ${place} without a record`, true);
  }

  // Every row that was handed over, with the writes the history has under its command id.
  const ledger = await sql<{ place: string; pass: number } & Record<string, unknown>>(
    ws,
    `select w.source_object || ' ' || w.source_key as place, w.pass, w.state, w.action,
            w.written_version as version,
            (select count(*)::int from tenant.record_versions v
              where v.tenant_id = w.tenant_id and v.command_id = w.command_id) as writes
       from tenant.intake_writes w where w.tenant_id = $1::uuid and w.run_id = $2::uuid order by 1, 2`,
    [runId],
  );
  for (const { place, pass, ...row } of ledger) put(`ledger ${place} pass ${pass}`, row);
  const [history] = await sql(
    ws,
    'select count(*)::int as n from tenant.record_versions where tenant_id = $1::uuid',
  );
  put('writes of the whole workspace', history);

  // Every import of the workspace, the one of the load before too: a batch handed over twice is here.
  const imports = await sql(
    ws,
    `select mode, status, rows, created, updated, failed, errors, count(*)::int as n
       from tenant.imports where tenant_id = $1::uuid group by 1, 2, 3, 4, 5, 6, 7
      order by 1, 2, 3, 4, 5, 6`,
  );
  for (const { n, ...one } of imports) put(`imports ${JSON.stringify(one)}`, n);
  // What the commits that settle said they settled: a row settled twice is counted twice.
  const [settled] = await sql(
    ws,
    `select sum((a.detail->>'written')::int)::int as written,
            sum((a.detail->>'refused')::int)::int as refused,
            coalesce(sum((a.detail->>'open')::int), 0)::int as open
       from ${AUDIT_LOG_SOURCE} a
      where a.tenant_id = $1::uuid and a.action = 'intake.run.settle' and a.object_id = $2`,
    [runId],
  );
  put('settled', settled);

  const staged = await sql<{ object: string; n: number } & Record<string, unknown>>(
    ws,
    `select o.object_key as object, r.outcome, r.result, r.reason, r.issues, count(*)::int as n
       from tenant.intake_rows r
       join tenant.intake_objects o using (tenant_id, project_id, object_no)
      where r.tenant_id = $1::uuid and r.project_id = $2::uuid group by 1, 2, 3, 4, 5 order by 1, 2`,
    [projectId],
  );
  for (const { object, n, ...row } of staged) put(`staged ${object} ${JSON.stringify(row)}`, n);
  const [run] = await sql(
    ws,
    `select state, error_code, batch_import_id, counts, cursor->'done' as done, cursor->'total' as total
       from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid`,
    [runId],
  );
  put('run', run);
  const told = await sql(
    ws,
    `select kind, count(*)::int as n from tenant.notifications
      where tenant_id = $1::uuid and subject->>'runId' = $2 group by 1`,
    [runId],
  );
  put('told', told);
  return left;
}

/** The first things that differ, as text: 5,000 rows in an assertion say nothing. */
function differences(
  expected: ReadonlyMap<string, unknown>,
  found: ReadonlyMap<string, unknown>,
): string[] {
  const text = (value: unknown) => (value === undefined ? 'nothing' : JSON.stringify(value));
  return [...new Set([...expected.keys(), ...found.keys()])].flatMap((name) => {
    const [a, b] = [text(expected.get(name)), text(found.get(name))];
    return a === b ? [] : [`${name}: ${b}, not ${a}`];
  });
}

// ---------- the test ----------

/** What a load nobody stopped left, and how many commits of each kind it made. */
let whole: Map<string, unknown>;
let commits: Record<string, number>;
const say = (line: string) => process.stdout.write(`${line}\n`);
const secondsSince = (at: number) => ((performance.now() - at) / 1000).toFixed(0);

beforeAll(async () => {
  registerPreCommitCheck(async () => {
    if (watched.isDoomed) throw new Error(STOPPED);
  });
  const { ws, runId } = await ready();
  const began = performance.now();
  watch();
  await idle(ws);
  watched.isOn = false;
  commits = { ...watched.tried };
  whole = await leftBy(ws, runId);
  say(`KIMP4 without a stop: ${secondsSince(began)} s, commits ${JSON.stringify(commits)}`);
}, 600_000);
afterAll(async () => {
  watched.isOn = false;
  await closeJobsHarness();
  resetJobs();
  await closeConnections();
  vi.resetModules();
}, 60_000);

describe('a load of 5,000 rows', () => {
  it('that nobody stops leaves what the source says', () => {
    for (const [name, rows] of Object.entries(ROWS)) {
      const found = numbersOf(rows, 2).flatMap((n) => {
        const record = whole.get(`record ${name} i:${n}`) as { values: Values } | undefined;
        const { values } = ROW_OF[name]?.(n, 2) ?? {};
        const sorted = (of: Values = {}) => JSON.stringify(Object.entries(of).sort());
        return sorted(record?.values) === sorted(values) ? [] : [`${name} ${n}`];
      });
      expect(found.slice(0, 20)).toEqual([]);
    }
    const records = [...whole.keys()].filter((name) => name.startsWith('record '));
    expect(records).toHaveLength(5_000);
    // The second pass: a firm gets the one above it, and an update without one empties the field.
    const later = numbersOf(ROWS.firms, 2).filter((n) => parentOf(n) !== null || isOld(n)).length;
    expect(whole.get('settled')).toEqual({ written: 5_000 + later, refused: 0, open: 0 });
    expect(whole.get('told')).toEqual([{ kind: 'intake.finished', n: 1 }]);
    expect(whole.get('run')).toMatchObject({ state: 'done', done: 5_000, total: 5_000 });
  });

  it.each(SEEDS)(
    'stopped 100 times, seed %i: every row once, as without a stop',
    async (seed) => {
      const { ws, runId } = await ready();
      const began = performance.now();
      watch(seed, commits);
      const ran = await idle(ws);
      watched.isOn = false;
      const seconds = secondsSince(began);
      const count = (of: (stop: { action: string; how: string }) => string) =>
        watched.made.reduce<Record<string, number>>((sum, stop) => {
          sum[of(stop)] = (sum[of(stop)] ?? 0) + 1;
          return sum;
        }, {});
      const differing = differences(whole, await leftBy(ws, runId));
      say(
        `KIMP4 seed ${seed}: ${watched.made.length} stops in ${seconds} s, ${differing.length} ` +
          `differences; ${JSON.stringify(count(({ how }) => how))}, ` +
          `${JSON.stringify(count(({ action }) => action))}`,
      );
      expect(differing.slice(0, 20)).toEqual([]);
      // The stops were made, each ended a run of a job, and all three ways in both kinds of batch.
      expect(watched.made).toHaveLength(STOPS_IN_ALL);
      expect(ran.filter(({ outcome }) => outcome === 'failed')).toHaveLength(STOPS_IN_ALL);
      expect(Object.keys(count(({ action }) => action))).toEqual(
        expect.arrayContaining(['intake.run.settle', 'intake.run.batch']),
      );
      for (const action of ['record.create', 'record.update']) {
        const ways = watched.made.filter((stop) => stop.action === action).map(({ how }) => how);
        expect(new Set(ways)).toEqual(new Set(['before', 'inside', 'after']));
      }
      // The same file once more has nothing to write: every link knows what its record holds.
      const { objects } = (await previewed(ws)).counts;
      expect(Object.values(objects).map(({ rows, unchanged }) => rows - unchanged)).toEqual([
        0, 0, 0,
      ]);
    },
    900_000,
  );
});
