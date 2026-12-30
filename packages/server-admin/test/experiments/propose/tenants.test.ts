// The tenants' turns in the loop that asks (TAB4S05b), always through `runProposalTick` on the real
// databases: whose turn it is, on which route its question goes, and what is left of a tenant that
// loses the feature, does not pay, is closed, switched off or deleted while its turn runs. Other files
// share the money, so this one works in 2006, with tenants, kinds and cursors of its own.
import { authDb, platformApi, registerPreCommitCheck, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { grantTenantFeature, withConn } from '@erp/db/testing';
import type { Json } from '@erp/experiments';
import { modelHooks } from '@erp/server/adapters';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MARK } from '../../../../server/test/experiments/propose/support.ts';
import { countStatements } from '../../../../server/test/support/statements.ts';
import { type ProposalTickOptions, runProposalTick } from '../../../src/experiments/index.ts';
import type { Held } from '../../../src/experiments/propose/home.ts';
import { monthUse } from '../../../src/experiments/propose/money.ts';
import { readAiSettings, saveAiSettings } from '../../../src/experiments/propose/settings.ts';
import { nextTenant } from '../../../src/experiments/propose/tenants.ts';
import { holdAiSettings } from './ai-settings-lock.ts';
import { written } from './store-kinds.ts';
import { tenantFaults } from './tenant-faults.ts';
import {
  AI_SETTINGS,
  ANSWER_COST,
  answering,
  close,
  DAY,
  DOLLAR,
  EU,
  fits,
  homeOf,
  newTenant,
  overdue,
  proposalsOf,
  remove,
  removeKinds,
  removeTenants,
  switchOff,
  TENANT_IN_USE,
  TESTS,
  takeFeature,
  tenantKind,
} from './tenant-support.ts';

vi.mock('@erp/db', async (importOriginal) =>
  (await import('./tenant-faults.ts')).faultyTenants(
    await importOriginal<typeof import('@erp/db')>(),
  ),
);

const db = authDb('admin');
const prefixes = `tab4-tenants-${newId()}`;
let release: (() => Promise<void>) | undefined;
beforeAll(async () => {
  release = await holdAiSettings();
}, 600_000);
afterAll(async () => {
  await removeTenants();
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.job_cursors where name like $1', [`${prefixes}%`]),
  );
  await release?.();
});

