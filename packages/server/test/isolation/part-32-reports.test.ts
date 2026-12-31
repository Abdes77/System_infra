// K1, reports on stored totals (track TS9C, step TS9CS07; docs/design/part-32.md 2.14 and 5.4): a
// total of two keys comes from stored rows on screen and in a report export, and the export reads
// them on the reporting copy. Tenants A and B are of one template: the same type, field, page and
// role ids, records with the same ids and other values, and a live rollup with the same definition
// and hash, so nothing but the tenant tells their stored rows apart. A's figures are B's in no
// answer, no file and no staff answer. The stand-in for the copy is the tenant database itself under
// this file's `application_name`, as in reports-copy.test.ts; the files are made by the jobs
// `reports.export.pdf` and `.xlsx`. Both tenants are built once.
//
// Elsewhere (design 5.4): the export through the copy without stored totals, roles taken away and a
// person who left (`reports-copy.test.ts`, cases 1, 3 and 5); each kind of person
// (`packages/permissions/test/matrix/part-32-reports.test.ts`).
import './faults.ts';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commitVersion, resetLoaderCaches } from '@erp/config/server';
import { commitChange, getTenantDb, reportingState, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { endReportingPools, reportingStandInEnv } from '@erp/db/testing';
import { enqueueJob } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import type { TotalsResult } from '@erp/records';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { storeOf } from '../../../records/test/rollup/store-support.ts';
import {
  buildAll,
  definition,
  putRecords,
  record,
  rollupOf,
  rowsOf,
  startRollup,
} from '../../../records/test/rollup/support.ts';
import { adminTestApp } from '../../../server-admin/src/testing.ts';
import { objectStore } from '../../src/adapters/object-store.ts';
import { readFakePdfs } from '../../src/adapters/pdf.ts';
import { TOTALS_ROLLUPS_FEATURE } from '../../src/context.ts';
import { registerServerJobs } from '../../src/index.ts';
import { type OutputFormat, readOutput } from '../../src/print/outputs.ts';
import { seedTenant, signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { defaultSchemaOf } from '../../src/usage-sweep.ts';
import { dropTenants } from '../background/records-index-fill-support.ts';
import { grantFeatures, inTenant } from '../print/support.ts';
import { block, REPORT_FEATURES, readXlsx, setFeatures } from '../reports/support.ts';
import { callAs } from './api.ts';
import { PLAN } from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

// The files and PDFs of this file stay in folders of their own.
process.env.FILES_DIR = mkdtempSync(join(tmpdir(), 'k1-part-32-reports-objects-'));
process.env.FAKE_PDF_DIR = mkdtempSync(join(tmpdir(), 'k1-part-32-reports-pdf-'));

const hex = (n: number): string => newId().replaceAll('-', '').slice(-n);
/** The one `application_name` of this file's stand-in: each name is a pool of up to ten connections. */
const APP = `erp_rep_k1t_${hex(12)}`;
const COPY = 'Data as of';
const STORED = 'Figures as of';
const FORMATS: OutputFormat[] = ['pdf', 'xlsx'];
const actor = { userId: null, staffId: null, requestId: 'k1-part-32-reports' };
const en = (text: string) => ({ en: text });

const withCopy = async (): Promise<void> => {
  for (const [name, value] of Object.entries(reportingStandInEnv('main', APP))) {
    vi.stubEnv(name, value);
  }
  expect(await reportingState('main')).toMatchObject({ usable: true });
};
/** No reporting variable for `main` (its name taken from the helper, never written here). */
const withoutCopy = (): void => {
  for (const name of Object.keys(reportingStandInEnv('main', APP))) vi.stubEnv(name, '');
};

// ---------- the configuration both tenants publish ----------

const ids = {
  type: newId(),
  kind: newId(),
  region: newId(),
  hours: newId(),
  page: newId(),
  full: newId(),
  limited: newId(),
};
const onlyOpen = {
  v: 1,
  root: { op: 'eq', left: { field: ids.kind }, right: { value: 'open' } },
};
/** The total of two keys that is asked on screen, and that the page's table shows. */
const TWO_KEYS = {
  typeId: ids.type,
  groupBy: { field: ids.kind },
  thenBy: { field: ids.region },
  measures: [{ fn: 'count' }, { fn: 'sum', field: ids.hours }],
};

const role = (id: string, key: string, read: object) => ({
  id,
  kind: 'role',
  key,
  rev: 1,
  body: { name: en(key), grants: {}, rules: { [ids.type]: { read } } },
});
const OBJECTS = [
  {
    id: ids.type,
    kind: 'record_type',
    key: 'x_counted',
    rev: 1,
    body: { name: en('Counted'), pluralName: en('Counted'), storage: 'json' },
  },
  ...(
    [
      [ids.kind, 'x_kind', 'text'],
      [ids.region, 'x_region', 'text'],
      [ids.hours, 'x_hours', 'number'],
    ] as const
  ).map(([id, key, type], i) => ({
    id,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId: ids.type, type, name: en(key), order: i + 1 },
  })),
  {
    id: ids.page,
    kind: 'page',
    key: 'x_counted_page',
    rev: 1,
    body: {
      title: en('Counted page'),
      params: [],
      vars: [],
      feature: 'reports.pages',
      root: block('stack', {}, [
        block('report.table', {
          typeId: ids.type,
          title: en('By kind and region'),
          groupBy: TWO_KEYS.groupBy,
          thenBy: TWO_KEYS.thenBy,
          measures: [
            { key: 'n', fn: 'count' },
            { key: 'hours', fn: 'sum', field: ids.hours },
          ],
        }),
        block('report.export', { formats: ['pdf', 'xlsx'] }),
      ]),
    },
  },
  role(ids.full, 'x_full', { allow: true }),
  // The kind is a dimension of the rollup: stored totals can answer under this rule.
  role(ids.limited, 'x_limited', { allow: true, when: onlyOpen }),
];

// ---------- the two tenants ----------

/** The roles people hold: `narrowed` loses the full one in a case. */
const PEOPLE = { owner: ids.full, member: ids.limited, narrowed: ids.full };
type Person = keyof typeof PEOPLE;

interface Side {
  tenantId: string;
  host: string;
  db: TenantDb;
  /** Every region of the tenant begins with it; so do its host and its addresses. */
  sentinel: string;
  records: Values[];
  rollup: string;
  people: Record<Person, { id: string; session: TestSession }>;
}
interface Values {
  x_kind: string;
  x_region: string;
  x_hours: number;
}

/** The record ids both tenants have. */
const RECORD_IDS = Array.from({ length: 8 }, () => newId());
const app = testApp();
const created: string[] = [];

/** A tenant whose hours are `scale` and a power of two, so that every sum tells what is in it. */
async function side(scale: number): Promise<Side> {
  const sentinel = `k1t${hex(10)}`;
  const names = Object.keys(PEOPLE) as Person[];
  const emailOf = (person: Person) => `${person}.${sentinel}@example.test`;
  const seeded = await seedTenant({ subdomain: sentinel, plan: PLAN, users: names.map(emailOf) });
  const { tenantId, host } = seeded;
  created.push(tenantId);
  await grantFeatures(tenantId, [...REPORT_FEATURES, TOTALS_ROLLUPS_FEATURE]);
  const db = getTenantDb(tenantId);
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: { schemaVersion: 1, objects: OBJECTS } as never,
  });
  const people = {} as Side['people'];
  for (const person of names) {
    const id = seeded.users[emailOf(person)] as string;
    await setUserRoles(db, actor, id, [PEOPLE[person]]);
    people[person] = { id, session: await signInAs(emailOf(person), host) };
  }
  const type = (await defaultSchemaOf(tenantId)).types.find((t) => t.id === ids.type);
  if (!type) throw new Error('the type is not published');
  const records = RECORD_IDS.map((_, i) => ({
    x_kind: i % 2 === 0 ? 'open' : 'closed',
    x_region: `${sentinel} ${i < 4 ? 'north' : 'south'}`,
    x_hours: scale + 2 ** i,
  }));
  await putRecords(
    db,
    type,
    records.map((values, i) => record({ ...values }, { id: RECORD_IDS[i] as string })),
  );
  const rollup = await startRollup(
    db,
    definition(type, { dims: [ids.kind, ids.region].sort(), measures: [ids.hours] }),
  );
  await buildAll(db, rollup, type);
  return { tenantId, host, db, sentinel, records, rollup, people };
}

