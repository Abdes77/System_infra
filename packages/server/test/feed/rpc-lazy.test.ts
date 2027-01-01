// T06AS05: the lazy access path of the request path (`meta.access: 'lazy'`, only `changes.since`).
// A lazy procedure gets no access before its handler, only the way to build it (the same
// `withAccess`, the same request and caches); a lazy procedure with a grant is refused when the
// app is made; every other procedure still gets its access before its handler.
import { contract, contractToJson, type ProcedureMeta } from '@erp/api-contract';
import { createRoleCache, type RoleCache } from '@erp/permissions/server';
import { call, type Router } from '@orpc/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RequestContext } from '../../src/middleware/context.ts';
import { checkLazyAccess, LAZY_ACCESS_PROCEDURES, rpcStage } from '../../src/middleware/rpc.ts';
import { impl, procedures } from '../../src/procedures/index.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, ROLE_IDS, type Workspace } from '../procedures/support.ts';

const CASE_MS = 15_000;
const runtime = { get: async () => null, fresh: async () => null };
const router = procedures as unknown as Router<never, RequestContext>;
const lazy = (meta: Partial<ProcedureMeta> = {}): ProcedureMeta => ({
  feature: 'changes.feed',
  scope: 'tenant',
  effect: 'read',
  access: 'lazy',
  ...meta,
});

describe('the startup check of meta.access', () => {
  it('refuses a lazy procedure with a grant when the request path is made', () => {
    const metas = new Map([['changes/since', lazy({ grant: 'customize' })]]);
    expect(() => checkLazyAccess(metas)).toThrow(/cannot have a grant/);
    expect(() => rpcStage({ router, runtime, metas })).toThrow(/cannot have a grant/);
    const list = new Map([['changes/since', lazy({ grant: [] })]]);
    expect(() => rpcStage({ router, runtime, metas: list })).toThrow(/cannot have a grant/);
  });

  it('refuses a lazy procedure of another path or another scope', () => {
    const other = new Map([['records/list', lazy({ feature: 'core' })]]);
    expect(() => rpcStage({ router, runtime, metas: other })).toThrow(/may be lazy/);
    const app = new Map([['changes/since', lazy({ scope: 'app' })]]);
    expect(() => rpcStage({ router, runtime, metas: app })).toThrow(/scope tenant/);
  });

  it('accepts the contract, where only changes.since is lazy, and testApp makes the app', () => {
    const metas = new Map(
      contractToJson(contract).procedures.map((p) => [
        p.path.replaceAll('.', '/'),
        p.meta as unknown as ProcedureMeta,
      ]),
    );
    const lazyPaths = [...metas].filter(([, m]) => m.access !== undefined).map(([p]) => p);
    expect(lazyPaths).toEqual(['changes/since']);
    expect([...LAZY_ACCESS_PROCEDURES]).toEqual(['changes/since']);
    expect(() => checkLazyAccess(metas)).not.toThrow();
    expect(() => testApp()).not.toThrow();
  });
});

describe('the lazy access path through the app', () => {
  let ws: Workspace;
  beforeAll(async () => {
    ws = await crmWorkspace();
    await overrideFeatures(ws.tenantId, { 'changes.feed': true });
  }, 60_000);

  /** A role cache that counts its reads, so a test sees when the access was built. */
  const counted = (): { cache: RoleCache; reads: () => number } => {
    const inner = createRoleCache();
    let reads = 0;
    return {
      cache: {
        get: (db, userId) => {
          reads += 1;
          return inner.get(db, userId);
        },
        clear: () => inner.clear(),
      },
      reads: () => reads,
    };
  };
  const roleCaches: RoleCache[] = [];
  afterAll(() => {
    for (const cache of roleCaches) cache.clear();
  });

  it(
    'a lazy procedure gets no access before its handler, and builds it once when it asks',
    async () => {
      const roles = counted();
      roleCaches.push(roles.cache);
      const seen: Record<string, unknown> = {};
      const since = impl.changes.since.handler(async ({ context }) => {
        seen.config = context.config;
        seen.schema = context.schema;
        seen.policy = context.policy;
        seen.store = context.store;
        seen.grants = Object.values(context.grants).some((held) => held);
        seen.readsBefore = roles.reads();
        const build = context.buildAccess;
        if (!build) throw new Error('no buildAccess on a lazy procedure');
        const first = build();
        expect(build()).toBe(first);
        const built = await first;
        seen.readsAfter = roles.reads();
        seen.heldRoleIds = built.config?.heldRoleIds;
        seen.customize = built.grants.customize;
        seen.storeBuilt = built.store !== null && built.policy !== null;
        return {
          cursor: 'c',
          reset: false,
          all: false,
          types: [],
          subjects: [],
          permissionsVersion: 0,
          configVersion: built.configVersion,
          pollSeconds: 15,
        };
      });
      const app = testApp({
        roles: roles.cache,
        router: {
          ...procedures,
          changes: { since },
        } as unknown as Router<never, RequestContext>,
      });
      const res = await app
        .as(ws.members.admin.session, ws.host)
        .call('changes.since', { cursor: null });
      expect(res.status).toBe(200);
      expect(seen).toMatchObject({
        config: null,
        schema: null,
        policy: null,
        store: null,
        grants: false,
        readsBefore: 0,
        readsAfter: 1,
        heldRoleIds: [ROLE_IDS.admin],
        customize: true,
        storeBuilt: true,
      });
      expect((res.data as { configVersion: number }).configVersion).toBe(1);
    },
    CASE_MS,
  );

  it(
    'every other procedure still gets its access before its handler',
    async () => {
      const roles = counted();
      roleCaches.push(roles.cache);
      const seen: Record<string, unknown>[] = [];
      const get = impl.me.get.handler(async ({ context }) => {
        seen.push({
          config: context.config !== null,
          store: context.store !== null,
          buildAccess: context.buildAccess,
          reads: roles.reads(),
          customize: context.grants.customize,
        });
        return call(procedures.me.get, undefined, { context });
      });
      const app = testApp({
        roles: roles.cache,
        router: { ...procedures, me: { ...procedures.me, get } } as unknown as Router<
          never,
          RequestContext
        >,
      });
      const res = await app.as(ws.members.admin.session, ws.host).call('me.get');
      expect(res.status).toBe(200);
      expect(seen).toEqual([
        { config: true, store: true, buildAccess: undefined, reads: 1, customize: true },
      ]);
      // The grant check of a procedure with a grant reads the access built before it: a member
      // without `customize` is refused, the admin is not.
      const draft = await app.as(ws.members.viewer.session, ws.host).call('builder.draftGet');
      expect(draft.status).toBe(403);
      const own = await app.as(ws.members.admin.session, ws.host).call('builder.draftGet');
      expect(own.status).toBe(200);
    },
    CASE_MS,
  );
});
