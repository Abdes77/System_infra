// K1, report exports on the reporting copy (track TS9C, step TS9CS05a; design part-32 2.14 and 5.1):
// an export reads its records through a store of the person's export access (`exportAccess`) on the
// reporting copy, so every way that could show one tenant another's rows, or a person more than
// their roles at run time let them read and export, has a case here, numbered `TS9C case <n>:`. The
// stand-in for the copy is the tenant database itself under this file's one `application_name`
// (`reportingStandInEnv`), as in reporting-copy.test.ts; a file that says "Data as of" had a read
// on it. Tenants A and B are made the way the product makes them, with the same type, page and role
// ids (two tenants on one template), their records are written through the API, and the files are
// made by the jobs `reports.export.pdf` and `.xlsx`.
import './faults.ts';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commitVersion, resetLoaderCaches } from '@erp/config/server';
import { commitChange, getTenantDb, reportingState } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  endReportingPools,
  purgeTenant,
  reportingStandInEnv,
  setReportingProbeForTests,
  withConn,
} from '@erp/db/testing';
import { enqueueJob } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { objectStore } from '../../src/adapters/object-store.ts';
import { readFakePdfs } from '../../src/adapters/pdf.ts';
import { registerServerJobs } from '../../src/index.ts';
import { type OutputFormat, readOutput } from '../../src/print/outputs.ts';
import { seedTenant, signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { grantFeatures, inTenant } from '../print/support.ts';
import { block, REPORT_FEATURES, readXlsx } from '../reports/support.ts';
import { callAs } from './api.ts';
import { PLAN } from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

// The files and PDFs of this file stay in folders of their own.
process.env.FILES_DIR = mkdtempSync(join(tmpdir(), 'k1-reports-copy-objects-'));
process.env.FAKE_PDF_DIR = mkdtempSync(join(tmpdir(), 'k1-reports-copy-pdf-'));

const hex = (n: number): string => newId().replaceAll('-', '').slice(-n);
/** The one `application_name` of this file's stand-in: each name is a pool of up to ten connections. */
const APP = `erp_rep_k1c_${hex(12)}`;
const LINE = 'Data as of';
const FORMATS: OutputFormat[] = ['pdf', 'xlsx'];
const actor = { userId: null, staffId: null, requestId: 'k1-reports-copy' };
const en = (text: string) => ({ en: text });
/**
 * The records a tenant holds: half of them `open`, the only ones the limited role reads and the
 * only ones the exporting role, which reads all, may export.
 */
const RECORDS = 6;

const withCopy = (): void => {
  for (const [name, value] of Object.entries(reportingStandInEnv('main', APP))) {
    vi.stubEnv(name, value);
  }
};
/** No reporting variable for `main` (its name taken from the helper, never written here). */
const withoutCopy = (): void => {
  for (const name of Object.keys(reportingStandInEnv('main', APP))) vi.stubEnv(name, '');
};

// ---------- the two tenants ----------

const app = testApp();
/** The ids both tenants share. */
const ids = {
  type: newId(),
  name: newId(),
  kind: newId(),
  secret: newId(),
  page: newId(),
  full: newId(),
  limited: newId(),
  exporting: newId(),
};
const PEOPLE = ['owner', 'member', 'demoted', 'leaver', 'exporter'] as const;
type Person = (typeof PEOPLE)[number];
const roleOf = (person: Person): string => {
  if (person === 'member') return ids.limited;
  return person === 'exporter' ? ids.exporting : ids.full;
};

interface ApiTenant {
  tenantId: string;
  host: string;
  /** In the name and the secret of each of its records. */
  sentinel: string;
  people: Record<Person, { id: string; session: TestSession }>;
  records: string[];
}
const created: string[] = [];

/** One type, a report page of it, and three roles: reads all, reads some, exports only some. */
const objects = () => [
  {
    id: ids.type,
    kind: 'record_type',
    key: 'x_reported',
    rev: 1,
    body: {
      name: en('Reported'),
      pluralName: en('Reported'),
      storage: 'json',
      labelFieldId: ids.name,
    },
  },
  ...(
    [
      [ids.name, 'x_name', 'Name'],
      [ids.kind, 'x_kind', 'Kind'],
      [ids.secret, 'x_secret', 'Secret'],
    ] as const
  ).map(([id, key, name], i) => ({
    id,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId: ids.type, type: 'text', name: en(name), order: (i + 1) * 10 },
  })),
  {
    id: ids.page,
    kind: 'page',
    key: 'x_reported_page',
    rev: 1,
    body: {
      title: en('Reported page'),
      params: [],
      vars: [],
      feature: 'reports.pages',
      root: block('stack', {}, [
        block('report.table', {
          typeId: ids.type,
          title: en('By kind'),
          groupBy: { field: ids.kind },
          measures: [{ key: 'n', fn: 'count' }],
        }),
        block('report.list', {
          typeId: ids.type,
          title: en('Rows'),
          sort: [{ field: ids.name, dir: 'asc' }],
          columns: [ids.name, ids.kind, ids.secret],
        }),
        block('report.export', { formats: ['pdf', 'xlsx'] }),
      ]),
    },
  },
  {
    id: ids.full,
    kind: 'role',
    key: 'x_full',
    rev: 1,
    body: {
      name: en('Full'),
      grants: {},
      rules: { [ids.type]: { read: { allow: true }, create: { allow: true } } },
    },
  },
  {
    id: ids.limited,
    kind: 'role',
    key: 'x_limited',
    rev: 1,
    body: {
      name: en('Limited'),
      grants: {},
      rules: {
        [ids.type]: {
          read: {
            allow: true,
            when: {
              v: 1,
              root: { op: 'eq', left: { field: ids.kind }, right: { value: 'open' } },
            },
          },
          fields: { [ids.secret]: 'hidden' },
        },
      },
    },
  },
  {
    id: ids.exporting,
    kind: 'role',
    key: 'x_exporting',
    rev: 1,
    body: {
      name: en('Exporting'),
      grants: {},
      rules: {
        [ids.type]: {
          read: { allow: true },
          actions: {
            export: {
              allow: true,
              when: {
                v: 1,
                root: { op: 'eq', left: { field: ids.kind }, right: { value: 'open' } },
              },
            },
          },
        },
      },
    },
  },
];

