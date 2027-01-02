// The gate (TAS8S01, `middleware/gate.ts`): the one place of the checks stage, feature, grant and
// quota. Their order with several reasons to refuse at once, the code and data of each refusal,
// when the access is built, what a context without a tenant skips, `passesGate` against
// `gateProcedure` for the whole contract, and the request path (`rpcStage`) on top of it.
import { contract, contractToJson, type ProcedureMeta, QUOTA_KEYS } from '@erp/api-contract';
import { FEATURE_KEYS } from '@erp/config';
import type { BillingStageName, UsageNow } from '@erp/db';
import { createRoleCache, type RoleCache } from '@erp/permissions/server';
import { call, type Router } from '@orpc/server';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type QuotaUsageCache,
  quotaLimit,
  quotaUsageCache,
  setQuotaUsage,
} from '../../src/limits/quota.ts';
import { noGrants, type RequestContext, type TenantState } from '../../src/middleware/context.ts';
import { type GateDeps, gateProcedure, passesGate } from '../../src/middleware/gate.ts';
import { impl, procedures } from '../../src/procedures/index.ts';
import { testApp } from '../../src/testing.ts';
import { UsageCounters } from '../../src/usage.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, ROLE_NAMES, type RoleName, type Workspace } from '../procedures/support.ts';
import { lockTenant } from '../request-path/support.ts';

const CASE_MS = 30_000;
const TENANT = '00000000-0000-4000-8000-000000000001';
/** Above 5,000, where the measured number counts and not the records there are now. */
const USED = 6007;

/** A context as `rpcStage` gives it to the gate, before the access: no grant is held yet. */
function context(
  options: {
    stage?: BillingStageName;
    features?: readonly string[];
    limits?: Record<string, number>;
    locked?: boolean;
  } = {},
): RequestContext {
  const runtime = {
    status: 'active',
    locked: options.locked ?? false,
    features: options.features ?? ['core'],
    limits: { 'limits.enforce': 1, ...options.limits },
    billing: { stage: options.stage ?? 'ok' },
  } as unknown as TenantState;
  return {
    tenant: { id: TENANT },
    runtime,
    features: runtime.features,
    limits: runtime.limits,
    grants: noGrants(),
    usage: new UsageCounters(),
  } as unknown as RequestContext;
}

const meta = (more: Partial<ProcedureMeta> = {}): ProcedureMeta => ({
  feature: 'core',
  scope: 'tenant',
  effect: 'change',
  ...more,
});

/** An `access` that counts its calls and gives the context the grant `customize`. */
function counted(holds = true) {
  const calls: RequestContext[] = [];
  const built: RequestContext[] = [];
  const access = async (ctx: RequestContext): Promise<RequestContext> => {
    calls.push(ctx);
    const next = { ...ctx, grants: { ...ctx.grants, customize: holds } };
    built.push(next);
    return next;
  };
  return { access, calls, built };
}

// The usage of every tenant in these cases: `USED` records. `reads` holds the tenants asked for.
let reads: string[] = [];
let processCache: QuotaUsageCache;
beforeEach(() => {
  reads = [];
  const read = async (tenantId: string): Promise<UsageNow[]> => {
    reads.push(tenantId);
    const latestDay = new Date().toISOString().slice(0, 10);
    return [{ metric: 'records', latest: USED, latestDay, monthSum: USED }];
  };
  processCache = setQuotaUsage(quotaUsageCache({ read }));
});
afterEach(() => {
  setQuotaUsage(processCache);
});

type Reason = 'shut' | 'restricted' | 'feature' | 'grant' | 'quota';
const ANSWER = {
  shut: { code: 'TENANT_LOCKED' },
  restricted: { code: 'TENANT_READ_ONLY' },
  feature: { code: 'NOT_FOUND' },
  grant: { code: 'FORBIDDEN' },
  quota: { code: 'QUOTA_EXCEEDED', data: { key: 'records.count', used: USED, limit: USED } },
} as const satisfies Record<Reason, unknown>;