/** Each case has a month, a cursor, kinds and tenants of its own. */
let cases = 0;
let t0 = new Date(0);
let now = t0;
let prefix = '';
beforeEach(() => {
  t0 = new Date(Date.UTC(2006, cases, 3, 12));
  now = t0;
  cases += 1;
  prefix = `${prefixes}-${cases}`;
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  // No key: a case has a model when it brings one.
  for (const name of AI_SETTINGS) vi.stubEnv(name, '');
});
afterEach(() => {
  modelHooks.languageModel = null;
  tenantFaults.runtime.clear();
  tenantFaults.stage.clear();
  tenantFaults.silent.clear();
  removeKinds();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const later = (ms: number, from = t0) => new Date(from.getTime() + ms);
const monthCost = async (at = t0) => (await monthUse(at)).costMicroUsd;
/** The loop alone: what goes on with an answer is told in worth.test.ts, so here its row stays as it was saved. */
const pass = (tenants: readonly TestTenant[], options: ProposalTickOptions = {}) =>
  runProposalTick({
    clock: async () => now,
    cursorPrefix: prefix,
    tenantIds: tenants.map((t) => t.tenantId),
    afterWritten: async () => {},
    ...options,
  });
const errors = () => vi.mocked(console.error).mock.calls.map((call) => String(call[0]));
/** A proposal that was written at `at` and never handed on. */
async function writtenAt(tenant: TestTenant, kind: string, subject: string, at: Date) {
  const home = homeOf(tenant);
  const held = (await home.begin({ kind, subject }, newId(), at)) as Held;
  const row = await home.finish(held, written({ words: newId() }), at);
  if (!row) throw new Error('not saved');
  return row;
}
const setOn = (on: boolean) =>
  db.transaction(async (tx) => saveAiSettings(tx, { ...(await readAiSettings(tx)), on }));

const BEDROCK = 'https://bedrock-runtime.eu-central-1.amazonaws.com';
const EU_MODEL = 'eu.anthropic.claude-opus-5-5';
function configureEu(): void {
  vi.stubEnv('AI_BEDROCK_REGION', 'eu-central-1');
  vi.stubEnv('AI_BEDROCK_MODEL', EU_MODEL);
  vi.stubEnv('AI_BEDROCK_ACCESS_KEY_ID', 'AKIDTESTEU');
  vi.stubEnv('AI_BEDROCK_SECRET_ACCESS_KEY', 'secret-test');
}
function configureDefault(): void {
  vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
  vi.stubEnv('AI_MODEL', 'model-under-test');
}
/** Answers every request as the Messages API does, with a version; the addresses that were asked. */
function stubFetch(): string[] {
  const urls: string[] = [];
  const reply = {
    id: 'msg_tenant',
    type: 'message',
    role: 'assistant',
    model: EU_MODEL,
    content: [
      {
        type: 'tool_use',
        id: 'toolu_1',
        name: 'submit_version',
        input: { content: { words: 'Start now' }, reason: 'It is shorter.' },
      },
    ],
    stop_reason: 'tool_use',
    stop_sequence: null,
    usage: { input_tokens: 30, output_tokens: 12 },
  };
  vi.stubGlobal('fetch', async (url: unknown) => {
    urls.push(String(url));
    return Response.json(reply);
  });
  return urls;
}

describe('whose turn it is', () => {
  it('without a kind of a tenant nobody’s, and nothing is read', async () => {
    const tenant = await newTenant(TESTS);
    const none = await countStatements(async () => {
      expect(await nextTenant(now, { cursorPrefix: prefix })).toBeNull();
    });
    expect(none).toBe(0);
    tenantKind();
    const tenantIds = [tenant.tenantId];
    expect(await nextTenant(now, { cursorPrefix: prefix, tenantIds })).toBe(tenant.tenantId);
    expect(await nextTenant(now, { cursorPrefix: prefix, tenantIds })).toBeNull();
  });

  it('TAB4 attack 20: a tenant without any test gets one question, and none again for 7 days', async () => {
    const tenant = await newTenant(TESTS);
    tenantKind({ subjects: async () => ['one', 'two'] });
    const model = answering();
    const asked: number[] = [];
    for (let day = 0; day <= 7; day += 1) {
      now = later(day * DAY);
      const before = model.doGenerateCalls.length;
      await pass([tenant]);
      await pass([tenant]);
      if (model.doGenerateCalls.length > before) asked.push(day);
    }
    expect(asked).toEqual([0, 7]);
    expect(model.doGenerateCalls).toHaveLength(2);
    expect((await proposalsOf(tenant)).map((r) => [r.state, r.subject, r.askedAt])).toEqual([
      ['written', 'one', t0],
      ['written', 'two', later(7 * DAY)],
    ]);
    expect(await monthCost()).toBe(2 * ANSWER_COST);
    expect(vi.mocked(console.log).mock.calls[0]).toEqual([
      'experiment proposals: entered=1 asked=tenant written requests=1',
    ]);
    // The platform pays: nothing is added to what the tenant used that day.
    const used = await db.query('select 1 from platform.usage_daily where tenant_id = $1::uuid', [
      tenant.tenantId,
    ]);
    expect(used).toEqual([]);
  });

  it('TAB4 attack 20: when the next pass comes only on day 7, it asks', async () => {
    const tenant = await newTenant(TESTS);
    // Two, because the one that was asked about waits to be handed on.
    tenantKind({ subjects: async () => ['one', 'two'] });
    const model = answering();
    expect(await pass([tenant])).toMatchObject({ asked: { scope: 'tenant', state: 'written' } });
    now = later(7 * DAY - 1);
    expect(await pass([tenant], { cursorPrefix: `${prefix}-early` })).toMatchObject({
      asked: null,
    });
    now = later(7 * DAY);
    expect(await pass([tenant])).toMatchObject({ asked: { scope: 'tenant', state: 'written' } });
    expect(model.doGenerateCalls).toHaveLength(2);
  });

  it('TAB4 attack 20: one pass finds the one of 51 tenants that has a subject, past one whose row throws', async () => {
    const tenants: TestTenant[] = [];
    for (let i = 0; i < 51; i += 1) tenants.push(await newTenant(TESTS));
    tenants.sort((a, b) => (a.tenantId < b.tenantId ? -1 : 1));
    const [first, last] = [tenants[0] as TestTenant, tenants[50] as TestTenant];
    const key = tenantKind({
      subjects: async (read) => (read.tenantId === last.tenantId ? ['s'] : []),
    });
    const stuck = await writtenAt(first, key, 'before', later(-DAY));
    const model = answering();
    const afterWritten = async (_home: unknown, id: string) => {
      if (id === stuck.id) throw new Error(MARK);
    };
    expect(await pass(tenants, { afterWritten })).toMatchObject({
      failed: 1,
      entered: 1,
      asked: { scope: 'tenant', state: 'written' },
    });
    expect(model.doGenerateCalls).toHaveLength(1);
    expect(await proposalsOf(last)).toMatchObject([{ state: 'written', subject: 's' }]);
    expect(await proposalsOf(first)).toMatchObject([
      { id: stuck.id, state: 'written', enterAfter: later(DAY) },
    ]);
    expect(errors()).toEqual([
      `experiments tick: enter failed for the proposal ${stuck.id} (Error)`,
    ]);
  }, 60_000);

  it('TAB4 attack 20: with slow tenants a pass ends within its time, and the next goes on', async () => {
    const tenants = [];
    for (let i = 0; i < 6; i += 1) tenants.push(await newTenant(TESTS));
    const seen: string[] = [];
    tenantKind({
      subjects: async (read) => {
        seen.push(read.tenantId);
        now = later(6_000, now);
        return [];
      },
    });
    answering();
    await pass(tenants);
    // 24 seconds have gone by after the fourth.
    expect(seen).toHaveLength(4);
    await pass(tenants);
    expect([...seen].sort()).toEqual(tenants.map((t) => t.tenantId).sort());
    await pass(tenants);
    expect(seen).toHaveLength(6);
  });

  it('a tenant whose database does not answer is passed by and named by its id', async () => {
    const tenants = [await newTenant(TESTS), await newTenant(TESTS)];
    const [silent, next] = tenants.sort((a, b) => (a.tenantId < b.tenantId ? -1 : 1));
    tenantFaults.silent.add(silent?.tenantId ?? '');
    tenantKind();
    answering();
    expect(await pass(tenants)).toMatchObject({ failed: 1, asked: { state: 'written' } });
    expect(await proposalsOf(next as TestTenant)).toHaveLength(1);
    expect(errors()).toEqual([
      `experiments tick: tenants failed for the tenant ${silent?.tenantId} (no_answer)`,
    ]);
  }, 20_000);

  it('a subject that could not be asked about is no question: the next tenant is asked', async () => {
    const tenants = [await newTenant(TESTS), await newTenant(TESTS)];
    const [odd, next] = tenants.sort((a, b) => (a.tenantId < b.tenantId ? -1 : 1));
    const many = { many: 1n } as unknown as Json;
    tenantKind({ facts: async (read) => (read.tenantId === odd?.tenantId ? many : {}) });
    const model = answering();
    expect(await pass(tenants)).toMatchObject({ asked: { state: 'written' } });
    expect(model.doGenerateCalls).toHaveLength(1);
    expect(await proposalsOf(odd as TestTenant)).toMatchObject([
      { state: 'refused', codes: ['not_asked'], costMicroUsd: 0 },
    ]);
    expect(await proposalsOf(next as TestTenant)).toMatchObject([{ state: 'written' }]);
    expect(await monthCost()).toBe(ANSWER_COST);
  });

  it.each([
    ['nothing in use', { current: async () => null }],
    ['`facts` that throw', { facts: () => Promise.reject(new TypeError(MARK)) }],
  ])('%s: nothing is written or reserved', async (_what, over) => {
    const tenant = await newTenant(TESTS);
    tenantKind(over);
    const model = answering();
    expect(await pass([tenant])).toMatchObject({ asked: null });
    expect(model.doGenerateCalls).toHaveLength(0);
    expect(await proposalsOf(tenant)).toEqual([]);
    expect(await monthCost()).toBe(0);
    expect(errors().join()).not.toContain(MARK);
  });
});

describe('the route', () => {
  /** No request, no cost and no row. */
  async function asksNothing(tenant: TestTenant): Promise<void> {
    expect(modelHooks.languageModel).toBeNull();
    const urls = stubFetch();
    expect(await pass([tenant])).toMatchObject({ asked: null });
    expect(urls).toEqual([]);
    expect(await proposalsOf(tenant)).toEqual([]);
    expect(await monthUse(t0)).toMatchObject({ costMicroUsd: 0, kinds: [] });
  }

  it('TAB4 attack 14: a tenant of the EU route without its settings is not asked for on another', async () => {
    const tenant = await newTenant(TESTS, EU);
    tenantKind();
    configureDefault();
    await asksNothing(tenant);
    // The same tenant on the default route is: the key was no reason.
    await takeFeature(tenant.tenantId, EU);
    const urls = stubFetch();
    expect(await pass([tenant], { cursorPrefix: `${prefix}-2` })).toMatchObject({
      asked: { state: 'written' },
    });
    expect(urls.map((url) => new URL(url).host)).toEqual(['api.anthropic.com']);
  });

  it.each([
    ['throws', () => Promise.reject(new TypeError(MARK)), 1],
    ['is not there', async () => null, 0],
  ])('TAB4 attack 14: a runtime row that %s: nothing is asked', async (_what, runtime, failed) => {
    const tenant = await newTenant(TESTS);
    tenantKind();
    configureDefault();
    configureEu();
    tenantFaults.runtime.set(tenant.tenantId, runtime);
    await asksNothing(tenant);
    expect(errors()).toEqual(
      failed
        ? [`experiments tick: tenants failed for the tenant ${tenant.tenantId} (TypeError)`]
        : [],
    );
  });

  it.each([
    ['has no key at all', () => {}],
    ['is ready too', configureDefault],
  ])(
    'TAB4 attack 14: with its settings the request goes to the EU, also when the default route %s',
    async (_what, more) => {
      const tenant = await newTenant(TESTS, EU);
      tenantKind();
      configureEu();
      more();
      expect(modelHooks.languageModel).toBeNull();
      const urls = stubFetch();
      expect(await pass([tenant])).toMatchObject({ asked: { state: 'written', requests: 1 } });
      expect(urls).toEqual([`${BEDROCK}/model/${EU_MODEL}/invoke`]);
      expect(await proposalsOf(tenant)).toMatchObject([{ state: 'written' }]);
    },
  );

  it.each([
    ['the request goes over it', true],
    ['without its settings nothing is asked', false],
  ])('the EU route granted while `facts` is read: %s', async (_what, isReady) => {
    const tenant = await newTenant(TESTS);
    tenantKind({
      facts: async (read) => {
        await grantTenantFeature(read.tenantId, EU);
        return {};
      },
    });
    configureDefault();
    if (isReady) configureEu();
    const urls = stubFetch();
    await pass([tenant]);
    expect(urls).toEqual(isReady ? [`${BEDROCK}/model/${EU_MODEL}/invoke`] : []);
    expect(await proposalsOf(tenant)).toHaveLength(isReady ? 1 : 0);
    if (!isReady) expect(await monthCost()).toBe(0);
  });
});

describe('a tenant that may not be asked for', () => {
  /** The payment is overdue for so many days, and the platform says that this is the stage. */
  const unpaid = (days: number | null, stage: string) => async (id: string) => {
    await overdue(id, days);
    expect((await platformApi('admin').billing_stage(id)).stage).toBe(stage);
  };
  const ENDS = [
    ['without the feature', (id: string) => takeFeature(id)],
    ['closed', close],
    ['switched off', switchOff],
    ['deleted', remove],
    ['restricted', unpaid(20, 'restricted')],
    ['shut', unpaid(40, 'shut')],
  ] as const;

  it.each(ENDS)('%s: nothing is asked', async (_what, end) => {
    const tenant = await newTenant(TESTS);
    tenantKind();
    await end(tenant.tenantId);
    const model = answering();
    expect(await pass([tenant])).toMatchObject({ failed: 0, asked: null });
    expect(model.doGenerateCalls).toHaveLength(0);
    expect(await proposalsOf(tenant)).toEqual([]);
    expect(await monthCost()).toBe(0);
  });

  it.each(ENDS)('%s while the figures are read: nothing is asked', async (_what, end) => {
    const tenant = await newTenant(TESTS);
    let reads = 0;
    tenantKind({
      facts: async (read) => {
        reads += 1;
        // The first time is the choice, the second the question itself.
        if (reads === 2) await end(read.tenantId);
        return {};
      },
    });
    const model = answering();
    expect(await pass([tenant])).toMatchObject({ failed: 0, asked: null });
    expect(reads).toBe(2);
    expect(model.doGenerateCalls).toHaveLength(0);
    expect(await proposalsOf(tenant)).toEqual([]);
    expect(await monthCost()).toBe(0);
  });

  it.each(ENDS)(
    '%s while the model is held: the answer is dropped, and paid',
    async (what, end) => {
      const tenant = await newTenant(TESTS);
      tenantKind();
      const model = answering(async () => {
        await end(tenant.tenantId);
        return fits(MARK, MARK);
      });
      const afterWritten = vi.fn(async () => {});
      const result = await pass([tenant], { afterWritten });
      expect(model.doGenerateCalls).toHaveLength(1);
      expect(afterWritten).not.toHaveBeenCalled();
      expect(await monthCost()).toBe(ANSWER_COST);
      const rows = await proposalsOf(tenant);
      expect(JSON.stringify(rows)).not.toContain(MARK);
      if (what === 'deleted') {
        expect(rows).toEqual([]);
        expect(result).toMatchObject({ failed: 0, asked: { state: 'lost', requests: 1 } });
        return;
      }
      expect(result).toMatchObject({ failed: 0, asked: { state: 'refused', codes: ['off'] } });
      expect(rows).toMatchObject([
        {
          state: 'refused',
          codes: ['off'],
          sha256: null,
          versions: null,
          reason: null,
          costMicroUsd: ANSWER_COST,
        },
      ]);
    },
  );

  it('without the feature its lost question is closed, and nothing that was written goes on', async () => {
    const tenant = await newTenant();
    const key = tenantKind();
    const home = homeOf(tenant);
    await home.begin({ kind: key, subject: 'lost' }, newId(), later(-DAY));
    const done = await writtenAt(tenant, key, 'done', later(-DAY));
    const afterWritten = vi.fn(async () => {});
    const model = answering();
    expect(await pass([tenant], { afterWritten })).toMatchObject({
      lost: 1,
      entered: 0,
      asked: null,
    });
    expect(afterWritten).not.toHaveBeenCalled();
    expect(model.doGenerateCalls).toHaveLength(0);
    expect(await home.of(key, 'lost')).toMatchObject([{ codes: ['lost'] }]);
    expect(await home.get(done.id)).toEqual(done);
  });

  it('shut: its lost question is closed and its written one stays; paid again, both kinds of work go on', async () => {
    const tenant = await newTenant(TESTS);
    const subjects = vi.fn(async () => ['s']);
    const key = tenantKind({ subjects });
    const home = homeOf(tenant);
    await home.begin({ kind: key, subject: 'lost' }, newId(), t0);
    const done = await writtenAt(tenant, key, 'done', t0);
    const afterWritten = vi.fn(async () => {});
    const model = answering();
    await unpaid(40, 'shut')(tenant.tenantId);
    // Its week of rest is over, so only the account keeps it from being asked for.
    now = later(8 * DAY);
    expect(await pass([tenant], { afterWritten })).toMatchObject({
      lost: 1,
      entered: 0,
      failed: 0,
      asked: null,
    });
    expect(afterWritten).not.toHaveBeenCalled();
    // Not even looked for something to ask about.
    expect(subjects).not.toHaveBeenCalled();
    expect(model.doGenerateCalls).toHaveLength(0);
    expect(await home.of(key, 'lost')).toMatchObject([
      { state: 'refused', codes: ['lost'], costMicroUsd: DOLLAR },
    ]);
    expect(await home.get(done.id)).toEqual(done);
    expect(await proposalsOf(tenant)).toHaveLength(2);

    await unpaid(null, 'ok')(tenant.tenantId);
    now = later(9 * DAY);
    expect(await pass([tenant], { afterWritten })).toMatchObject({
      lost: 0,
      failed: 0,
      asked: { scope: 'tenant', state: 'written' },
    });
    expect(afterWritten).toHaveBeenCalledWith(expect.anything(), done.id, now);
    expect(model.doGenerateCalls).toHaveLength(1);
    expect(await home.of(key, 's')).toMatchObject([{ state: 'written' }]);
  });

  it.each([
    ['ok', null],
    ['past_due', 5],
  ])('%s: it is asked for, and what was written goes on', async (stage, days) => {
    const tenant = await newTenant(TESTS);
    const key = tenantKind();
    const done = await writtenAt(tenant, key, 'done', t0);
    await unpaid(days, stage)(tenant.tenantId);
    const afterWritten = vi.fn(async () => {});
    answering();
    now = later(8 * DAY);
    expect(await pass([tenant], { afterWritten })).toMatchObject({
      failed: 0,
      asked: { scope: 'tenant', state: 'written', requests: 1 },
    });
    expect(afterWritten).toHaveBeenCalledWith(expect.anything(), done.id, now);
  });

  it('whose billing stage cannot be read: the turn ends before anything is done', async () => {
    const tenant = await newTenant(TESTS);
    const key = tenantKind();
    const home = homeOf(tenant);
    const held = (await home.begin({ kind: key, subject: 'lost' }, newId(), t0)) as Held;
    const model = answering();
    tenantFaults.stage.set(tenant.tenantId, new TypeError(MARK));
    now = later(8 * DAY);
    expect(await pass([tenant])).toMatchObject({ failed: 1, lost: 0, asked: null });
    expect(model.doGenerateCalls).toHaveLength(0);
    expect(await proposalsOf(tenant)).toEqual([held.proposal]);
    expect(errors()).toEqual([
      `experiments tick: tenants failed for the tenant ${tenant.tenantId} (TypeError)`,
    ]);
  });

  it('that loses the feature between two written ones: the second does not go on', async () => {
    const tenant = await newTenant(TESTS);
    const key = tenantKind({ subjects: async () => [] });
    const first = await writtenAt(tenant, key, 'a', later(-2 * DAY));
    const second = await writtenAt(tenant, key, 'b', later(-DAY));
    const afterWritten = vi.fn(async () => {
      await takeFeature(tenant.tenantId);
    });
    expect(await pass([tenant], { afterWritten })).toMatchObject({ entered: 1, failed: 0 });
    expect(afterWritten.mock.calls).toEqual([[expect.anything(), first.id, t0]]);
    expect(await homeOf(tenant).get(second.id)).toEqual(second);
  });

  it('the AI switched off between the look and the dollar: `not_asked`, and the next day it is asked', async () => {
    const tenant = await newTenant(TESTS);
    tenantKind({ current: async () => TENANT_IN_USE });
    const model = answering();
    const undo = registerPreCommitCheck(async ({ action }) => {
      if (action === 'experiments.proposal_asking') await setOn(false);
    });
    try {
      expect(await pass([tenant])).toMatchObject({ failed: 0, asked: null });
    } finally {
      undo();
      await setOn(true);
    }
    expect(model.doGenerateCalls).toHaveLength(0);
    expect(await proposalsOf(tenant)).toMatchObject([
      { state: 'refused', codes: ['not_asked'], costMicroUsd: 0, holder: null },
    ]);
    expect(await monthCost()).toBe(0);
    now = later(DAY);
    expect(await pass([tenant])).toMatchObject({ asked: { state: 'written' } });
    expect(model.doGenerateCalls).toHaveLength(1);
  });

  it('a pass that is stopping takes no other tenant', async () => {
    const tenants = [await newTenant(TESTS), await newTenant(TESTS)];
    const stop = new AbortController();
    const seen: string[] = [];
    tenantKind({
      subjects: async (read) => {
        seen.push(read.tenantId);
        stop.abort();
        return ['s'];
      },
    });
    const model = answering();
    await pass(tenants, { signal: stop.signal });
    expect(seen).toHaveLength(1);
    expect(model.doGenerateCalls).toHaveLength(0);
    for (const tenant of tenants) expect(await proposalsOf(tenant)).toEqual([]);
  });
});
