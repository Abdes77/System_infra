// An import that matches by a field and a `legalEntity` column (T14F with T09F; design part 14, 4.5,
// and part 09, 2.44): the cells are ids before a row is compared, a company is no match field, and a
// run that starts over judges a row that a later row of its match value has overtaken as the store
// would. A crash is played without a mock: the later row is written with its stored command id, as
// the crashed run did, and the job then runs from the start.
import type { ConfigObject } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import { commitChange, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { grantTenantFeature, withConn } from '@erp/db/testing';
import { jobEvent } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type PreparedImport, prepareImport, writeImport } from '../../src/imports/start.ts';
import { RECORDS_IMPORT_JOB, registerRecordsImportJob } from '../../src/jobs/records-import.ts';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, type Member, type Workspace } from '../procedures/support.ts';

const THING = newId();
const CODE = newId();
const SELLER = newId();
const BILLED = newId();
const FULL = newId();
const LOCKED = newId();

const yes = { allow: true };
const object = (id: string, kind: string, key: string, body: Record<string, unknown>) =>
  ({ id, kind, key, rev: 1, body: { name: { en: key }, ...body } }) as ConfigObject;
const field = (id: string, key: string, body: Record<string, unknown>) =>
  object(id, 'field', key, { typeId: THING, order: 1, ...body });
const role = (id: string, key: string, fields: Record<string, string>) =>
  object(id, 'role', key, {
    grants: {},
    rules: { [THING]: { read: yes, create: yes, update: yes, delete: yes, fields } },
  });
const objects = [
  object(THING, 'record_type', 'x_thing', {
    pluralName: { en: 'x_thing' },
    storage: 'json',
    labelFieldId: CODE,
  }),
  field(CODE, 'x_code', { type: 'text', indexed: true }),
  field(SELLER, 'x_seller', { type: 'legalEntity', indexed: true }),
  field(BILLED, 'x_billed', { type: 'legalEntity', required: true }),
  role(FULL, 'x_full', {}),
  role(LOCKED, 'x_locked', { [BILLED]: 'readonly' }),
];

const actor = { userId: null, staffId: null, requestId: 'match-legal-entity-test' };
const app = testApp();
let ws: Workspace;
let other: Workspace;
/** May write both company fields; `locked` may not write `x_billed`. */
let full: Member;
let locked: Member;
/** Companies of `ws`: the default, a second one, one archived after `seedOld`; and one of `other`. */
let main = '';
let south = '';
let old = '';
let foreign = '';
/** Records made while OLD was live that hold it. */
const HOLDS_OLD = ['kept', 'whole-turn', 'crash-turn'];

async function company(of: Workspace, code: string): Promise<string> {
  const res = await answer<{ id: string }>(
    app.as(of.members.admin.session, of.host).call('money.entities.create', {
      code,
      name: `Company ${code}`,
      baseCurrency: 'EUR',
    }),
  );
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data.id;
}

async function rightsOf(m: Member) {
  const found = await recipientAccess(ws.db, ws.tenantId, m.userId, actor.requestId);
  if (!found) throw new Error('the member has no access');
  const { store, access } = found;
  return { store, schema: access.schema, policy: access.policy };
}

const HEADER = ['x_code', 'x_seller', 'x_billed'];
const prepare = async (m: Member, body: string[][], matchFieldId = CODE) =>
  prepareImport(
    await rightsOf(m),
    {},
    {
      typeId: THING,
      mode: 'upsert',
      header: HEADER,
      body,
      matchFieldId,
    },
  );