let a: Side;
let b: Side;

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  [a, b] = await Promise.all([side(1_000_000), side(5_000_000)]);
  // The jobs of the setup run before the cases.
  await runJobsUntilIdle({ tenantIds: created });
}, 120_000);
// The stand-in's pool is ended after every case, as in reports-copy.test.ts.
afterEach(async () => {
  vi.unstubAllEnvs();
  await endReportingPools();
});
afterAll(async () => {
  await closeJobsHarness();
  resetJobs();
  await dropTenants(created);
}, 60_000);

// ---------- figures ----------

/** Count and hours by kind and region, by hand, over the records of a tenant that `reads` takes. */
function byHand(of: Side, reads: (v: Values) => boolean = () => true) {
  const groups = new Map<string, { key: string; key2: string; values: [number, number] }>();
  for (const v of of.records.filter(reads)) {
    const at = `${v.x_kind} ${v.x_region}`;
    const g = groups.get(at) ?? { key: v.x_kind, key2: v.x_region, values: [0, 0] };
    g.values = [g.values[0] + 1, g.values[1] + v.x_hours];
    groups.set(at, g);
  }
  return [...groups].sort(([x], [y]) => (x < y ? -1 : 1)).map(([, g]) => g);
}
const isOpen = (v: Values) => v.x_kind === 'open';

