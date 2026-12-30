// CSV and the field type `legalEntity` (step T14FS04, design part 14, 4.5). The export writes a
// company's code, the import takes a code or an id of the workspace's own companies. The import in
// the request, its dry run and the job `records.import` read a cell the same way; a cell of a field
// the importer may not write is ignored unread. The workspace `ws` has a default company, `bare`
// has no company at all.
import type { ConfigObject } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { closeConnections, grantTenantFeature, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { testRecordTable } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { parseCsv } from '../../src/procedures/csv.ts';
import { testApp } from '../../src/testing.ts';
import {
  answer,
  COMPANY,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  objectOf,
  PROBABILITY,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** On `deal`: an optional and a required company. On `company`: a required one with a formula. */
const OPTIONAL = newId();
const REQUIRED = newId();
const FORMULA = newId();
const CONTACT = objectOf('record_type', 'contact').id;
const READONLY_ROLE = newId();
const HIDDEN_ROLE = newId();
/** On `contact`: a person the caller sends, and an optional entity whose default formula reads it. */
const PICKED = newId();
const FROM_PICKED = newId();
/** Holds a `required` field of another type (the name of a deal) that it may not see. */
const NAMELESS_ROLE = newId();

const field = (id: string, key: string, typeId: string, body: object): ConfigObject =>
  ({
    id,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId, name: { en: key }, order: 200, type: 'legalEntity', ...body },
  }) as ConfigObject;
const lockingRole = (id: string, key: string, mode: 'readonly' | 'hidden'): ConfigObject => {
  const all = { read: { allow: true }, create: { allow: true }, update: { allow: true } };
  return {
    id,
    kind: 'role',
    key,
    rev: 1,
    body: {
      name: { en: key },
      grants: {},
      rules: {
        [DEAL]: { ...all, fields: { [OPTIONAL]: mode, [REQUIRED]: mode } },
        [COMPANY]: { ...all, fields: { [FORMULA]: mode } },
      },
    },
  } as ConfigObject;
};
const extra: ConfigObject[] = [
  field(OPTIONAL, 'x_company', DEAL, {}),
  field(REQUIRED, 'x_billing', DEAL, { required: true }),
  field(FORMULA, 'x_issuer', COMPANY, {
    required: true,
    defaultValue: { formula: 'CURRENT_USER()' },
  }),
  lockingRole(READONLY_ROLE, 'x_company_ro', 'readonly'),
  lockingRole(HIDDEN_ROLE, 'x_company_hidden', 'hidden'),
  field(PICKED, 'x_picked', CONTACT, { type: 'user' }),
  field(FROM_PICKED, 'x_from_picked', CONTACT, { defaultValue: { formula: 'x_picked' } }),
  {
    id: NAMELESS_ROLE,
    kind: 'role',
    key: 'x_nameless',
    rev: 1,
    body: {
      name: { en: 'Nameless' },
      grants: {},
      rules: {
        [DEAL]: {
          read: { allow: true },
          create: { allow: true },
          update: { allow: true },
          fields: { [NAME]: 'hidden' },
        },
      },
    },
  } as ConfigObject,
];

interface Row {
  id: string;
  version: number;
  values: Record<string, unknown>;
}
interface ImportError {
  row: number;
  field: string | null;
  message: string;
}
interface Report {
  rows: number;
  created: number;
  updated: number;
  failed: number;
  errors: ImportError[];
}
interface Space {
  ws: Workspace;
  admin: Member;
  /** The company columns are read-only, and hidden, for these two. */
  readonly: Member;
  hidden: Member;
  /** The name of a deal, `required`, is hidden for this one. */
  nameless: Member;
}

const app = testApp({ usage: async () => {} });
let main: Space;
let bare: Space;
/** The companies of `main`: its default (`MAIN`), a second one and an archived one. */
let head = '';
let south = '';
let old = '';
/** A deal of `main` that holds the archived company in both fields. */
let holdsOld = '';

const call = <T>(s: Space, m: Member, path: string, input: unknown) =>
  answer<T>(app.as(m.session, s.ws.host).call(path, input));
const ok = async <T>(s: Space, m: Member, path: string, input: unknown): Promise<T> => {
  const res = await call<T>(s, m, path, input);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};

async function space(): Promise<Space> {
  const ws = await crmWorkspace('standard', extra);
  await grantTenantFeature(ws.tenantId, 'records.csv');
  await grantTenantFeature(ws.tenantId, 'money.entities');
  const actor = { userId: null, staffId: null, requestId: 'csv-legal-entity-seed' };
  await setUserRoles(ws.db, actor, ws.members.sales.userId, [READONLY_ROLE]);
  await setUserRoles(ws.db, actor, ws.members.viewer.userId, [HIDDEN_ROLE]);
  await setUserRoles(ws.db, actor, ws.members.limited.userId, [NAMELESS_ROLE]);
  resetLoaderCaches();
  const { admin, sales, viewer, limited } = ws.members;
  return { ws, admin, readonly: sales, hidden: viewer, nameless: limited };
}

const makeCompany = async (code: string): Promise<string> =>
  (
    await ok<{ id: string }>(main, main.admin, 'money.entities.create', {
      code,
      name: `Company ${code}`,
      baseCurrency: 'EUR',
    })
  ).id;
const archive = (id: string) =>
  ok(main, main.admin, 'money.entities.setArchived', { id, archived: true });

const csvOf = (rows: string[][]) => `${rows.map((r) => r.join(',')).join('\r\n')}\r\n`;
const HEADER = ['id', 'name', 'stage', 'x_company', 'x_billing'];
const deal = (id: string, company: string, billing: string) => [
  id,
  `Deal ${id}`,
  'lead',
  company,
  billing,
];
const get = (s: Space, id: string, typeId = DEAL) =>
  ok<Row>(s, s.admin, 'records.get', { typeId, id });
/** Whether there is such a record: `records.get` answers `null` for none. */
const exists = async (s: Space, id: string, typeId = DEAL) =>
  (await ok<Row | null>(s, s.admin, 'records.get', { typeId, id })) !== null;
const companiesOf = async (s: Space, id: string) => {
  const { values } = await get(s, id);
  return [values[OPTIONAL] ?? null, values[REQUIRED] ?? null];
};
const create = async (values: Record<string, unknown>) =>
  (
    await ok<Row>(main, main.admin, 'records.create', {
      typeId: DEAL,
      values: { [NAME]: 'Seeded', [STAGE]: 'lead', ...values },
    })
  ).id;

/**
 * The dry run of an import and then the real one: the dry run must have answered what the real
 * run does. Answers the real run's report.
 */
async function imported(
  s: Space,
  m: Member,
  csv: string,
  mode: 'create' | 'upsert' = 'create',
  typeId = DEAL,
): Promise<Report> {
  const run = (dryRun: boolean) =>
    ok<Report>(s, m, 'records.importCsv', { typeId, mode, dryRun, csv });
  const dry = await run(true);
  const real = await run(false);
  const outcome = ({ created, updated, failed, errors }: Report) => ({
    created,
    updated,
    failed,
    errors,
  });
  expect(outcome(dry), 'the dry run against the real run').toEqual(outcome(real));
  return real;
}

/** `[row, field, message]` of each error. */
const errorsOf = (report: { errors: ImportError[] }) =>
  report.errors.map((e) => [e.row, e.field, e.message]);

const exported = async (s: Space, m: Member): Promise<string[][]> =>
  parseCsv((await ok<{ csv: string }>(s, m, 'records.exportCsv', { typeId: DEAL })).csv);
const cellsOf = (table: string[][], id: string) => {
  const header = table[0] ?? [];
  const row = table.find((r) => r[0] === id) ?? [];
  return [row[header.indexOf('x_company')], row[header.indexOf('x_billing')]];
};

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  main = await space();
  bare = await space();
  head = await makeCompany('MAIN');
  south = await makeCompany('SOUTH');
  old = await makeCompany('OLD');
  holdsOld = await create({ [OPTIONAL]: old, [REQUIRED]: old });
  await archive(old);
}, 180_000);