async function apiTenant(): Promise<ApiTenant> {
  const sentinel = `k1rpc${hex(10)}`;
  const emailOf = (person: Person) => `${person}.${sentinel}@example.test`;
  const seeded = await seedTenant({
    subdomain: sentinel,
    plan: PLAN,
    users: PEOPLE.map(emailOf),
  });
  created.push(seeded.tenantId);
  await grantFeatures(seeded.tenantId, REPORT_FEATURES);
  const db = getTenantDb(seeded.tenantId);
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: { schemaVersion: 1, objects: objects() } as never,
  });
  const people = {} as ApiTenant['people'];
  for (const person of PEOPLE) {
    const id = seeded.users[emailOf(person)] as string;
    await setUserRoles(db, actor, id, [roleOf(person)]);
    people[person] = { id, session: await signInAs(emailOf(person), seeded.host) };
  }
  const records: string[] = [];
  for (let i = 0; i < RECORDS; i += 1) {
    const res = await app.as(people.owner.session, seeded.host).call('records.create', {
      typeId: ids.type,
      values: {
        [ids.name]: `${sentinel} ${i}`,
        [ids.kind]: i % 2 === 0 ? 'open' : 'closed',
        [ids.secret]: `hidden-${sentinel}-${i}`,
      },
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    records.push((res.data as { id: string }).id);
  }
  return { tenantId: seeded.tenantId, host: seeded.host, sentinel, people, records };
}

let a: ApiTenant;
let b: ApiTenant;

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  a = await apiTenant();
  b = await apiTenant();
  // The jobs of the setup (the records' events) run before the cases.
  await runJobsUntilIdle({ tenantIds: [a.tenantId] });
}, 180_000);
// The stand-in's pool is ended after every case, so this file holds none of its connections
// between cases (the connection budget of `pnpm test:split`, docs/DECISIONS.md TS9AS05).
afterEach(async () => {
  setReportingProbeForTests(null);
  vi.unstubAllEnvs();
  await endReportingPools();
});
afterAll(async () => {
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [created]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [created]);
  });
  resetJobs();
  for (const id of created) await purgeTenant(id);
}, 120_000);

// ---------- exports ----------

/** The export of the shared page asked for by `person` of `tenant` through the API. */
async function ask(tenant: ApiTenant, person: Person, format: OutputFormat): Promise<string> {
  const res = await callAs(
    app,
    { host: tenant.host, cookie: tenant.people[person].session.cookie },
    'reports.export',
    { pageId: ids.page, vars: {}, format },
  );
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return (res.data as { outputId: string }).outputId;
}
/** Runs A's jobs as a worker that reads the roles each person holds now; the exports' outcomes. */
async function runA(format: OutputFormat): Promise<string[]> {
  resetLoaderCaches();
  const ran = await runJobsUntilIdle({ tenantIds: [a.tenantId] });
  expect(ran.filter((r) => r.tenantId !== a.tenantId)).toEqual([]);
  return ran.filter((r) => r.job === `reports.export.${format}`).map((r) => r.outcome);
}
const outputOf = (tenant: ApiTenant, id: string) => readOutput(getTenantDb(tenant.tenantId), id);