/** Runs the gate with exactly these reasons to refuse; every other check would pass. */
async function refusedFor(reasons: readonly Reason[]) {
  const has = (reason: Reason) => reasons.includes(reason);
  const stage = has('shut') ? 'shut' : has('restricted') ? 'restricted' : 'ok';
  const ctx = context({
    stage,
    features: has('feature') ? [] : ['core'],
    limits: { 'records.count': has('quota') ? USED : USED + 1 },
  });
  const access = counted(!has('grant'));
  const asked = meta({ grant: 'customize', quota: 'records.count' });
  const refusal = await gateProcedure(ctx, asked, { access: access.access });
  return { refusal, builds: access.calls.length, quotaReads: reads.length };
}

describe('the order of the gate', () => {
  it.each<Reason>(['shut', 'restricted', 'feature', 'grant', 'quota'])(
    'one reason alone (%s) answers with its code and data',
    async (reason) => {
      expect((await refusedFor([reason])).refusal).toEqual(ANSWER[reason]);
    },
  );

  it.each<[Reason, Reason]>([
    ['shut', 'feature'],
    ['shut', 'grant'],
    ['shut', 'quota'],
    ['restricted', 'feature'],
    ['restricted', 'grant'],
    ['restricted', 'quota'],
    ['feature', 'grant'],
    ['feature', 'quota'],
    ['grant', 'quota'],
  ])('%s answers before %s', async (first, second) => {
    const { refusal, builds, quotaReads } = await refusedFor([first, second]);
    expect(refusal).toEqual(ANSWER[first]);
    // The access is built after stage and feature only, and the quota is asked last.
    expect(builds).toBe(first === 'grant' ? 1 : 0);
    expect(quotaReads).toBe(0);
  });

  it('with every reason at once the stage answers', async () => {
    const all = await refusedFor(['shut', 'feature', 'grant', 'quota']);
    expect(all).toEqual({ refusal: ANSWER.shut, builds: 0, quotaReads: 0 });
  });

  it('without a reason it passes: the access is built once, the quota read once', async () => {
    expect(await refusedFor([])).toEqual({ refusal: null, builds: 1, quotaReads: 1 });
  });

  it('the grant is asked of the context the access gave, key by key', async () => {
    const ctx = context();
    const access = counted();
    const asked: [RequestContext, string][] = [];
    const holdsGrant: GateDeps['holdsGrant'] = async (c, key) => {
      asked.push([c, key]);
      return key === 'manageMembers';
    };
    const grant = ['config.publish', 'manageMembers', 'customize'] as const;
    const deps = { access: access.access, holdsGrant };
    expect(await gateProcedure(ctx, meta({ grant }), deps)).toBeNull();
    expect(access.calls).toEqual([ctx]);
    expect(asked.map(([, key]) => key)).toEqual(['config.publish', 'manageMembers']);
    for (const [c] of asked) expect(c).toBe(access.built[0]);
  });

  it('an error of the access is thrown on, unless a check before it refused', async () => {
    const access = async () => {
      throw new Error('busy');
    };
    await expect(gateProcedure(context(), meta(), { access })).rejects.toThrow('busy');
    expect(await gateProcedure(context({ stage: 'shut' }), meta(), { access })).toEqual(
      ANSWER.shut,
    );
  });
});