/** What names B, or is a figure of B alone, in an answer or a file. */
const marksOf = (side: Side): string[] => [
  side.sentinel,
  side.tenantId,
  side.rollup,
  ...Object.values(side.people).map((p) => p.id),
  ...[byHand(side), byHand(side, isOpen)]
    .flat()
    .flatMap(({ values: [, hours] }) => [String(hours), hours.toLocaleString('en-US')]),
];
const expectNothingOfB = (text: string) =>
  expect(marksOf(b).filter((mark) => text.includes(mark))).toEqual([]);

// ---------- exports ----------

/** The export of the shared page asked for by `person` of `side` through the API. */
async function ask(side: Side, person: Person, format: OutputFormat): Promise<string> {
  const { cookie } = side.people[person].session;
  const input = { pageId: ids.page, vars: {}, format };
  const res = await callAs(app, { host: side.host, cookie }, 'reports.export', input);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return (res.data as { outputId: string }).outputId;
}
/** Runs A's jobs as a worker that reads the roles each person holds now; the exports' outcomes. */
async function runA(format: OutputFormat): Promise<string[]> {
  resetLoaderCaches();
  const ran = await runJobsUntilIdle({ tenantIds: [a.tenantId] });
  return ran.filter((r) => r.job === `reports.export.${format}`).map((r) => r.outcome);
}

/** A file without its two lines on time, and how often it says each. */
interface Made {
  text: string;
  rest: string;
  copy: number;
  stored: number;
  /** The rows of the table; a spreadsheet's alone. */
  rows: string[][];
}
const count = (text: string, part: string) => text.split(part).length - 1;

