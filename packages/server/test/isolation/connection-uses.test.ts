// Who uses a connection is answered for one workspace only (step TIMPDWS03): the uses of one
// tenant's connection asked in another are none, and one connection id planted in the rows,
// workflows and open runs of two tenants counts in each only what that tenant holds.
import { join } from 'node:path';
import { CONFIG_SCHEMA_VERSION, type ConfigDoc, type DraftOp, type Pin } from '@erp/config';
import { applyDraftOps, commitVersion, getDraft, publish } from '@erp/config/server';
import { commitChange, getTenantDb, type TenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { readTemplate, seedTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { connectionUses } from '../../src/connectors/index.ts';
import { seedTenant } from '../../src/testing.ts';
import { DEAL } from '../procedures/support.ts';

const actor = { userId: null, staffId: null, requestId: 'connection-uses-isolation' };
const unique = (p: string) => `${p}${Math.random().toString(36).slice(2, 8)}`;
const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };
let pin: Pin;

beforeAll(async () => {
  const seeded = await withConn('admin', 'platform', (conn) =>
    seedTemplate(conn, actor, join(templatesDir, 'crm')),
  );
  pin = { templateId: crm.id, version: seeded.version };
});

async function tenant(): Promise<TenantDb> {
  const seeded = await seedTenant({
    subdomain: unique('usesiso'),
    plan: 'standard',
    users: [`${unique('o')}@uses-iso.test`],
  });
  const db = getTenantDb(seeded.tenantId);
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [pin],
    doc: { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] },
  });
  return db;
}

const bodyOf = (connectionId: string) => {
  const id = newId();
  return {
    name: { en: 'Call it' },
    enabled: true,
    start: id,
    trigger: { kind: 'button', typeId: DEAL },
    runAs: { kind: 'trigger' },
    steps: [
      {
        id,
        type: 'callConnector',
        connectionId,
        operation: 'request',
        input: { method: { formula: '"GET"' }, path: { en: '/things' } },
      },
    ],
  };
};

/** Adds a workflow that names the connection to the open draft. */
async function draftWorkflow(db: TenantDb, workflowId: string, connectionId: string) {
  const view = await getDraft(db);
  return applyDraftOps(db, actor, {
    expectedRev: view?.rev ?? 0,
    ops: [
      {
        op: 'add',
        object: {
          id: workflowId,
          kind: 'workflow',
          key: unique('x_wf_'),
          body: bodyOf(connectionId),
        },
      } as DraftOp,
    ],
  });
}

/** The same, and publishes the draft. */
async function publishWorkflow(db: TenantDb, workflowId: string, connectionId: string) {
  const { baseVersion, rev } = await draftWorkflow(db, workflowId, connectionId);
  await publish(db, actor, { baseVersion, expectedRev: rev });
  expect((await getDraft(db))?.open).toBe(false);
}

function plant<T>(db: TenantDb, apply: (tx: TenantWriteTx) => Promise<T>): Promise<T> {
  return commitChange(db, {
    actor: { ...actor, requestId: newId() },
    action: 'usestest.plant',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [{ topic: 'usestest.noise', payload: {} }],
  });
}

const addChannel = (db: TenantDb, connectionId: string) =>
  plant(db, (tx) =>
    tx.query(
      `insert into tenant.inbox_channels (tenant_id, id, kind, name, external_id, connection_id)
       values ($1::uuid, $2::uuid, 'test', 'Channel', $3, $4::uuid)`,
      [tx.tenantId, newId(), unique('account-'), connectionId],
    ),
  );

const addPostChannel = (db: TenantDb, connectionId: string, status = 'active') =>
  plant(db, (tx) =>
    tx.query(
      `insert into tenant.post_channels
         (tenant_id, id, network, external_id, name, connection_id, status)
       values ($1::uuid, $2::uuid, 'facebook', $3, 'Page', $4::uuid, $5)`,
      [tx.tenantId, newId(), unique('page-'), connectionId, status],
    ),
  );

const addScheduleLink = (db: TenantDb, connectionId: string) =>
  plant(db, (tx) =>
    tx.query(
      `insert into tenant.schedule_calendly (tenant_id, connection_id, route_key, signing_box)
       values ($1::uuid, $2::uuid, $3, '{}'::jsonb)`,
      [tx.tenantId, connectionId, 'k'.repeat(43)],
    ),
  );

/** A waiting run of its own stored definition of the workflow. */
async function addRun(db: TenantDb, workflowId: string, connectionId: string, hash: string) {
  await plant(db, async (tx) => {
    await tx.query(
      `insert into tenant.workflow_definitions (tenant_id, workflow_id, hash, body)
       values ($1::uuid, $2::uuid, $3, $4::jsonb)`,
      [tx.tenantId, workflowId, hash, JSON.stringify(bodyOf(connectionId))],
    );
    await tx.query(
      `insert into tenant.workflow_runs
         (tenant_id, id, workflow_id, def_hash, config_version, trigger_kind, trigger_key,
          principal_kind, principal_role_id, status)
       values ($1::uuid, $2::uuid, $3::uuid, $4, 1, 'button', $5, 'role', $6::uuid, 'waiting')`,
      [tx.tenantId, newId(), workflowId, hash, unique('t-'), newId()],
    );
  });
}