describe('each check of the gate', () => {
  it('a tenant without its state is not found, a lock-exempt procedure too', async () => {
    const ctx = { ...context(), runtime: null };
    const access = counted();
    const exempt = meta({ lockExempt: true, effect: 'read' });
    expect(await gateProcedure(ctx, exempt, { access: access.access })).toEqual(ANSWER.feature);
    expect(access.calls).toEqual([]);
    expect(passesGate(ctx, exempt)).toBe(false);
  });

  it('reads features and limits from the state of the tenant, never from the copies beside it', async () => {
    const quota = meta({ quota: 'records.count' });
    const off = context({ features: [], limits: { 'records.count': USED } });
    const claimsOn = { ...off, features: ['core'] };
    expect(await gateProcedure(claimsOn, quota)).toEqual(ANSWER.feature);
    expect(passesGate(claimsOn, quota)).toBe(false);
    const on = context({ limits: { 'records.count': USED } });
    const empty = { ...on, features: [], limits: {} };
    expect(await gateProcedure(empty, quota)).toEqual(ANSWER.quota);
    expect(passesGate(empty, quota)).toBe(true);
  });

  it('lockExempt passes a shut stage, and the feature is still asked', async () => {
    const exempt = meta({ lockExempt: true });
    expect(await gateProcedure(context({ stage: 'shut' }), exempt)).toBeNull();
    expect(passesGate(context({ stage: 'shut' }), exempt)).toBe(true);
    const off = context({ stage: 'shut', features: [] });
    expect(await gateProcedure(off, exempt)).toEqual(ANSWER.feature);
    expect(passesGate(off, exempt)).toBe(false);
  });

  it('a restricted stage lets a read pass; a procedure without effect counts as a change', async () => {
    const ctx = context({ stage: 'restricted' });
    expect(await gateProcedure(ctx, meta({ effect: 'read' }))).toBeNull();
    const { effect: _, ...unclassified } = meta();
    expect(await gateProcedure(ctx, unclassified)).toEqual(ANSWER.restricted);
    expect(passesGate(ctx, unclassified)).toBe(false);
  });

  it('never reads the frozen column `locked`', async () => {
    const ctx = context({ locked: true });
    expect(await gateProcedure(ctx, meta())).toBeNull();
    expect(passesGate(ctx, meta())).toBe(true);
  });

  it('an empty grant list refuses, also who holds every grant', async () => {
    const ctx = context();
    const all = Object.fromEntries(Object.keys(ctx.grants).map((key) => [key, true]));
    const member = { ...ctx, grants: all as RequestContext['grants'] };
    expect(await gateProcedure(member, meta({ grant: [] }))).toEqual(ANSWER.grant);
    expect(passesGate(member, meta({ grant: [] }))).toBe(false);
    expect(await gateProcedure(member, meta({ grant: 'customize' }))).toBeNull();
    expect(passesGate(member, meta({ grant: 'customize' }))).toBe(true);
  });

  it('a grant list passes who holds one of its keys', async () => {
    const ctx = context();
    const member = { ...ctx, grants: { ...ctx.grants, customize: true } };
    const oneOf = meta({ grant: ['manageMembers', 'customize'] });
    expect(await gateProcedure(member, oneOf)).toBeNull();
    expect(passesGate(member, oneOf)).toBe(true);
    expect(await gateProcedure(ctx, oneOf)).toEqual(ANSWER.grant);
    expect(passesGate(ctx, oneOf)).toBe(false);
  });

  it('in observe mode a used-up quota passes and is counted with the request', async () => {
    const ctx = context({ limits: { 'records.count': USED, 'limits.enforce': 0 } });
    expect(await gateProcedure(ctx, meta({ quota: 'records.count' }))).toBeNull();
    expect(ctx.usage?.items(TENANT, new Date()).map((i) => [i.metric, i.value])).toEqual([
      ['over.records.count', 1],
    ]);
  });

  it('passesGate leaves the quota out and asks no usage', () => {
    const ctx = context({ limits: { 'records.count': USED } });
    expect(passesGate(ctx, meta({ quota: 'records.count' }))).toBe(true);
    expect(reads).toEqual([]);
  });

  it('without a tenant it skips stage, feature and quota, and keeps the grant', async () => {
    const shut = context({ stage: 'shut', features: [], limits: { 'records.count': USED } });
    for (const runtime of [null, shut.runtime]) {
      const ctx = { ...shut, tenant: null, runtime };
      const asked = meta({ scope: 'app', quota: 'records.count' });
      const access = counted(false);
      expect(await gateProcedure(ctx, asked, { access: access.access })).toBeNull();
      expect(access.calls).toEqual([ctx]);
      expect(passesGate(ctx, asked)).toBe(true);
      const granted = { ...asked, grant: 'customize' } as const;
      expect(await gateProcedure(ctx, granted, { access: access.access })).toEqual(ANSWER.grant);
      expect(passesGate(ctx, granted)).toBe(false);
    }
    expect(reads).toEqual([]);
  });
});