afterAll(async () => {
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (conn) => {
    for (const s of [main, bare]) {
      await conn.query('delete from jobs.failures where tenant_id = $1::uuid', [s.ws.tenantId]);
      await conn.query('delete from jobs.due where tenant_id = $1::uuid', [s.ws.tenantId]);
    }
  });
  resetJobs();
}, 30_000);

describe('the CSV export of a legalEntity column', () => {
  it('writes the code, of an archived company too, and an empty cell for no company', async () => {
    const live = await create({ [OPTIONAL]: south });
    const empty = await create({});
    const table = await exported(main, main.admin);
    expect(cellsOf(table, live)).toEqual(['SOUTH', 'MAIN']);
    expect(cellsOf(table, holdsOld)).toEqual(['OLD', 'OLD']);
    expect(cellsOf(table, empty)).toEqual(['', 'MAIN']);
    // A hidden field has no column, so no code of it is read.
    const hidden = await exported(main, main.hidden);
    expect(hidden[0]).not.toContain('x_company');
    expect(hidden[0]).not.toContain('x_billing');
    expect(JSON.stringify(hidden)).not.toContain('SOUTH');
  });

  it('keeps an id that names no company of the tenant', async () => {
    const id = await create({});
    const unknown = newId();
    // The store never writes such a value; it is put into the row directly.
    await withConn('admin', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [main.ws.tenantId]);
      await c.query(
        `update ${testRecordTable()} set data = data || jsonb_build_object($2::text, $3::text)
          where id = $1::uuid`,
        [id, OPTIONAL, unknown],
      );
      await c.query('commit');
    });
    expect(cellsOf(await exported(main, main.admin), id)).toEqual([unknown, 'MAIN']);
  });

  it('round trips: an upsert of the exported rows changes nothing', async () => {
    const ids = [await create({ [OPTIONAL]: south }), await create({}), holdsOld];
    const table = await exported(main, main.admin);
    const rows = table.filter((r, at) => at === 0 || ids.includes(r[0] as string));
    // An update counts a new version whatever it holds: the values are what must not change.
    const valuesOf = () => Promise.all(ids.map(async (id) => (await get(main, id)).values));
    const before = await valuesOf();
    const report = await imported(main, main.admin, csvOf(rows), 'upsert');
    expect(report).toMatchObject({ rows: 3, created: 0, updated: 3, failed: 0, errors: [] });
    expect(await valuesOf()).toEqual(before);
    expect(await exported(main, main.admin)).toEqual(table);
  });
});

