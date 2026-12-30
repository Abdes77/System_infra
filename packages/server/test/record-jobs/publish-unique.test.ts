// A unique field from the publish to the save that is refused (step T03S09; design part 03, D10):
// the real `config.published` of the configuration store, the jobs as `registerServerJobs()`
// defines them (the published schema through `defaultSchemaOf`), and the two procedures a
// builder has. The tenant is on the CRM template; the deal gets a text field of its own.
import type { ConfigObject } from '@erp/config';
import { applyDraftOps, getDraft, publish } from '@erp/config/server';
import { withConn } from '@erp/db/testing';
import { configureJobs } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import { FIELDS_RECONCILE_JOB, UNIQUE_BUILD_JOB } from '../../src/jobs/record-jobs.ts';
import { testApp } from '../../src/testing.ts';
import {
  answer,
  crmWorkspace,
  DEAL,
  NAME,
  objectOf,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  resetJobs();
  configureJobs({});
});

const CODE = '0190f300-0000-7000-8000-000000007101';
const body = (unique: boolean) => ({
  typeId: DEAL,
  type: 'text',
  name: { en: 'Code' },
  order: 900,
  unique,
});
/** The CRM template's own unique field: the product's code (step T15IS01a). */
const PRODUCT = objectOf('record_type', 'product').id;
const PRODUCT_CODE = objectOf('field', 'code', PRODUCT).id;
const actor = { userId: null, staffId: null, requestId: 'publish-unique-test' };

interface Status {
  fields: { fieldId: string; state: string; duplicates: number; sample: string[] }[];
}
interface Failure {
  code: string;
  data?: { issues?: { path: string; code: string }[] };
}

const app = testApp();
let ws: Workspace;
const call = <T>(path: string, input: unknown) =>
  answer<T>(app.as(ws.members.admin.session, ws.host).call(path, input));
const create = (name: string, code: string) =>
  call<{ id: string } & Failure>('records.create', {
    typeId: DEAL,
    values: { [NAME]: name, [STAGE]: 'lead', [CODE]: code },
  });
const statusOf = async () =>
  (await call<Status>('records.uniqueStatus', { typeId: DEAL })).data.fields.find(
    (f) => f.fieldId === CODE,
  );
const keys = async () =>
  (
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const rows = await c.query<{ n: number }>(
        `select count(*)::int as n from tenant.record_unique_keys where field_id = $1::uuid`,
        [CODE],
      );
      await c.query('commit');
      return rows;
    })
  )[0]?.n;
const run = () => runJobsUntilIdle({ tenantIds: [ws.tenantId] });
/** Publishes the field with `unique` set as given, through the draft as a builder does. */
async function publishUnique(unique: boolean): Promise<void> {
  const draft = await getDraft(ws.db);
  if (!draft) throw new Error('the workspace has no configuration');
  const changed = await applyDraftOps(ws.db, actor, {
    expectedRev: draft.rev,
    ops: [{ op: 'update', id: CODE, body: body(unique) }],
  });
  await publish(ws.db, actor, { baseVersion: changed.baseVersion, expectedRev: changed.rev });
}

describe('a unique field, from the publish to the save', () => {
  beforeAll(async () => {
    resetJobs();
    registerServerJobs();
    ws = await crmWorkspace('standard', [
      { id: CODE, kind: 'field', key: 'x_code', rev: 1, body: body(true) } as ConfigObject,
    ]);
  }, 60_000);
  afterAll(async () => {
    await closeJobsHarness();
    resetJobs();
  }, 30_000);

  it('the first version of a tenant starts the check, and the mark is enforced once it is active', async () => {
    expect((await create('First', 'a')).status).toBe(200);
    expect((await create('Second', 'b')).status).toBe(200);
    expect(await statusOf()).toMatchObject({ state: 'none' });
    const ran = await run();
    expect(ran.filter((r) => r.job === FIELDS_RECONCILE_JOB).map((r) => r.outcome)).toEqual([
      'done',
    ]);
    // One build for the deal's code and one for the product's.
    expect(ran.filter((r) => r.job === UNIQUE_BUILD_JOB).map((r) => r.outcome)).toEqual([
      'done',
      'done',
    ]);
    expect((await call<Status>('records.uniqueStatus', { typeId: PRODUCT })).data.fields).toEqual([
      { fieldId: PRODUCT_CODE, state: 'active', duplicates: 0, sample: [] },
    ]);
    expect(await statusOf()).toEqual({ fieldId: CODE, state: 'active', duplicates: 0, sample: [] });
    expect(await keys()).toBe(2);
    const refused = await create('Third', 'A');
    expect(refused.status, JSON.stringify(refused.data)).toBe(422);
    expect(refused.data.data?.issues).toEqual([{ path: CODE, code: 'not_unique' }]);
  }, 60_000);

  it('a publish that removes the mark ends the enforcement and deletes the keys', async () => {
    await publishUnique(false);
    await run();
    expect(await statusOf()).toBeUndefined();
    expect(await keys()).toBe(0);
    expect((await create('Third', 'A')).status).toBe(200);
  }, 60_000);

  it('a publish that marks a field with duplicates ends failed; a recheck after the repair ends active', async () => {
    await publishUnique(true);
    await run();
    const failed = await statusOf();
    expect(failed).toMatchObject({ state: 'failed', duplicates: 1 });
    expect(failed?.sample).toHaveLength(2);
    expect(await keys()).toBe(0);
    // Nothing is enforced while it failed: the repair is an ordinary save.
    const [first] = failed?.sample ?? [];
    const got = await call<{ version: number }>('records.get', { typeId: DEAL, id: first });
    const repaired = await call('records.update', {
      typeId: DEAL,
      id: first,
      expectedVersion: got.data.version,
      values: { [CODE]: 'c' },
    });
    expect(repaired.status, JSON.stringify(repaired.data)).toBe(200);
    const again = await call<{ state: string }>('records.uniqueRecheck', { fieldId: CODE });
    expect(again.data).toEqual({ state: 'building' });
    expect(await statusOf()).toMatchObject({ state: 'building', duplicates: 0, sample: [] });
    await run();
    expect(await statusOf()).toEqual({ fieldId: CODE, state: 'active', duplicates: 0, sample: [] });
    expect(await keys()).toBe(3);
  }, 60_000);
});