function madeOf(format: OutputFormat, bytes: Uint8Array, html: string): Made {
  if (format === 'pdf') {
    const rest = html
      .replace(new RegExp(`<table[^>]*><tbody><tr[^>]*><th[^>]*>${COPY}</th>.*?</table>`), '')
      .replace(new RegExp(`<([a-z]+)[^>]*>${STORED} [^<]*</\\1>`), '');
    return { text: html, rest, copy: count(html, COPY), stored: count(html, STORED), rows: [] };
  }
  const { sheets } = readXlsx(bytes);
  // The page has no parameters: a sheet of them is made for "Data as of" alone.
  const table = sheets.filter((s) => s.name !== 'Parameters');
  const read = (from: typeof sheets) =>
    from.flatMap((s) => [...s.rows.values()].map((cells) => [...cells.values()].map((c) => c.v)));
  const text = JSON.stringify(read(sheets));
  const rows = read(table).filter((cells) => !cells.some((v) => v.startsWith(STORED)));
  return {
    text,
    rest: JSON.stringify([table.map((s) => s.name), rows]),
    copy: count(text, COPY),
    stored: count(text, STORED),
    rows: rows.slice(1),
  };
}

/** The file `person` of A gets, made by the job of `format`; `between` runs after they asked. */
async function fileOf(
  person: Person,
  format: OutputFormat,
  between: () => Promise<unknown> = async () => {},
): Promise<Made> {
  const id = await ask(a, person, format);
  await between();
  const before = readFakePdfs().length;
  expect(await runA(format)).toEqual(['done']);
  const row = await readOutput(a.db, id);
  expect(row?.state, row?.error ?? '').toBe('done');
  const fileId = row?.fileId as string;
  const bytes = await objectStore()?.read({ tenantId: a.tenantId, fileId });
  const pdfs = readFakePdfs().slice(before);
  expect(pdfs).toHaveLength(format === 'pdf' ? 1 : 0);
  return madeOf(format, bytes as Uint8Array, pdfs[0]?.html ?? '');
}
/** The control: the file of A with the feature off and no copy, which says neither time. */
async function plainFileOf(person: Person, format: OutputFormat): Promise<Made> {
  withoutCopy();
  await setFeatures(a.tenantId, { [TOTALS_ROLLUPS_FEATURE]: false });
  try {
    const plain = await fileOf(person, format);
    expect([plain.copy, plain.stored]).toEqual([0, 0]);
    return plain;
  } finally {
    await setFeatures(a.tenantId, { [TOTALS_ROLLUPS_FEATURE]: true });
  }
}
/** `file` was read from stored totals on the copy, and has the content of `plain` and `groups`. */
function expectStored(
  file: Made,
  plain: Made,
  groups: ReturnType<typeof byHand>,
  format: OutputFormat,
): void {
  expect([file.copy, file.stored]).toEqual([1, 1]);
  expect(file.rest).toBe(plain.rest);
  if (format === 'xlsx') {
    expect(file.rows).toEqual(groups.map((g) => [g.key, g.key2, ...g.values.map(String)]));
  }
  for (const { key2, values } of groups) {
    expect(file.text).toContain(key2);
    const hours = values[1];
    expect(file.text).toContain(format === 'pdf' ? hours.toLocaleString('en-US') : `${hours}`);
  }
  expectNothingOfB(file.text);
}

/** What exports leave in a tenant: its outputs and its files. */
const madeIn = async (side: Side) => {
  const of = (sql: string) =>
    inTenant<Record<string, unknown>>(
      side.tenantId,
      `${sql} where tenant_id = $1::uuid order by id`,
      [side.tenantId],
    );
  return {
    outputs: await of(
      'select id::text as id, state, error, file_id::text as file_id, started_at from tenant.print_outputs',
    ),
    files: await of('select id::text as id from tenant.file_objects'),
  };
};

// ---------- the cases ----------