describe('the CSV import of a legalEntity cell', () => {
  it('takes a code or an id in any case, trimmed', async () => {
    const ids = [newId(), newId(), newId(), newId()];
    const report = await imported(
      main,
      main.admin,
      csvOf([
        HEADER,
        deal(ids[0] as string, 'SOUTH', 'MAIN'),
        deal(ids[1] as string, ' south ', 'main'),
        deal(ids[2] as string, south, head),
        deal(ids[3] as string, south.toUpperCase(), ` ${head.toUpperCase()} `),
      ]),
    );
    expect(report).toMatchObject({ rows: 4, created: 4, failed: 0, errors: [] });
    for (const id of ids) expect(await companiesOf(main, id)).toEqual([south, head]);
  });

  it('refuses what names no company, with the other errors of the row, and writes nothing', async () => {
    const [code, id, both] = [newId(), newId(), newId()];
    const report = await imported(
      main,
      main.admin,
      csvOf([
        [...HEADER, 'probability'],
        [...deal(code, 'NOPE', 'MAIN'), '10'],
        [...deal(id, newId(), 'MAIN'), '10'],
        [...deal(both, 'Company SOUTH', newId()), 'many'],
      ]),
    );
    expect(report).toMatchObject({ rows: 3, created: 0, failed: 3 });
    expect(errorsOf(report)).toEqual([
      [2, 'x_company', 'unknown_entity'],
      [3, 'x_company', 'unknown_entity'],
      [4, 'probability', 'invalid_type'],
      [4, 'x_company', 'unknown_entity'],
      [4, 'x_billing', 'unknown_entity'],
    ]);
    for (const row of [code, id, both]) expect(await exists(main, row)).toBe(false);
  });

  it('changes a record in upsert, and leaves it when a cell is refused', async () => {
    const id = await create({ [OPTIONAL]: head });
    const refused = await imported(
      main,
      main.admin,
      csvOf([HEADER, deal(id, 'NOPE', 'SOUTH')]),
      'upsert',
    );
    expect(refused).toMatchObject({ updated: 0, failed: 1 });
    expect(errorsOf(refused)).toEqual([[2, 'x_company', 'unknown_entity']]);
    expect(await companiesOf(main, id)).toEqual([head, head]);
    const report = await imported(
      main,
      main.admin,
      csvOf([HEADER, deal(id, 'south', south)]),
      'upsert',
    );
    expect(report).toMatchObject({ updated: 1, failed: 0 });
    expect(await companiesOf(main, id)).toEqual([south, south]);
  });

  it('keeps an archived company where the record holds it, and refuses to set it newly', async () => {
    const fresh = newId();
    const made = await imported(main, main.admin, csvOf([HEADER, deal(fresh, 'old', 'MAIN')]));
    expect(made).toMatchObject({ created: 0, failed: 1 });
    expect(errorsOf(made)).toEqual([[2, 'x_company', 'archived_entity']]);
    expect(await exists(main, fresh)).toBe(false);

    const other = await create({ [OPTIONAL]: south });
    const report = await imported(
      main,
      main.admin,
      csvOf([HEADER, deal(holdsOld, 'OLD', old), deal(other, 'SOUTH', 'OLD')]),
      'upsert',
    );
    expect(report).toMatchObject({ updated: 1, failed: 1 });
    expect(errorsOf(report)).toEqual([[3, 'x_billing', 'archived_entity']]);
    expect(await companiesOf(main, holdsOld)).toEqual([old, old]);
    expect(await companiesOf(main, other)).toEqual([south, head]);
  });

  it('reads a blank cell as no value: filled or empty on create, cleared or required on update', async () => {
    const id = newId();
    const made = await imported(main, main.admin, csvOf([HEADER, deal(id, '  ', '')]));
    expect(made).toMatchObject({ created: 1, failed: 0 });
    expect(await companiesOf(main, id)).toEqual([null, head]);

    const set = await create({ [OPTIONAL]: south, [REQUIRED]: south });
    const cleared = await imported(
      main,
      main.admin,
      csvOf([HEADER, deal(set, '', 'SOUTH')]),
      'upsert',
    );
    expect(cleared).toMatchObject({ updated: 1, failed: 0 });
    expect(await companiesOf(main, set)).toEqual([null, south]);
    const refused = await imported(main, main.admin, csvOf([HEADER, deal(set, '', '')]), 'upsert');
    expect(refused).toMatchObject({ updated: 0, failed: 1 });
    expect(errorsOf(refused)).toEqual([[2, 'x_billing', 'required']]);
    expect(await companiesOf(main, set)).toEqual([null, south]);
  });

  it('fills the required company of a new record when the file has no column', async () => {
    const id = newId();
    const report = await imported(
      main,
      main.admin,
      csvOf([
        ['id', 'name', 'stage'],
        [id, 'No column', 'lead'],
      ]),
    );
    expect(report).toMatchObject({ created: 1, failed: 0 });
    expect(await companiesOf(main, id)).toEqual([null, head]);
  });

  it('ignores the cells of a read-only field, whatever they hold', async () => {
    const ids = [newId(), newId(), newId()];
    const made = await imported(
      main,
      main.readonly,
      csvOf([
        HEADER,
        deal(ids[0] as string, 'NOPE', newId()),
        deal(ids[1] as string, 'SOUTH', 'OLD'),
        deal(ids[2] as string, '', ''),
      ]),
    );
    expect(made).toMatchObject({ created: 3, failed: 0, errors: [] });
    for (const id of ids) expect(await companiesOf(main, id)).toEqual([null, head]);

    const set = await create({ [OPTIONAL]: south, [REQUIRED]: south });
    for (const cell of ['NOPE', '', 'OLD']) {
      const report = await imported(
        main,
        main.readonly,
        csvOf([HEADER, deal(set, cell, cell)]),
        'upsert',
      );
      expect(report).toMatchObject({ updated: 1, failed: 0, errors: [] });
      expect(await companiesOf(main, set)).toEqual([south, south]);
    }
  });

  it('refuses the column of a hidden field as unknown, and fills without it', async () => {
    const id = newId();
    const refused = await imported(main, main.hidden, csvOf([HEADER, deal(id, 'SOUTH', 'MAIN')]));
    expect(refused).toMatchObject({ created: 0, failed: 1 });
    expect(errorsOf(refused)).toEqual([
      [1, 'x_company', 'unknown_column'],
      [1, 'x_billing', 'unknown_column'],
    ]);
    const report = await imported(
      main,
      main.hidden,
      csvOf([
        ['id', 'name', 'stage'],
        [id, 'Hidden', 'lead'],
      ]),
    );
    expect(report).toMatchObject({ created: 1, failed: 0, errors: [] });
    expect(await companiesOf(main, id)).toEqual([null, head]);
  });

  it('refuses a locked required company with a default formula, without naming it', async () => {
    for (const m of [main.readonly, main.hidden]) {
      const id = newId();
      const report = await imported(
        main,
        m,
        csvOf([
          ['id', 'name'],
          [id, 'With formula'],
        ]),
        'create',
        COMPANY,
      );
      expect(report).toMatchObject({ created: 0, failed: 1 });
      expect(errorsOf(report)).toEqual([[2, null, 'forbidden']]);
      expect(await exists(main, id, COMPANY)).toBe(false);
    }
  });

  it('refuses a row whose hidden required field of another type cannot be given, without naming it', async () => {
    const id = newId();
    const csv = csvOf([
      ['id', 'stage', 'x_billing'],
      [id, 'lead', 'MAIN'],
    ]);
    const report = await imported(main, main.nameless, csv);
    expect(report).toMatchObject({ created: 0, failed: 1 });
    expect(errorsOf(report)).toEqual([[2, null, 'forbidden']]);
    expect(await exists(main, id)).toBe(false);
    // The control: whoever sees the field is told that it is required.
    expect(errorsOf(await imported(main, main.admin, csv))).toEqual([[2, 'name', 'required']]);
  });

  it('checks the result of a default formula in the dry run as the store does', async () => {
    // `x_issuer` gets the importer's own id, which is no company.
    const issuer = newId();
    const made = await imported(
      main,
      main.admin,
      csvOf([
        ['id', 'name'],
        [issuer, 'With formula'],
      ]),
      'create',
      COMPANY,
    );
    expect(errorsOf(made)).toEqual([[2, 'x_issuer', 'unknown_entity']]);
    expect(await exists(main, issuer, COMPANY)).toBe(false);
    // `x_from_picked` gets what the row says for `x_picked`; a column of its own wins over it.
    const [live, archived, unknown, empty] = [newId(), newId(), newId(), newId()];
    const contacts = [
      [live, 'Live', south],
      [archived, 'Archived', old],
      [unknown, 'Unknown', newId()],
      [empty, 'Empty', ''],
    ];
    const report = await imported(
      main,
      main.admin,
      csvOf([['id', 'last_name', 'x_picked'], ...contacts]),
      'create',
      CONTACT,
    );
    expect(report).toMatchObject({ created: 2, failed: 2 });
    expect(errorsOf(report)).toEqual([
      [3, 'x_from_picked', 'archived_entity'],
      [4, 'x_from_picked', 'unknown_entity'],
    ]);
    expect((await get(main, live, CONTACT)).values[FROM_PICKED]).toBe(south);
    expect((await get(main, empty, CONTACT)).values).not.toHaveProperty(FROM_PICKED);
    const own = newId();
    const sent = await imported(
      main,
      main.admin,
      csvOf([
        ['id', 'last_name', 'x_picked', 'x_from_picked'],
        [own, 'Sent', old, 'main'],
      ]),
      'create',
      CONTACT,
    );
    expect(sent).toMatchObject({ created: 1, failed: 0 });
    expect((await get(main, own, CONTACT)).values[FROM_PICKED]).toBe(head);
  });

  it('without a default company: an open field is required, a locked one forbidden', async () => {
    const [blank, absent] = [newId(), newId()];
    const open = await imported(bare, bare.admin, csvOf([HEADER, deal(blank, '', '')]));
    expect(errorsOf(open)).toEqual([[2, 'x_billing', 'required']]);
    const without = csvOf([
      ['id', 'name', 'stage'],
      [absent, 'No column', 'lead'],
    ]);
    expect(errorsOf(await imported(bare, bare.admin, without))).toEqual([
      [2, 'x_billing', 'required'],
    ]);
    // The companies of `main` are none here.
    const foreign = await imported(bare, bare.admin, csvOf([HEADER, deal(blank, 'SOUTH', head)]));
    expect(errorsOf(foreign)).toEqual([
      [2, 'x_company', 'unknown_entity'],
      [2, 'x_billing', 'unknown_entity'],
    ]);
    for (const [m, csv] of [
      [bare.readonly, csvOf([HEADER, deal(blank, '', '')])],
      [bare.readonly, csvOf([HEADER, deal(blank, 'NOPE', 'SOUTH')])],
      [bare.readonly, without],
      [bare.hidden, without],
    ] as const) {
      const report = await imported(bare, m, csv);
      expect(report).toMatchObject({ created: 0, failed: 1 });
      expect(errorsOf(report)).toEqual([[2, null, 'forbidden']]);
    }
    for (const row of [blank, absent]) expect(await exists(bare, row)).toBe(false);
  });
});