/** The lines of a file: a spreadsheet's rows, a PDF's HTML with a line per table row. */
interface Made {
  lines: string[];
  text: string;
}
/** The file `person` of A gets, made by the job of `format`; `between` runs after they asked. */
async function fileOf(
  person: Person,
  format: OutputFormat,
  between: () => Promise<void> = async () => {},
): Promise<Made> {
  const id = await ask(a, person, format);
  await between();
  const before = readFakePdfs().length;
  expect(await runA(format)).toEqual(['done']);
  const row = await outputOf(a, id);
  expect(row?.state, row?.error ?? '').toBe('done');
  let lines: string[];
  if (format === 'pdf') {
    const made = readFakePdfs().slice(before);
    expect(made).toHaveLength(1);
    lines = (made[0]?.html ?? '').split(/(?=<table|<tr)/);
  } else {
    const fileId = row?.fileId as string;
    const bytes = await objectStore()?.read({ tenantId: a.tenantId, fileId });
    lines = readXlsx(bytes as Uint8Array).sheets.flatMap((s) =>
      [...s.rows.values()].map((cells) => `${s.name}: ${JSON.stringify([...cells])}`),
    );
  }
  return { lines, text: lines.join('\n') };
}

/** `file` says "Data as of" once and is otherwise `plain`, which does not. */
function expectButForTheLine(file: Made, plain: Made, format: OutputFormat): void {
  expect(plain.text).not.toContain(LINE);
  expect(file.lines.filter((l) => l.includes(LINE))).toHaveLength(1);
  if (format === 'pdf') {
    // The line is a table of one row, the first of the body.
    const line =
      /<table[^>]*><tbody><tr[^>]*><th[^>]*>Data as of<\/th><td[^>]*>[^<]*<\/td><\/tr><\/tbody><\/table>/;
    expect(file.lines.join('').replace(line, '')).toBe(plain.lines.join(''));
    return;
  }
  // The page has no parameters: the sheet is made for the line, its header and the line.
  expect(file.lines.slice(0, 2).every((l) => l.startsWith('Parameters: '))).toBe(true);
  expect(file.lines[1]).toContain(LINE);
  expect(file.lines.slice(2)).toEqual(plain.lines);
}
/** Nothing of B: not its mark (in its host, names and secrets), its id, its records or people. */
function expectNothingOfB(text: string): void {
  const marks = [b.sentinel, b.tenantId, ...b.records, ...PEOPLE.map((p) => b.people[p].id)];
  expect(marks.filter((mark) => text.includes(mark))).toEqual([]);
}
const outputsOf = (tenant: ApiTenant) =>
  inTenant<Record<string, unknown>>(
    tenant.tenantId,
    `select id::text as id, state, error, file_id::text as file_id, started_at
       from tenant.print_outputs where tenant_id = $1::uuid order by id`,
    [tenant.tenantId],
  );
const filesOf = (tenant: ApiTenant) =>
  inTenant<{ id: string }>(
    tenant.tenantId,
    'select id::text as id from tenant.file_objects where tenant_id = $1::uuid order by id',
    [tenant.tenantId],
  );

// ---------- the cases ----------