describe('the gate with the access of real members', () => {
  let ws: Workspace;
  beforeAll(async () => {
    ws = await crmWorkspace();
    await overrideFeatures(ws.tenantId, { 'changes.feed': true });
  }, 60_000);

  /** A role cache that counts its reads: one read is one access built. */
  function countedRoles(): { cache: RoleCache; reads: () => number } {
    const inner = createRoleCache();
    let count = 0;
    const get: RoleCache['get'] = (db, userId) => {
      count += 1;
      return inner.get(db, userId);
    };
    return { cache: { get, clear: () => inner.clear() }, reads: () => count };
  }

  /** The app with a `me.get` that keeps the context it got, and a counted role cache. */
  function watched() {
    const roles = countedRoles();
    const seen: RequestContext[] = [];
    const get = impl.me.get.handler(async ({ context: ctx }) => {
      seen.push(ctx);
      return call(procedures.me.get, undefined, { context: ctx });
    });
    const router = { ...procedures, me: { ...procedures.me, get } };
    const app = testApp({
      roles: roles.cache,
      router: router as unknown as Router<never, RequestContext>,
    });
    return { app, seen, builds: roles.reads };
  }

  const tenantProcedures = contractToJson(contract)
    .procedures.map((p) => ({ name: p.path, meta: p.meta as unknown as ProcedureMeta }))
    .filter((p) => p.meta.scope === 'tenant' && p.meta.access === undefined);

  it(
    'the handler gets the access the gate had built, once, with database and limits',
    async () => {
      const { app, seen, builds } = watched();
      const res = await app.as(ws.members.admin.session, ws.host).call('me.get');
      expect(res.status).toBe(200);
      expect(builds()).toBe(1);
      const [ctx] = seen;
      expect(ctx?.db?.tenantId).toBe(ws.tenantId);
      expect(ctx?.limits).toBe(ctx?.runtime?.limits);
      expect(ctx?.features).toBe(ctx?.runtime?.features);
      expect([ctx?.config, ctx?.schema, ctx?.policy, ctx?.store]).not.toContain(null);
      expect(ctx?.grants.customize).toBe(true);
    },
    CASE_MS,
  );

  it(
    'passesGate is gateProcedure without the quota: every procedure, role, feature and stage',
    async () => {
      const { app, seen } = watched();
      const members = {} as Record<RoleName, RequestContext>;
      for (const role of ROLE_NAMES) {
        const res = await app.as(ws.members[role].session, ws.host).call('me.get');
        expect(res.status).toBe(200);
        members[role] = seen.at(-1) as RequestContext;
      }
      expect(tenantProcedures.length).toBeGreaterThan(100);
      const wrong: string[] = [];
      const passed: Record<string, number> = {};
      let limited = false;
      for (const role of ROLE_NAMES) {
        const member = members[role];
        const runtime = member.runtime as TenantState;
        // A key with a default of its own has a limit in every tenant, far above the usage here.
        const limitOf = (key: string) => quotaLimit(runtime.limits, key);
        for (const key of QUOTA_KEYS) expect(limitOf(key) ?? 20_000, key).toBeGreaterThan(USED);
        limited ||= tenantProcedures.some(({ meta }) => meta.quota && limitOf(meta.quota) !== null);
        for (const stage of ['ok', 'restricted', 'shut'] as const) {
          for (const on of [true, false]) {
            for (const { name, meta: asked } of tenantProcedures) {
              const features = FEATURE_KEYS.filter((key) => on || key !== asked.feature);
              const billing = { ...runtime.billing, stage };
              const ctx = { ...member, features, runtime: { ...runtime, features, billing } };
              const passes = passesGate(ctx, asked);
              const gate = (await gateProcedure(ctx, asked)) === null;
              // The rule itself, written from the contract's words and not from the gate.
              const open =
                asked.lockExempt === true ||
                stage === 'ok' ||
                (stage === 'restricted' && asked.effect === 'read');
              const held =
                asked.grant === undefined ||
                [asked.grant].flat().some((key) => member.grants[key] === true);
              if (passes !== gate || gate !== (on && open && held)) {
                wrong.push(`${role} ${stage} ${on ? 'on' : 'off'} ${name}: ${passes} ${gate}`);
              }
              const cell = `${role} ${stage} ${on ? 'on' : 'off'}`;
              passed[cell] = (passed[cell] ?? 0) + (passes ? 1 : 0);
            }
          }
        }
      }
      expect(wrong).toEqual([]);
      // The cases are not all alike: the admin passes more than the others, each stage less.
      const total = tenantProcedures.length;
      const of = (cell: string) => passed[cell] as number;
      expect(of('admin ok on')).toBeGreaterThan(of('viewer ok on'));
      expect(of('viewer ok on')).toBeLessThan(total);
      for (const role of ROLE_NAMES) {
        expect(of(`${role} ok on`)).toBeGreaterThan(of(`${role} restricted on`));
        expect(of(`${role} restricted on`)).toBeGreaterThan(of(`${role} shut on`));
        expect(of(`${role} shut on`)).toBeGreaterThan(0);
        expect(of(`${role} ok off`)).toBe(0);
      }
      // Only a quota with a limit asks the usage.
      expect([...new Set(reads)]).toEqual(limited ? [ws.tenantId] : []);
    },
    CASE_MS,
  );

  it(
    'a lazy procedure gets no access before its handler asks',
    async () => {
      const roles = countedRoles();
      const seen: Record<string, unknown> = {};
      const since = impl.changes.since.handler(async ({ context: ctx }) => {
        seen.before = [roles.reads(), ctx.config, ctx.schema, ctx.policy, ctx.store];
        const built = await ctx.buildAccess?.();
        seen.after = [roles.reads(), built?.store != null, built?.grants.customize];
        return {
          cursor: 'c',
          reset: false,
          all: false,
          types: [],
          subjects: [],
          permissionsVersion: 0,
          configVersion: built?.configVersion ?? 0,
          pollSeconds: 15,
        };
      });
      const router = { ...procedures, changes: { since } };
      const app = testApp({
        roles: roles.cache,
        router: router as unknown as Router<never, RequestContext>,
      });
      const client = app.as(ws.members.admin.session, ws.host);
      expect((await client.call('changes.since', { cursor: null })).status).toBe(200);
      expect(seen).toEqual({ before: [0, null, null, null, null], after: [1, true, true] });
    },
    CASE_MS,
  );

  // Last: it changes the workspace.
  it(
    'a request refused by stage or feature builds no access; one refused by the grant builds it',
    async () => {
      const refused = async (role: RoleName, name: string, code: string, built: number) => {
        // A new app reads the tenant's state again.
        const { app, builds } = watched();
        const res = await app.as(ws.members[role].session, ws.host).call(name, {});
        expect([(res.data as { code?: string }).code, builds()], name).toEqual([code, built]);
      };
      await refused('viewer', 'builder.draftGet', 'FORBIDDEN', 1);
      const draftGet = tenantProcedures.find((p) => p.name === 'builder.draftGet');
      const feature = draftGet?.meta.feature as string;
      await overrideFeatures(ws.tenantId, { [feature]: false });
      await refused('viewer', 'builder.draftGet', 'NOT_FOUND', 0);
      await lockTenant(ws.tenantId);
      await refused('viewer', 'builder.draftGet', 'TENANT_LOCKED', 0);
    },
    CASE_MS,
  );
});