/** Adds a connection with this key; answers its id. */
async function addConnection(db: TenantDb, key: string): Promise<string> {
  const id = newId();
  await plant(db, (tx) =>
    tx.query(
      `insert into tenant.integration_connections
         (tenant_id, id, key, name, connector, host, settings, secret_box, secret_names, status)
       values ($1::uuid, $2::uuid, $3, 'Orders', 'http', 'orders.test', '{}'::jsonb, null,
         '{}'::text[], 'active')`,
      [tx.tenantId, id, key],
    ),
  );
  return id;
}

/** Adds a data source that names the connection by its key to the open draft. */
async function draftSource(db: TenantDb, connectionKey: string): Promise<void> {
  const body = {
    name: { en: 'Orders' },
    kind: 'connector',
    connectionKey,
    operation: 'request',
    input: { method: 'GET', path: '/orders' },
    params: [],
    rows: { format: 'json', pointer: '/orders' },
    columns: [{ key: 'number', name: { en: 'Number' }, type: 'text', from: '/number' }],
  };
  const view = await getDraft(db);
  await applyDraftOps(db, actor, {
    expectedRev: view?.rev ?? 0,
    ops: [
      {
        op: 'add',
        object: { id: newId(), kind: 'data_source', key: unique('x_ds_'), body },
      } as DraftOp,
    ],
  });
}

const addImportSchedule = (db: TenantDb, connectionId: string) =>
  plant(db, (tx) =>
    tx.query(
      `insert into tenant.import_schedules
         (tenant_id, id, name, connection_id, connection_pin, operation, rows, mapping, type_id,
          schedule, owner_user_id)
       values ($1::uuid, $2::uuid, 'Nightly orders', $3::uuid, 'pin', 'request', '{}'::jsonb,
          '[{}]'::jsonb, $4::uuid, '{}'::jsonb, $5::uuid)`,
      [tx.tenantId, newId(), connectionId, DEAL, newId()],
    ),
  );

let a: TenantDb;
let b: TenantDb;

beforeAll(async () => {
  a = await tenant();
  b = await tenant();
});

describe('the uses of a connection across workspaces', () => {
  it("UI-01 answers nothing in A for B's connection", async () => {
    const conn = newId();
    await addChannel(b, conn);
    await addScheduleLink(b, conn);
    await publishWorkflow(b, newId(), conn);
    await draftWorkflow(b, newId(), conn);
    await addRun(b, newId(), conn, unique('hash-'));
    expect(await connectionUses({ db: a }, conn)).toEqual([]);
    expect(await connectionUses({ db: b }, conn)).toEqual([
      { kind: 'inbox', count: 1 },
      { kind: 'schedule', count: 1 },
      { kind: 'workflow', count: 3 },
    ]);
  });

  it('UI-02 counts in each workspace only its own rows, workflows and open runs', async () => {
    const conn = newId();
    const x = await tenant();
    const y = await tenant();
    // The same workflow id, run hash and connection id in both.
    const shared = newId();
    const hash = unique('hash-');
    await addChannel(x, conn);
    await publishWorkflow(x, newId(), conn);
    await draftWorkflow(x, newId(), conn);
    await addRun(x, shared, conn, hash);
    await addChannel(y, conn);
    await addChannel(y, conn);
    await addScheduleLink(y, conn);
    await publishWorkflow(y, newId(), conn);
    // In y the shared workflow's stored definition names another connection.
    await addRun(y, shared, newId(), hash);
    expect(await connectionUses({ db: x }, conn)).toEqual([
      { kind: 'inbox', count: 1 },
      { kind: 'workflow', count: 3 },
    ]);
    expect(await connectionUses({ db: y }, conn)).toEqual([
      { kind: 'inbox', count: 2 },
      { kind: 'schedule', count: 1 },
      { kind: 'workflow', count: 1 },
    ]);
  });

  it('UI-03 counts data sources by key and import schedules in their own workspace only', async () => {
    const x = await tenant();
    const y = await tenant();
    // The same key in both, each its own connection.
    const key = unique('shared_');
    const inX = await addConnection(x, key);
    const inY = await addConnection(y, key);
    for (let n = 0; n < 2; n += 1) await draftSource(x, key);
    await draftSource(y, key);
    await addImportSchedule(x, inX);
    expect(await connectionUses({ db: x }, inX)).toEqual([
      { kind: 'data_source', count: 2 },
      { kind: 'import_schedule', count: 1 },
    ]);
    expect(await connectionUses({ db: y }, inY)).toEqual([{ kind: 'data_source', count: 1 }]);
    // The other workspace's connection has no key here, so nothing names it.
    expect(await connectionUses({ db: x }, inY)).toEqual([]);
    expect(await connectionUses({ db: y }, inX)).toEqual([]);
  });

  it('UI-04 counts posting channels on one connection id in their own workspace only', async () => {
    const conn = newId();
    const x = await tenant();
    const y = await tenant();
    await addPostChannel(x, conn);
    await addPostChannel(x, conn, 'removed');
    for (const status of ['active', 'paused']) await addPostChannel(y, conn, status);
    expect(await connectionUses({ db: x }, conn)).toEqual([{ kind: 'post_channel', count: 1 }]);
    expect(await connectionUses({ db: y }, conn)).toEqual([{ kind: 'post_channel', count: 2 }]);
    // Only the other workspace has a channel on it.
    const inY = newId();
    await addPostChannel(y, inY);
    expect(await connectionUses({ db: x }, inY)).toEqual([]);
    expect(await connectionUses({ db: y }, inY)).toEqual([{ kind: 'post_channel', count: 1 }]);
  });
});