describe('the job records.import and a legalEntity column', () => {
  const run = async (m: Member, csv: string, mode: 'create' | 'upsert') => {
    const { importId } = await ok<{ importId: string }>(main, m, 'records.importStart', {
      typeId: DEAL,
      mode,
      csv,
    });
    await runJobsUntilIdle({ tenantIds: [main.ws.tenantId] });
    return ok<Report & { status: string }>(main, m, 'records.importStatus', { importId });
  };

  // The first run also takes the events of every record the cases above wrote, and opens the queue:
  // here, not in the time of the first case.
  beforeAll(async () => {
    await runJobsUntilIdle({ tenantIds: [main.ws.tenantId] });
  }, 60_000);

  it('reads the cells as the import in the request does', async () => {
    const [code, id, unknown, blank, archived] = [newId(), newId(), newId(), newId(), newId()];
    const set = await create({ [OPTIONAL]: south });
    const status = await run(
      main.admin,
      csvOf([
        [...HEADER, 'probability'],
        [...deal(code, ' south ', 'main'), '10'],
        [...deal(id, south.toUpperCase(), head), '10'],
        [...deal(unknown, 'NOPE', newId()), 'many'],
        [...deal(blank, '', ''), ''],
        [...deal(archived, 'OLD', 'MAIN'), ''],
        [...deal(set, 'MAIN', 'SOUTH'), ''],
      ]),
      'upsert',
    );
    expect(status).toMatchObject({ status: 'done', created: 3, updated: 1, failed: 2 });
    expect(errorsOf(status)).toEqual([
      [4, 'probability', 'invalid_type'],
      [4, 'x_company', 'unknown_entity'],
      [4, 'x_billing', 'unknown_entity'],
      [6, 'x_company', 'archived_entity'],
    ]);
    expect(await companiesOf(main, code)).toEqual([south, head]);
    expect(await companiesOf(main, id)).toEqual([south, head]);
    expect(await companiesOf(main, blank)).toEqual([null, head]);
    expect(await companiesOf(main, set)).toEqual([head, south]);
    expect((await get(main, code)).values[PROBABILITY]).toBe(10);
    for (const row of [unknown, archived]) expect(await exists(main, row)).toBe(false);
  });

  it('ignores the cells of a field the importer may not write', async () => {
    const fresh = newId();
    const set = await create({ [OPTIONAL]: south, [REQUIRED]: south });
    const status = await run(
      main.readonly,
      csvOf([HEADER, deal(fresh, 'NOPE', newId()), deal(set, 'MAIN', '')]),
      'upsert',
    );
    expect(status).toMatchObject({ status: 'done', created: 1, updated: 1, failed: 0, errors: [] });
    expect(await companiesOf(main, fresh)).toEqual([null, head]);
    expect(await companiesOf(main, set)).toEqual([south, south]);
  });
});
