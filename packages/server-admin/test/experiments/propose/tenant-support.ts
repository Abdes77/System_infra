// Tenants and kinds of tenants' own things for the tests of the tenants' questions (TAB4S05b), and one
// pass of the runner that sees only the tenants it is given.
import { getTenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, grantTenantFeature, purgeTenant, withConn } from '@erp/db/testing';
import { modelHooks } from '@erp/server/adapters';
import { defineTestKind, type Proposer, type Reader, type TestKind } from '@erp/server/experiments';
import { MockLanguageModelV4 } from 'ai/test';
import { z } from 'zod';
import { removeTestKindForTests } from '../../../../server/src/experiments/kinds.ts';
import { asTenantOwner } from '../../../../server/test/experiments/planted-tests.ts';
import { by, type Result, submits } from '../../../../server/test/experiments/propose/support.ts';
import { standIns } from '../../../../server/test/experiments/stand-in-kinds.ts';
import type { Proposal } from '../../../src/experiments/propose/home.ts';
import { tenantHome } from '../../../src/experiments/propose/tenant-store.ts';
import { deleteTenant } from '../../../src/lifecycle/delete.ts';

export const TESTS = 'experiments.core';
export const EU = 'ai.route_eu';
export const DAY = 86_400_000;
export const DOLLAR = 1_000_000;

const made: TestTenant[] = [];
const kinds: string[] = [];

/** A tenant with these features. */
export async function newTenant(...features: string[]): Promise<TestTenant> {
  const tenant = await createTestTenant();
  made.push(tenant);
  for (const feature of features) await grantTenantFeature(tenant.tenantId, feature);
  return tenant;
}

const asPlatformOwner = (text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** For `afterAll`: the tenants of the file and the kinds go. */
export async function removeTenants(): Promise<void> {
  removeKinds();
  const ids = made.splice(0).map((t) => t.tenantId);
  for (const id of ids) await purgeTenant(id);
  for (const table of ['experiment_switches', 'experiment_index']) {
    await asPlatformOwner(`delete from platform.${table} where tenant_id = any($1::uuid[])`, [ids]);
  }
}

// ---------- what may happen to a tenant in the middle of its turn ----------

export const takeFeature = (tenantId: string, feature = TESTS) =>
  asPlatformOwner(
    `update platform.tenant_overrides set features = features || jsonb_build_object($2::text, false)
      where tenant_id = $1::uuid`,
    [tenantId, feature],
  );
export const close = (tenantId: string) =>
  asPlatformOwner(
    `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
    [tenantId],
  );
/** Testing is switched off for the tenant. */
export const switchOff = (tenantId: string) =>
  asPlatformOwner(
    `insert into platform.experiment_switches (scope, tenant_id, off, reason, set_by)
     values ('tenant:' || $1::uuid::text, $1::uuid, true, 'a test', $2::uuid)`,
    [tenantId, newId()],
  );
/** Its payment is overdue for so many days, by the database's clock; null: it has paid. */
export const overdue = (tenantId: string, days: number | null) =>
  asPlatformOwner(
    `insert into platform.tenant_billing (tenant_id, past_due_since)
     values ($1::uuid, now() - $2::int * interval '1 day')
     on conflict (tenant_id) do update
       set past_due_since = excluded.past_due_since, updated_at = now()`,
    [tenantId, days],
  );
export const remove = (tenantId: string) =>
  deleteTenant(tenantId, undefined, { cancelSubscriptions: false });

// ---------- kinds ----------

export const TENANT_IN_USE = { ref: 'now', content: { words: 'Sign up' } };

type TenantReader = Extract<Reader, { scope: 'tenant' }>;
const tenantOf = (read: Reader): TenantReader => {
  if (read.scope !== 'tenant') throw new Error('not of a tenant');
  return read;
};

export interface TenantKindOver {
  subjects?: (read: TenantReader) => Promise<string[]>;
  current?: (read: TenantReader, subject: string) => ReturnType<TestKind['current']>;
  facts?: (read: TenantReader, subject: string) => ReturnType<Proposer['facts']>;
}

/** Defines a kind of a tenant's own things that wants one subject asked; answers its key. */
export function tenantKind({ subjects, current, facts }: TenantKindOver = {}): string {
  const key = `tab4_tenant.k${newId().replaceAll('-', '').slice(-12)}`;
  defineTestKind({
    ...standIns().tenant,
    key,
    current: async (read, subject) => (current ? current(tenantOf(read), subject) : TENANT_IN_USE),
    propose: {
      about: 'The words on a button.',
      subjects: async (read) => (subjects ? subjects(tenantOf(read)) : ['s']),
      facts: async (read, subject) => (facts ? facts(tenantOf(read), subject) : { shown: 1_200 }),
      shape: z.strictObject({ words: z.string().min(1) }),
      prepare: async (_read, _content, id) => ({ ref: `made:${id}` }),
    },
  });
  kinds.push(key);
  return key;
}
export function removeKinds(): void {
  for (const key of kinds.splice(0)) removeTestKindForTests(key);
}

// ---------- what is stored ----------

export const homeOf = ({ tenantId }: Pick<TestTenant, 'tenantId'>) =>
  tenantHome(getTenantDb(tenantId, 'admin'));

/** Every proposal of the tenant, oldest first. */
export async function proposalsOf(tenant: TestTenant): Promise<Proposal[]> {
  const rows = await asTenantOwner<{ id: string }>(
    tenant,
    'select id::text as id from tenant.experiment_proposals where tenant_id = $1::uuid order by at, id',
    [tenant.tenantId],
  );
  const home = homeOf(tenant);
  return Promise.all(rows.map(async ({ id }) => (await home.get(id)) as Proposal));
}

// ---------- side by side ----------

/** Answers `wait`: resolves when `n` callers have come; then it begins anew. */
export function barrier(n: number): () => Promise<void> {
  let open!: () => void;
  let here = 0;
  let round!: Promise<void>;
  const begin = () => {
    here = 0;
    round = new Promise((resolve) => {
      open = resolve;
    });
  };
  begin();
  return async () => {
    const mine = round;
    here += 1;
    if (here === n) {
      open();
      begin();
    }
    await mine;
  };
}

// ---------- the model ----------

/** 60 tokens in, 30 read from the cache, 10 written to it and 20 out, on `claude-opus-5-5`. */
export const ANSWER_COST = 60 * 4 + 30 * 0.2 + 10 * 5 + 20 * 20;

const priced = (result: Result): Result => by('claude-opus-5-5', result);
export const fits = (words: string = newId(), reason = 'It is shorter.') =>
  priced(submits({ words }, reason));
export const misfit = (word: string) => priced(submits({ word }));

/** A model that answers every request with what `answer` gives for its text; it is in use at once. */
export function answering(
  answer: (request: string) => Result | Promise<Result> = () => fits(),
): MockLanguageModelV4 {
  const model: MockLanguageModelV4 = new MockLanguageModelV4({
    doGenerate: async ({ prompt, tools }) => answer(JSON.stringify({ prompt, tools })),
  });
  modelHooks.languageModel = model;
  return model;
}

export const AI_SETTINGS = [
  'ANTHROPIC_API_KEY',
  'AI_MODEL',
  'AI_FALLBACK_MODEL',
  'AI_TASK_OVERRIDES',
  'AI_BEDROCK_REGION',
  'AI_BEDROCK_MODEL',
  'AI_BEDROCK_ACCESS_KEY_ID',
  'AI_BEDROCK_SECRET_ACCESS_KEY',
  'AI_BEDROCK_FALLBACK_MODEL',
];