describe('report exports of TS9C on the reporting copy', () => {
  it.each(FORMATS)(
    "TS9C case 1: the job reports.export.%s of A through the copy, with B holding the same type ids, pages and roles: A's file equals the one made without a copy but for the line and holds nothing of B; B's output id makes nothing",
    async (format) => {
      withoutCopy();
      const plain = await fileOf('owner', format);
      const plainMember = await fileOf('member', format);
      withCopy();
      expect(await reportingState('main')).toMatchObject({ usable: true });

      const file = await fileOf('owner', format);
      expectButForTheLine(file, plain, format);
      for (let i = 0; i < RECORDS; i += 1) {
        expect(file.text).toContain(`hidden-${a.sentinel}-${i}`);
      }
      expectNothingOfB(file.text);
      // The member's role reads the open records only and never sees the secret.
      const member = await fileOf('member', format);
      expectButForTheLine(member, plainMember, format);
      expect(member.text).toContain(`${a.sentinel} 0`);
      expect(member.text).not.toContain(`${a.sentinel} 1`);
      expect(member.text).not.toContain('hidden-');
      expectNothingOfB(member.text);

      // B's output id, in an event written into A: nothing is made, in A or in B.
      const ofB = await ask(b, 'owner', format);
      const was = { a: await outputsOf(a), b: await outputsOf(b) };
      const files = { a: await filesOf(a), b: await filesOf(b) };
      const pdfs = readFakePdfs().length;
      expect(was.b.find((row) => row.id === ofB)).toMatchObject({ state: 'queued' });
      await commitChange(getTenantDb(a.tenantId), {
        actor,
        action: 'k1reportscopy.write',
        object: { kind: 'test', id: newId() },
        authorize: async () => {},
        validate: async () => {},
        apply: (tx) => enqueueJob(tx, `reports.export.${format}`, { outputId: ofB }),
        audit: () => ({}),
        events: () => [{ topic: 'k1reportscopy.write', payload: {} }],
      });
      expect(await runA(format)).toEqual(['done']);
      expect({ a: await outputsOf(a), b: await outputsOf(b) }).toEqual(was);
      expect({ a: await filesOf(a), b: await filesOf(b) }).toEqual(files);
      expect(readFakePdfs()).toHaveLength(pdfs);
    },
    120_000,
  );

  it.each(FORMATS)(
    'TS9C case 3: a person whose role is taken away after asking gets the file with the roles at run time, one who left the workspace gets none, both through the copy (%s)',
    async (format) => {
      const db = getTenantDb(a.tenantId);
      const demoted = a.people.demoted.id;
      withoutCopy();
      const asLimited = await fileOf('member', format);
      withCopy();
      expect(await reportingState('main')).toMatchObject({ usable: true });
      // Control: asked and made with the full role.
      expect((await fileOf('demoted', format)).text).toContain(`hidden-${a.sentinel}-1`);
      try {
        const file = await fileOf('demoted', format, () =>
          setUserRoles(db, actor, demoted, [ids.limited]).then(() => {}),
        );
        expectButForTheLine(file, asLimited, format);
        expect(file.text).not.toContain('hidden-');
        expect(file.text).not.toContain(`${a.sentinel} 1`);
      } finally {
        await setUserRoles(db, actor, demoted, [ids.full]);
      }

      const leaver = a.people.leaver;
      const id = await ask(a, 'leaver', format);
      const [membership] = await withConn('migrator', 'platform', (c) =>
        c.query<{ row: string }>(
          `delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid
           returning row_to_json(member)::text as row`,
          [a.tenantId, leaver.id],
        ),
      );
      expect(membership).toBeDefined();
      try {
        const files = await filesOf(a);
        const pdfs = readFakePdfs().length;
        expect(await runA(format)).toEqual(['done']);
        const row = await outputOf(a, id);
        expect(row).toMatchObject({ state: 'failed', error: 'print_member_missing' });
        expect(await filesOf(a)).toEqual(files);
        expect(readFakePdfs()).toHaveLength(pdfs);
      } finally {
        // Back for the other format.
        await withConn('migrator', 'platform', (c) =>
          c.query(
            `insert into auth.member
             select * from json_populate_record(null::auth.member, $1::text::json)`,
            [membership?.row],
          ),
        );
      }
    },
    120_000,
  );

  it.each(FORMATS)(
    'TS9C case 5: a person who reads every record but may export only some gets those alone, in rows and figures, through the copy (%s)',
    async (format) => {
      // Control: they read every record of A.
      const listed = await app.as(a.people.exporter.session, a.host).call('records.list', {
        typeId: ids.type,
      });
      expect(listed.status, JSON.stringify(listed.data)).toBe(200);
      const { rows } = listed.data as { rows: { id: string }[] };
      expect(rows.map((row) => row.id).sort()).toEqual([...a.records].sort());

      withoutCopy();
      const plain = await fileOf('exporter', format);
      withCopy();
      expect(await reportingState('main')).toMatchObject({ usable: true });
      // Control: a file of every record has the group and the rows that are asserted absent below.
      const all = await fileOf('owner', format);
      expect(all.text).toContain('closed');

      const file = await fileOf('exporter', format);
      expectButForTheLine(file, plain, format);
      for (let i = 0; i < RECORDS; i += 1) {
        const secret = `hidden-${a.sentinel}-${i}`;
        expect(all.text).toContain(secret);
        if (i % 2 === 0) expect(file.text).toContain(secret);
        else expect(file.text).not.toContain(secret);
      }
      expect(file.text).not.toContain('closed');
      expectNothingOfB(file.text);
    },
    120_000,
  );
});