/** Stores the import and queues its job, in one commit, as server code does. */
async function queue(m: Member, prepared: PreparedImport): Promise<string> {
  const importId = newId();
  await commitChange(ws.db, {
    actor,
    action: 'import.start',
    object: { kind: 'import', id: importId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => writeImport(tx, prepared, { importId, createdBy: m.userId }),
    audit: () => ({ importId }),
    events: () => [jobEvent(RECORDS_IMPORT_JOB, { importId })],
  });
  return importId;
}
interface State {
  status: string;
  created: number;
  updated: number;
  failed: number;
  errors: { row: number; field: string | null; message: string }[];
}
/** Runs the queued job to its end and answers what the import says then. */
async function finish(importId: string) {
  await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
  const [row] = await ws.db.read((tx) =>
    tx.query<State>(
      `select status, created, updated, failed, errors from tenant.imports
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, importId],
    ),
  );
  if (!row) throw new Error('no such import');
  const { status, created, updated, failed, errors } = row;
  return {
    status,
    created,
    updated,
    failed,
    errors: errors.map((e) => [e.row, e.field, e.message]),
  };
}
const run = async (m: Member, body: string[][]) => finish(await queue(m, await prepare(m, body)));
/** The command id the import stored for its data row `at`. */
async function commandOf(importId: string, at: number): Promise<string> {
  const [row] = await ws.db.read((tx) =>
    tx.query<{ id: string }>(
      `select lines->$3::int->>'commandId' as id from tenant.import_chunks
        where tenant_id = $1::uuid and import_id = $2::uuid and seq = 0`,
      [tx.tenantId, importId, at],
    ),
  );
  if (!row) throw new Error('no such row');
  return row.id;
}

async function thing(code: string) {
  const { store } = await rightsOf(full);
  const { rows } = await store.list({
    typeId: THING,
    filter: { v: 1, root: { op: 'eq', left: { field: CODE }, right: { value: code } } },
  });
  expect(rows.length, code).toBeLessThan(2);
  return rows[0] ?? null;
}
const seen = async (code: string) => {
  const row = await thing(code);
  return row && [row.values[SELLER] ?? null, row.values[BILLED], row.version];
};

beforeAll(async () => {
  resetJobs();
  registerRecordsImportJob();
  ws = await crmWorkspace('standard', objects);
  other = await crmWorkspace('standard');
  for (const { tenantId } of [ws, other]) {
    await grantTenantFeature(tenantId, 'records.csv');
    await grantTenantFeature(tenantId, 'money.entities');
  }
  resetLoaderCaches();
  main = await company(ws, 'MAIN');
  south = await company(ws, 'SOUTH');
  old = await company(ws, 'OLD');
  foreign = await company(other, 'FOREIGN');
  full = ws.members.sales;
  locked = ws.members.viewer;
  await setUserRoles(ws.db, actor, full.userId, [FULL]);
  await setUserRoles(ws.db, actor, locked.userId, [LOCKED]);
  const { store } = await rightsOf(full);
  for (const code of HOLDS_OLD) {
    await store.create(THING, { values: { [CODE]: code, [SELLER]: old, [BILLED]: main } });
  }
  const archived = await app
    .as(ws.members.admin.session, ws.host)
    .call('money.entities.setArchived', { id: old, archived: true });
  expect(archived.status).toBe(200);
}, 180_000);

afterAll(async () => {
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (conn) => {
    for (const { tenantId } of [ws, other]) {
      await conn.query('delete from jobs.failures where tenant_id = $1::uuid', [tenantId]);
      await conn.query('delete from jobs.due where tenant_id = $1::uuid', [tenantId]);
    }
  });
  resetJobs();
}, 30_000);

describe('a matched row and its company cells', () => {
  it('compares the companies, not their codes: the same file again writes nothing', async () => {
    const body = [
      ['same-code', ' south ', 'MAIN'],
      ['same-id', south.toUpperCase(), main],
      ['kept', 'OLD', 'MAIN'],
    ];
    const first = await run(full, body);
    expect(first).toEqual({ status: 'done', created: 2, updated: 0, failed: 0, errors: [] });
    const again = await run(full, body);
    expect(again).toEqual({ status: 'done', created: 0, updated: 0, failed: 0, errors: [] });
    expect(await seen('same-code')).toEqual([south, main, 1]);
    expect(await seen('kept')).toEqual([old, main, 1]);
    const changed = await run(full, [['same-code', 'MAIN', main]]);
    expect(changed).toMatchObject({ updated: 1, failed: 0 });
    expect(await seen('same-code')).toEqual([main, main, 2]);
  });

  it("answers another tenant's company as one nobody has, and an archived one newly set", async () => {
    const cells = ['FOREIGN', foreign, 'NOBODY', newId(), 'OLD'];
    const state = await run(
      full,
      cells.map((cell, i) => [`refused-${i}`, cell, 'MAIN']),
    );
    expect(state).toEqual({
      status: 'done',
      created: 0,
      updated: 0,
      failed: 5,
      errors: [
        ...[2, 3, 4, 5].map((row) => [row, 'x_seller', 'unknown_entity']),
        [6, 'x_seller', 'archived_entity'],
      ],
    });
    expect(await thing('refused-1')).toBeNull();
  });

  it('is never found by a company: at the start and in the job', async () => {
    const body = [['by-company', 'SOUTH', 'MAIN']];
    const refused = await prepare(full, body, SELLER).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ValidationError);
    expect((refused as ValidationError).issues).toEqual([
      { path: 'matchFieldId', code: 'match_unusable' },
    ]);
    // One stored all the same ends with nothing written.
    const stored = { ...(await prepare(full, body)), matchFieldId: SELLER };
    expect(await finish(await queue(full, stored))).toEqual({
      status: 'failed',
      created: 0,
      updated: 0,
      failed: 1,
      errors: [[1, null, 'match_unusable']],
    });
    expect(await thing('by-company')).toBeNull();
  });
});

describe('a run that starts over after a later row of the same match value was written', () => {
  it('tells what one whole run tells: an archived company refused, and one the record held', async () => {
    // In a whole run the first row changes nothing (the record holds OLD) and the third is refused.
    const bodyOf = (p: string) => [
      [`${p}-turn`, 'OLD', 'MAIN'],
      [`${p}-turn`, 'SOUTH', 'MAIN'],
      [`${p}-new`, 'OLD', 'MAIN'],
      [`${p}-new`, 'SOUTH', 'MAIN'],
    ];
    const whole = await run(full, bodyOf('whole'));
    expect(whole).toEqual({
      status: 'done',
      created: 1,
      updated: 1,
      failed: 1,
      errors: [[4, 'x_seller', 'archived_entity']],
    });

    const id = await queue(full, await prepare(full, bodyOf('crash')));
    const { store } = await rightsOf(full);
    const turn = await thing('crash-turn');
    if (!turn) throw new Error('no record');
    await store.update(THING, turn.id, {
      expectedVersion: turn.version,
      values: { [CODE]: 'crash-turn', [SELLER]: south, [BILLED]: main },
      commandId: await commandOf(id, 1),
    });
    await store.create(THING, {
      values: { [CODE]: 'crash-new', [SELLER]: south, [BILLED]: main },
      commandId: await commandOf(id, 3),
    });
    expect(await finish(id)).toEqual(whole);
    expect(await seen('crash-turn')).toEqual([south, main, 2]);
    expect(await seen('crash-new')).toEqual([south, main, 1]);
  });

  it('knows the default company a create would give a field the importer may not write', async () => {
    // The later row's record is gone, so the first row is checked as a create.
    const id = await queue(
      locked,
      await prepare(locked, [
        ['gone', 'SOUTH', 'ignored'],
        ['gone', 'MAIN', 'ignored'],
      ]),
    );
    const { store } = await rightsOf(locked);
    const { id: written, version } = await store.create(THING, {
      values: { [CODE]: 'gone', [SELLER]: main },
      commandId: await commandOf(id, 1),
    });
    await store.remove(THING, written, { expectedVersion: version });
    expect(await finish(id)).toEqual({
      status: 'done',
      created: 1,
      updated: 0,
      failed: 0,
      errors: [],
    });
    expect(await thing('gone')).toBeNull();
  });

  it('knows it also for a file without a company column', async () => {
    const id = await queue(locked, {
      ...(await prepare(locked, [])),
      header: ['x_code'],
      body: [['bare'], ['bare']],
    });
    const { store } = await rightsOf(locked);
    const { id: written, version } = await store.create(THING, {
      values: { [CODE]: 'bare' },
      commandId: await commandOf(id, 1),
    });
    await store.remove(THING, written, { expectedVersion: version });
    expect(await finish(id)).toEqual({
      status: 'done',
      created: 1,
      updated: 0,
      failed: 0,
      errors: [],
    });
    expect(await thing('bare')).toBeNull();
  });
});
