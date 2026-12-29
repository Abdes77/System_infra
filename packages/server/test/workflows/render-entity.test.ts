// A company (`legalEntity`, a formula value of the type `user`) in a workflow's texts and emails
// (step T14FS03): it draws as the company's name, an unnamed default entity as the workspace's
// name, another tenant's or a random id as an empty text, and a person still as the person, with
// no company looked up.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigObject } from '@erp/config';
import { getTenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  restoreProcessEnv,
  withConn,
} from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import type { RecordStore } from '@erp/records';
import { listEntities } from '@erp/records/entities';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { createEntity } from '../../src/money/entities.ts';
import { entityNames } from '../../src/money/entity-names.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { renderTemplate } from '../../src/workflows/render.ts';
import { startRun } from '../../src/workflows/runs.ts';
import { runnerOf, type StepContext, type StepRunner } from '../../src/workflows/steps/index.ts';
import {
  clearTestStepRunners,
  setStepRuntime,
  setTestStepRunner,
} from '../../src/workflows/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  crmWorkspace,
  DEAL,
  NAME,
  objectOf,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

vi.mock('../../src/money/entity-names.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/money/entity-names.ts')>();
  return { ...real, entityNames: vi.fn(real.entityNames) };
});

process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'inbox-wf-entity-'));

const DESCRIPTION = objectOf('field', 'description', DEAL).id;
const OWNER = objectOf('field', 'owner', DEAL).id;
/** The deal's company field, of the tenant's own. */
const ENTITY = newId();
const BOT_ROLE = newId();
const WORKFLOW = newId();
const STEP = newId();

const objects: ConfigObject[] = [
  {
    id: ENTITY,
    kind: 'field',
    key: 'x_entity',
    rev: 1,
    body: { typeId: DEAL, type: 'legalEntity', name: { en: 'Company of ours' }, order: 900 },
  } as ConfigObject,
  {
    id: BOT_ROLE,
    kind: 'role',
    key: 'x_wf_entity_bot',
    rev: 1,
    body: { name: { en: 'Bot' }, grants: {}, rules: { [DEAL]: { read: { allow: true } } } },
  } as ConfigObject,
  {
    id: WORKFLOW,
    kind: 'workflow',
    key: 'x_wf_entity_mail',
    rev: 1,
    body: {
      name: { en: 'Mail the company name' },
      enabled: true,
      start: STEP,
      trigger: { kind: 'button', typeId: DEAL },
      runAs: { kind: 'role', roleId: BOT_ROLE },
      steps: [
        {
          id: STEP,
          type: 'email',
          to: [{ formula: 'description' }],
          subject: { en: 'From {{ x_entity }}' },
          body: { en: 'The deal {{ name }} of [{{ x_entity }}].' },
        },
      ],
    },
  } as ConfigObject,
];

let ws: Workspace;
let sales: RecordStore;
let emailRunner: StepRunner;
let other: TestTenant;
let acme: string;
let unnamed: string;
let foreign: string;

/** Runs `sql` in the workspace as the owner of the tables. */
const asOwner = (sql: string, params: unknown[]) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query<Record<string, unknown>>(sql, params);
    await c.query('commit');
    return rows;
  });

beforeAll(async () => {
  ws = await crmWorkspace('standard', objects);
  await overrideFeatures(ws.tenantId, { 'workflows.core': true, 'notifications.inbox': true });
  resetJobs();
  registerServerJobs();
  setStepRuntime(runtimeReader());
  emailRunner = runnerOf('email') as StepRunner;

  const money = {
    db: ws.db,
    actor: { userId: ws.members.admin.userId, staffId: null, requestId: 'wf-entity-test' },
    tenant: { id: ws.tenantId, name: 'unused here' },
    limits: {},
  };
  const add = async (code: string, name: string) =>
    (await createEntity(money, { code, name, baseCurrency: 'EUR' })).id;
  // The default entity as provisioning leaves it: without a name of its own.
  unnamed =
    (await listEntities(ws.db)).find((e) => e.isDefault)?.id ?? (await add('MAIN', 'For now'));
  await asOwner(`update tenant.legal_entities set name = '' where id = $1::uuid`, [unnamed]);
  acme = await add('ACME', 'Acme Holding');
  other = await createTestTenant();
  foreign = (
    await createEntity(
      { ...money, db: getTenantDb(other.tenantId), tenant: { id: other.tenantId, name: 'Other' } },
      { code: 'FOR', name: 'Secret of another', baseCurrency: 'EUR' },
    )
  ).id;

  await withConn('admin', 'platform', (c) =>
    c.query(`update auth."user" set name = 'Ada Sales' where id = $1::uuid`, [
      ws.members.sales.userId,
    ]),
  );
  sales = (
    await principalOf(
      ws.db,
      { kind: 'user', userId: ws.members.sales.userId, roleId: null },
      'wf-entity-test',
    )
  ).store;
}, 180_000);