describe('reports of TS9C on stored totals', () => {
  it('TS9C case 2: a total of two keys on screen comes from the stored rows of A alone, with B holding the same type ids, page and rollup definition', async () => {
    // B's rollup is live as A's is, and holds what must not be seen.
    const [ofA, ofB] = [await rollupOf(a.db, a.rollup), await rollupOf(b.db, b.rollup)];
    expect([ofA.state, ofB.state]).toEqual(['live', 'live']);
    expect([ofB.typeId, ofB.defHash]).toEqual([ofA.typeId, ofA.defHash]);
    expect(JSON.stringify(await rowsOf(b.db, b.rollup))).toContain(b.sentinel);

    const type = (await defaultSchemaOf(a.tenantId)).types.find((t) => t.id === ids.type);
    const live = await storeOf(a.db, type as never).totals(TWO_KEYS as never);
    for (const [side, other] of [
      [a, b],
      [b, a],
    ] as const) {
      const { cookie } = side.people.owner.session;
      const res = await callAs(app, { host: side.host, cookie }, 'records.totals', TWO_KEYS);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const { computedAt, ...got } = res.data as TotalsResult;
      expect(computedAt).toBeDefined();
      expect(got).toEqual({ groups: byHand(side), truncated: false });
      if (side === a) expect(got).toEqual(live);
      const text = JSON.stringify(res.data);
      expect(marksOf(other).filter((mark) => text.includes(mark))).toEqual([]);
    }
  });

  it.each(FORMATS)(
    "TS9C case 2: the job reports.export.%s of A reads stored totals of two keys through the copy: A's figures only, those of the file without stored totals and without a copy; B's output id makes nothing",
    async (format) => {
      const plain = await plainFileOf('owner', format);
      await withCopy();
      expectStored(await fileOf('owner', format), plain, byHand(a), format);

      // B's output id, in an event written into A: nothing is made, in A or in B.
      const ofB = await ask(b, 'owner', format);
      const was = [await madeIn(a), await madeIn(b)];
      const pdfs = readFakePdfs().length;
      expect(was[1]?.outputs.find((row) => row.id === ofB)).toMatchObject({ state: 'queued' });
      await commitChange(a.db, {
        actor,
        action: 'k1part32reports.write',
        object: { kind: 'test', id: newId() },
        authorize: async () => {},
        validate: async () => {},
        apply: (tx) => enqueueJob(tx, `reports.export.${format}`, { outputId: ofB }),
        audit: () => ({}),
        events: () => [{ topic: 'k1part32reports.write', payload: {} }],
      });
      expect(await runA(format)).toEqual(['done']);
      expect([await madeIn(a), await madeIn(b)]).toEqual(was);
      expect(readFakePdfs()).toHaveLength(pdfs);
    },
    60_000,
  );

  it.each(FORMATS)(
    'TS9C case 2: a person of A whose role is narrowed between asking and the job, to a rule stored totals can answer, gets the figures of the new role, still from stored totals (%s)',
    async (format) => {
      const { id } = a.people.narrowed;
      const plain = await plainFileOf('member', format);
      await withCopy();
      // Control: asked and made with the full role.
      expect((await fileOf('narrowed', format)).text).toContain('closed');
      try {
        const file = await fileOf('narrowed', format, () =>
          setUserRoles(a.db, actor, id, [ids.limited]),
        );
        expectStored(file, plain, byHand(a, isOpen), format);
        expect(file.text).not.toContain('closed');
      } finally {
        await setUserRoles(a.db, actor, id, [ids.full]);
      }
    },
    60_000,
  );

  it('TS9C case 4: reporting.status, asked by staff while A and B hold marker texts and the copy is in use, names no tenant and holds no marker', async () => {
    await withCopy();
    // Both tenants are in the database the answer is about, and A has just read on its copy.
    expect((await fileOf('owner', 'xlsx')).copy).toBe(1);
    const staff = adminTestApp({
      session: { staffId: newId(), roleKey: 'owner', secondFactor: true },
    });
    const res = await staff.call('reporting.status');
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const { databases } = res.data as { databases: { id: string }[] };
    expect(databases.find((d) => d.id === 'main')).toMatchObject({ usable: true, reason: null });
    const text = JSON.stringify(res.data);
    const marks = [a, b].flatMap((side) => [
      ...marksOf(side),
      ...side.records.map((v) => v.x_region),
    ]);
    expect([...marks, ...RECORD_IDS, ids.type].filter((mark) => text.includes(mark))).toEqual([]);
  });
});