beforeEach(() => {
  vi.mocked(entityNames).mockClear();
});
afterEach(() => clearTestStepRunners());

afterAll(async () => {
  setStepRuntime(null);
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]),
  );
  resetJobs();
  await purgeTenant(other.tenantId);
}, 60_000);

/**
 * Runs the workflow on a new deal holding `entity` (written past the store's check when
 * `forced`), with `template` drawn beside the step's own email; the drawn text and the mail.
 */
async function run(entity: string, template: string, forced = false) {
  const to = `wf-entity-${newId()}@example.test`;
  const values: Record<string, unknown> = {
    [NAME]: 'Deal one',
    [STAGE]: 'lead',
    [DESCRIPTION]: to,
    [OWNER]: ws.members.sales.userId,
    ...(forced ? {} : { [ENTITY]: entity }),
  };
  const deal = await sales.create(DEAL, {
    values: values as Parameters<RecordStore['create']>[1]['values'],
  });
  if (forced) {
    // The record store's table of either layout, whichever the tenant uses.
    const [written] = await asOwner(
      `with flat as (
         update tenant.records set data = data || jsonb_build_object($2::text, $3::text)
          where id = $1::uuid returning 1),
       split as (
         update tenant.records_v2 set data = data || jsonb_build_object($2::text, $3::text)
          where id = $1::uuid returning 1)
     select ((select count(*) from flat) + (select count(*) from split))::int as n`,
      [deal.id, ENTITY, entity],
    );
    expect(written?.n).toBe(1);
    expect((await sales.get(DEAL, deal.id))?.values[ENTITY]).toBe(entity);
  }
  let drawn: string | undefined;
  setTestStepRunner('email', async (ctx: StepContext) => {
    drawn = await renderTemplate(ctx, { en: template });
    return emailRunner(ctx);
  });
  const started = await startRun(
    ws.db,
    null,
    {
      workflowId: WORKFLOW,
      trigger: { kind: 'button', recordId: deal.id, commandId: newId() },
      startedBy: ws.members.sales.userId,
      depth: 1,
    },
    { runtime: runtimeReader() },
  );
  if (!('runId' in started)) throw new Error(`skipped: ${started.skipped}`);
  await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
  const inbox = await readFakeInbox(to);
  expect(inbox).toHaveLength(1);
  return { drawn, mail: inbox[0] };
}

describe('renderTemplate: a company', () => {
  it('draws the name in a rendered text and in an email', async () => {
    const { drawn, mail } = await run(acme, 'Company: {{ x_entity }}');
    expect(drawn).toBe('Company: Acme Holding');
    expect(mail?.subject).toBe('From Acme Holding');
    expect(mail?.text).toBe('The deal Deal one of [Acme Holding].');
  }, 60_000);

  it('draws an unnamed default entity as the workspace name', async () => {
    const workspace = await withConn('admin', 'platform', (c) =>
      c.query('select name from platform.tenants where id = $1::uuid', [ws.tenantId]),
    );
    const name = workspace[0]?.name as string;
    expect(name).toBeTruthy();
    const { drawn, mail } = await run(unnamed, '[{{ x_entity }}]');
    expect(drawn).toBe(`[${name}]`);
    expect(mail?.subject).toBe(`From ${name}`);
  }, 60_000);

  it("draws another tenant's id as a random one: an empty text", async () => {
    for (const id of [foreign, newId()]) {
      const { drawn, mail } = await run(id, '[{{ x_entity }}]', true);
      expect(drawn).toBe('[]');
      expect(mail?.text).toBe('The deal Deal one of [].');
      expect(mail?.html).not.toContain('Secret of another');
      expect(mail?.html).not.toContain(id);
    }
  }, 60_000);

  it('looks no company up for a value that is a person', async () => {
    let drawn: string | undefined;
    setTestStepRunner('email', async (ctx: StepContext) => {
      drawn = await renderTemplate(ctx, { en: '[{{ owner }}]' });
      return { kind: 'done' };
    });
    const deal = await sales.create(DEAL, {
      values: {
        [NAME]: 'Owned',
        [STAGE]: 'lead',
        [OWNER]: ws.members.sales.userId,
      } as Parameters<RecordStore['create']>[1]['values'],
    });
    await startRun(
      ws.db,
      null,
      {
        workflowId: WORKFLOW,
        trigger: { kind: 'button', recordId: deal.id, commandId: newId() },
        startedBy: ws.members.sales.userId,
        depth: 1,
      },
      { runtime: runtimeReader() },
    );
    await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
    expect(drawn).toBe('[Ada Sales]');
    expect(entityNames).not.toHaveBeenCalled();
  }, 60_000);
});
