// The access of a request with an API key (docs/design/part-09.md 2.9; step T09AS04): the role of
// the published configuration as a service, with no user, grant, draft or totals memory, and the
// public handlers that answer with it. Nothing mounts it yet, so the handlers are called
// with the context `withKeyAccess` makes. The tenants are on the seeded CRM template.
import { contract, publicPaths } from '@erp/api-contract';
import { type ConfigObject, effectiveConfig, rolesOf } from '@erp/config';
import { commitVersion, getPublished, loadConfigInput } from '@erp/config/server';
import { getTenantDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { buildServicePolicy } from '@erp/permissions';
import { createTotalsMemory } from '@erp/records';
import { effectivePolicy } from '@erp/records/model';
import { type AnyProcedure, call } from '@orpc/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { withKeyAccess } from '../../src/api-keys/access.ts';
import type { ApiPrincipal } from '../../src/api-keys/credentials.ts';
import { PREVIEW_HEADER, setTotalsMemoryForTests, withAccess } from '../../src/context.ts';
import {
  accessContext,
  baseContext,
  noGrants,
  type RequestContext,
  tenantContext,
} from '../../src/middleware/context.ts';
import { procedures } from '../../src/procedures/index.ts';
import { seedTenant, testApp } from '../../src/testing.ts';
import {
  AMOUNT,
  answer,
  crmWorkspace,
  DEAL,
  LIMITED_ROLE,
  NAME,
  objectOf,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const LINE = objectOf('record_type', 'quote_line').id;
const UNIT_PRICE = objectOf('field', 'unit_price', LINE).id;
const LINE_AMOUNT = objectOf('field', 'amount', LINE).id;

/** Reads and changes only the deals it owns. */
const OWN_ROLE = '0190f300-0000-7000-8000-00000000c401';
/** A role a test changes and removes. */
const MOVING_ROLE = '0190f300-0000-7000-8000-00000000c402';
/** A role of tenant B alone. */
const B_ROLE = '0190f300-0000-7000-8000-00000000c403';
/** Never sees the price of a quote line, so not the amount computed from it either. */
const PRICELESS_ROLE = '0190f300-0000-7000-8000-00000000c404';

const mine = {
  allow: true,
  when: { v: 1, root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } } },
};
const role = (id: string, key: string, rules: Record<string, unknown>, grants = {}) =>
  ({
    id,
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants, rules },
  }) as unknown as ConfigObject;
const movingRules = (amount?: 'hidden') => ({
  [DEAL]: { read: { allow: true }, ...(amount ? { fields: { [AMOUNT]: amount } } : {}) },
});

interface Row {
  id: string;
  ownerId: string | null;
  createdBy: string | null;
  version: number;
  values: Record<string, unknown>;
}

const app = testApp();
let a: Workspace;
let b: Workspace;
let adminDeal: Row;

const principal = (roleId: string): ApiPrincipal => {
  const id = newId();
  return {
    kind: 'api_key',
    id,
    name: 'Test key',
    roleId,
    expiresAt: null,
    rate: { kind: 'key', id },
    meter: 'api_key_calls',
    requestIdPrefix: `apikey:${id}`,
  };
};

/** The context of a request on the tenant's host before its credential is known. */
async function contextOf(tenantId: string, headers = new Headers()): Promise<RequestContext> {
  const found = await platformApi().tenant_runtime(tenantId);
  if (!found) throw new Error('no such tenant');
  const runtime = { ...found, billing: await platformApi().billing_state(tenantId) };
  return {
    ...baseContext({
      requestId: newId(),
      scope: 'tenant',
      host: 'keys.test',
      tenant: {
        id: tenantId,
        name: 'Keys',
        subdomain: 'keys',
        host: 'keys.test',
        databaseId: runtime.databaseId,
        region: 'eu',
        branding: {},
      },
      headers,
      auth: undefined,
      usage: undefined,
      rateStore: undefined,
    }),
    apiKey: null,
    runtime,
    features: runtime.features,
    limits: runtime.limits,
    db: getTenantDb(tenantId),
  };
}

async function keyContext(
  roleId: string,
  ws: Workspace = a,
  key: ApiPrincipal = principal(roleId),
): Promise<RequestContext> {
  const ctx = await withKeyAccess(await contextOf(ws.tenantId), key);
  if (ctx === 'role_gone') throw new Error('role_gone');
  return ctx;
}

/** Publishes the tenant's own objects as `change` makes them. */
async function publish(
  ws: Workspace,
  change: (objects: ConfigObject[]) => ConfigObject[],
): Promise<number> {
  const published = await getPublished(ws.db);
  if (!published) throw new Error('no published version');
  const doc = published.doc as { schemaVersion: number; objects: ConfigObject[] };
  await commitVersion(
    ws.db,
    { userId: null, staffId: null, requestId: 'api-keys-access-test' },
    {
      source: 'upgrade',
      expectedVersion: published.version,
      pins: published.pins,
      doc: { ...doc, objects: change(doc.objects) },
    },
  );
  return published.version + 1;
}

const deal = (name: string) => ({
  [NAME]: name,
  [STAGE]: 'lead',
  [AMOUNT]: { amount: 1234, currency: 'EUR' },
});
const admin = (path: string, input?: unknown) =>
  app.as(a.members.admin.session, a.host).call(path, input);

beforeAll(async () => {
  a = await crmWorkspace('standard', [
    role(OWN_ROLE, 'x_own', {
      [DEAL]: { read: mine, create: { allow: true }, update: mine, delete: mine },
    }),
    role(MOVING_ROLE, 'x_moving', movingRules()),
    role(PRICELESS_ROLE, 'x_priceless', {
      [LINE]: { read: { allow: true }, fields: { [UNIT_PRICE]: 'hidden' } },
    }),
  ]);
  b = await crmWorkspace('standard', [role(B_ROLE, 'x_only_b', movingRules())]);
  const created = await answer<Row>(
    admin('records.create', { typeId: DEAL, values: deal('Admin deal') }),
  );
  expect(created.status, JSON.stringify(created.data)).toBe(200);
  adminDeal = created.data;
}, 120_000);
afterEach(() => setTotalsMemoryForTests(null));

describe('withKeyAccess', () => {
  it('holds the role’s access and nothing of a person', async () => {
    const key = principal(LIMITED_ROLE);
    const base = await contextOf(a.tenantId);
    const before = { ...base };
    const ctx = await withKeyAccess(base, key);
    if (ctx === 'role_gone') throw new Error(ctx);
    expect(ctx.apiKey).toBe(key);
    expect(ctx).toMatchObject({ user: null, session: null, config: null, attributesHash: '' });
    expect(ctx.grants).toEqual(noGrants());
    expect(ctx.actor).toEqual({ userId: null, staffId: null, requestId: ctx.actor.requestId });
    expect(ctx.actor.requestId).toMatch(new RegExp(`^apikey:${key.id}:${UUID}$`));
    expect(ctx.configVersion).toBe((await getPublished(a.db))?.version);
    expect(ctx).toMatchObject({
      requestId: base.requestId,
      tenant: { id: a.tenantId },
      features: base.features,
    });
    expect(base).toEqual(before);
    // Another call is another request id.
    const again = await keyContext(LIMITED_ROLE, a, key);
    expect(again.actor.requestId).not.toBe(ctx.actor.requestId);
  });

  it('a role with every grant gives none', async () => {
    const ctx = await keyContext(ROLE_IDS.admin);
    expect(Object.values(ctx.grants)).not.toContain(true);
    expect(ctx.grants).toEqual(noGrants());
  });

  it('drops whatever a member’s context held', async () => {
    const userId = a.members.admin.userId;
    const person = await withAccess(
      {
        ...(await contextOf(a.tenantId)),
        user: { id: userId, email: 'admin@example.test', name: 'Admin' },
        session: { userId } as RequestContext['session'],
        actor: { userId, staffId: null, requestId: 'r' },
      },
      new Request('https://keys.test/'),
    );
    expect(person.grants.customize).toBe(true);
    const ctx = await withKeyAccess(
      {
        ...person,
        drawn: person.config ?? undefined,
        attributesHash: 'x',
        buildAccess: async () => person,
      },
      principal(LIMITED_ROLE),
    );
    if (ctx === 'role_gone') throw new Error(ctx);
    expect(ctx).toMatchObject({ user: null, session: null, config: null, attributesHash: '' });
    expect(ctx.drawn).toBeUndefined();
    expect(ctx.buildAccess).toBeUndefined();
    expect(ctx.grants).toEqual(noGrants());
    expect(ctx.actor.userId).toBeNull();
    expect((await accessContext(ctx).store.get(DEAL, adminDeal.id))?.values).not.toHaveProperty(
      AMOUNT,
    );
  });

  it('the policy is the service policy made effective: a computed field over a hidden one is hidden', async () => {
    const { policy, schema } = accessContext(await keyContext(PRICELESS_ROLE));
    expect(policy.types[LINE]?.hidden).toEqual(expect.arrayContaining([UNIT_PRICE, LINE_AMOUNT]));
    expect(effectivePolicy(policy, schema)).toEqual(policy);
    const effective = effectiveConfig(await loadConfigInput(a.tenantId));
    const built = buildServicePolicy(rolesOf(effective, [PRICELESS_ROLE]));
    expect(built.types[LINE]?.hidden).toEqual([UNIT_PRICE]);
    expect(policy).toEqual(effectivePolicy(built, schema));
  });

  it('a role that never was, a role of tenant B, a tenant without a configuration: role_gone', async () => {
    const ask = async (tenantId: string, roleId: string) =>
      withKeyAccess(await contextOf(tenantId), principal(roleId));
    expect(await ask(a.tenantId, newId())).toBe('role_gone');
    expect(await ask(a.tenantId, B_ROLE)).toBe('role_gone');
    expect(await ask(b.tenantId, B_ROLE)).not.toBe('role_gone');
    const bare = await seedTenant({
      subdomain: unique('bare'),
      plan: 'standard',
      users: [`${unique('owner')}@example.test`],
    });
    expect(await ask(bare.tenantId, ROLE_IDS.admin)).toBe('role_gone');
  });

  it('a context without a tenant or database is a mistake of the caller', async () => {
    const ctx = await contextOf(a.tenantId);
    for (const part of [{ tenant: null }, { db: null }]) {
      await expect(withKeyAccess({ ...ctx, ...part }, principal(LIMITED_ROLE))).rejects.toThrow(
        'no tenant',
      );
    }
  });

  it('a draft is never used, a published change is by the next call, a removed role is gone', async () => {
    const amountSeen = async (headers?: Headers) => {
      const ctx = await withKeyAccess(await contextOf(a.tenantId, headers), principal(MOVING_ROLE));
      if (ctx === 'role_gone') return ctx;
      const row = await accessContext(ctx).store.get(DEAL, adminDeal.id);
      return Object.hasOwn(row?.values ?? {}, AMOUNT);
    };
    expect(await amountSeen()).toBe(true);

    const opened = await answer<{ draft: { rev: number } }>(admin('builder.draftGet'));
    expect(opened.status, JSON.stringify(opened.data)).toBe(200);
    const drafted = await answer<{ rev: number; baseVersion: number; issues: unknown[] }>(
      admin('builder.draftApply', {
        expectedRev: opened.data.draft.rev,
        ops: [
          {
            op: 'update',
            id: MOVING_ROLE,
            body: { name: { en: 'x_moving' }, grants: {}, rules: movingRules('hidden') },
          },
        ],
      }),
    );
    expect(drafted.status, JSON.stringify(drafted.data)).toBe(200);
    expect(drafted.data.issues).toEqual([]);
    expect(await amountSeen()).toBe(true);
    // Nor when the request asks for a preview.
    expect(await amountSeen(new Headers({ [PREVIEW_HEADER]: 'live' }))).toBe(true);

    const published = await answer(
      admin('builder.publish', {
        baseVersion: drafted.data.baseVersion,
        expectedRev: drafted.data.rev,
      }),
    );
    expect(published.status, JSON.stringify(published.data)).toBe(200);
    expect(await amountSeen()).toBe(false);

    const version = await publish(a, (objects) => objects.filter((o) => o.id !== MOVING_ROLE));
    expect(await amountSeen()).toBe('role_gone');
    expect((await keyContext(LIMITED_ROLE)).configVersion).toBe(version);
  });
});

describe('the record store of a key', () => {
  it('"own records" match nothing, not even a record the key made', async () => {
    const { store } = accessContext(await keyContext(OWN_ROLE));
    const made = await store.create(DEAL, { values: deal('Made by the own role') });
    expect(made.ownerId).toBeNull();
    expect((await store.list({ typeId: DEAL })).rows).toEqual([]);
    for (const id of [made.id, adminDeal.id]) {
      expect(await store.get(DEAL, id)).toBeNull();
      await expect(
        store.update(DEAL, id, { expectedVersion: 1, values: { [NAME]: 'x' } }),
      ).rejects.toThrow();
      await expect(store.remove(DEAL, id, { expectedVersion: 1 })).rejects.toThrow();
    }
    const still = await answer<Row>(admin('records.get', { typeId: DEAL, id: made.id }));
    expect(still.data).toMatchObject({ version: 1, values: { [NAME]: 'Made by the own role' } });
  });

  it('a record it makes has no owner, and the audit row names the key and no user', async () => {
    const key = principal(ROLE_IDS.sales);
    const ctx = await keyContext(ROLE_IDS.sales, a, key);
    const made = await accessContext(ctx).store.create(DEAL, { values: deal('Made by a key') });
    expect(made).toMatchObject({ ownerId: null, createdBy: null });
    const audit = await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
      const rows = await c.query<Record<string, unknown>>(
        `select actor_user_id::text, actor_staff_id::text, request_id from tenant.audit_log
          where tenant_id = $1::uuid and object_id = $2`,
        [a.tenantId, made.id],
      );
      await c.query('commit');
      return rows;
    });
    expect(audit).toEqual([
      { actor_user_id: null, actor_staff_id: null, request_id: ctx.actor.requestId },
    ]);
    expect(ctx.actor.requestId).toMatch(new RegExp(`^apikey:${key.id}:${UUID}$`));
  });

  it('has no totals memory, while a member’s request of the same tenant uses it', async () => {
    const memory = createTotalsMemory();
    const used = [vi.spyOn(memory, 'run'), vi.spyOn(memory, 'read'), vi.spyOn(memory, 'write')];
    const uses = () => used.reduce((n, spy) => n + spy.mock.calls.length, 0);
    setTotalsMemoryForTests(memory);
    const query = { typeId: DEAL, measures: [{ fn: 'count' as const }] };
    const base = await contextOf(a.tenantId);
    const features = [...new Set([...base.features, 'changes.feed'])];
    const withFeed = { ...base, features };

    const ctx = await withKeyAccess(withFeed, principal(ROLE_IDS.admin));
    if (ctx === 'role_gone') throw new Error(ctx);
    await call(procedures.records.totals, query, { context: ctx });
    expect(uses()).toBe(0);

    const member = await withAccess(
      { ...withFeed, user: { id: a.members.admin.userId, email: '', name: '' } },
      new Request('https://keys.test/'),
    );
    await accessContext(member).store.totals(query);
    expect(uses()).toBeGreaterThan(0);
  });
});

describe('the handlers', () => {
  it('totals with `convert` answer a key from its role’s own store: converted, or refused as without', async () => {
    const query = { typeId: DEAL, measures: [{ fn: 'sum' as const, field: AMOUNT }] };
    const convert = { currency: 'EUR' };
    const ask = async (roleId: string, input: typeof query & { convert?: typeof convert }) => {
      const context = await keyContext(roleId);
      const features = [...context.features, 'money.currencies'];
      return call(procedures.records.totals, input, { context: { ...context, features } });
    };
    const plain = await ask(ROLE_IDS.admin, query);
    expect(plain.conversion).toBeUndefined();
    const converted = await ask(ROLE_IDS.admin, { ...query, convert });
    expect(converted.conversion).toMatchObject({ currency: 'EUR', rates: {}, missing: [] });
    expect(converted.groups).toEqual(plain.groups);
    // The limited role never sees the amount: `convert` changes nothing about that.
    const refusal = (input: typeof query & { convert?: typeof convert }) =>
      ask(LIMITED_ROLE, input).then(
        () => 'answered',
        (e: { code?: string; data?: unknown }) => ({ code: e.code, data: e.data }),
      );
    const refused = await refusal(query);
    expect(refused).toMatchObject({ code: 'VALIDATION' });
    expect(await refusal({ ...query, convert })).toEqual(refused);
  });

  it('each public one answers with a key’s context', async () => {
    const context = await keyContext(ROLE_IDS.admin);
    const { records } = procedures;
    const options = { context };
    const answered = new Set<string>();
    const word = `Keyword${newId().slice(-8)}`;

    const made = await call(records.create, { typeId: DEAL, values: deal(word) }, options);
    answered.add('records.create');
    expect(made).toMatchObject({ ownerId: null, version: 1 });
    const at = { typeId: DEAL, id: made.id };
    expect((await call(records.get, at, options))?.values[NAME]).toBe(word);
    answered.add('records.get');
    const listed = await call(records.list, { typeId: DEAL }, options);
    expect(listed.rows.map((r) => r.id)).toEqual(expect.arrayContaining([made.id, adminDeal.id]));
    answered.add('records.list');
    const totals = await call(
      records.totals,
      { typeId: DEAL, measures: [{ fn: 'count' }] },
      options,
    );
    expect(totals.groups[0]?.values[0]).toBe(listed.rows.length);
    answered.add('records.totals');
    expect(await call(records.labels, { typeId: DEAL, ids: [made.id] }, options)).toEqual({
      [made.id]: word,
    });
    answered.add('records.labels');
    const found = await call(records.search, { query: word }, options);
    expect(found.rows.map((r) => r.id)).toEqual([made.id]);
    answered.add('records.search');
    const updated = await call(
      records.update,
      { ...at, expectedVersion: 1, values: { [NAME]: `${word} two` } },
      options,
    );
    expect(updated.version).toBe(2);
    answered.add('records.update');
    expect(await call(records.remove, { ...at, expectedVersion: 2 }, options)).toEqual({
      id: made.id,
    });
    answered.add('records.remove');
    expect(await call(records.get, at, options)).toBeNull();

    const self = await call(procedures.publicApi.self, undefined, options);
    expect(self).toMatchObject({ role: { id: ROLE_IDS.admin }, tenant: { id: a.tenantId } });
    answered.add('publicApi.self');
    const { recordTypes } = await call(procedures.publicApi.schema, undefined, options);
    expect(recordTypes.map((t) => t.id)).toContain(DEAL);
    answered.add('publicApi.schema');

    // Every public procedure of the contract is among them.
    expect([...answered].sort()).toEqual(publicPaths(contract).sort());
  });

  it('they hide what the role hides and refuse what it may not do', async () => {
    const context = await keyContext(LIMITED_ROLE);
    const row = await call(procedures.records.get, { typeId: DEAL, id: adminDeal.id }, { context });
    expect(row?.values).toHaveProperty(NAME, 'Admin deal');
    const list = await call(procedures.records.list, { typeId: DEAL }, { context });
    expect(JSON.stringify([row, list])).not.toContain(AMOUNT);
    await expect(
      call(
        procedures.records.remove,
        { typeId: DEAL, id: adminDeal.id, expectedVersion: 1 },
        {
          context,
        },
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('tenantContext throws for a key; accessContext throws when a part is missing', async () => {
    const ctx = await keyContext(ROLE_IDS.admin);
    expect(() => tenantContext(ctx)).toThrow('without a tenant, member, session or access');
    expect(accessContext(ctx)).toBe(ctx);
    for (const part of ['tenant', 'db', 'runtime', 'schema', 'policy', 'store'] as const) {
      expect(() => accessContext({ ...ctx, [part]: null }), part).toThrow('without a tenant');
    }
  });

  it('no private handler of scope tenant answers a key’s context', async () => {
    const context = await keyContext(ROLE_IDS.admin);
    const open = new Set(publicPaths(contract));
    const outcomes: Record<string, string> = {};
    const errors = new Proxy(
      {},
      { get: (_, code) => () => new Error(`contract error ${String(code)}`) },
    );
    const walk = async (node: unknown, path: string[]): Promise<void> => {
      const def = (node as AnyProcedure)['~orpc'] as AnyProcedure['~orpc'] | undefined;
      if (!def) {
        for (const [key, child] of Object.entries(node as object))
          await walk(child, [...path, key]);
        return;
      }
      const name = path.join('.');
      if ((def.meta as { scope?: string }).scope !== 'tenant' || open.has(name)) return;
      try {
        await def.handler({
          input: {},
          context,
          errors,
          path,
          procedure: node,
          signal: undefined,
          lastEventId: undefined,
        } as never);
        outcomes[name] = 'answered';
      } catch (error) {
        outcomes[name] = String((error as Error).message);
      }
    };
    await walk(procedures, []);
    const refused = 'a tenant procedure was called without a tenant, member, session or access';
    expect(Object.keys(outcomes).length).toBeGreaterThan(100);
    expect(
      Object.fromEntries(Object.entries(outcomes).filter(([, message]) => message !== refused)),
    ).toEqual({
      // Its own check, before the access of a lazy procedure is built.
      'changes.since': 'changes.since was called without a tenant, member or database',
      // Takes no context: the function list of the formula language, the same for everyone.
      'formulas.functions': 'answered',
      // Their own check, the first line of each handler (`personalCaller`): a key is no member, and
      // gets the contract's plain refusal, as a visitor of the portal does, before a statement is
      // sent (`outside 2` of packages/server/test/personal/layout-attacks.test.ts).
      'personal.admin.reset': 'Not allowed',
      'personal.layout.change': 'Not allowed',
      'personal.layout.reset': 'Not allowed',
      'personal.layout.undo': 'Not allowed',
      // `personalCaller` comes first in each and refuses who is no member as `FORBIDDEN`, with the
      // contract's plain message: a key has a role and no person, so no pages of its own.
      'personal.pages.create': 'Not allowed',
      'personal.pages.get': 'Not allowed',
      'personal.pages.list': 'Not allowed',
      'personal.pages.remove': 'Not allowed',
      'personal.pages.update': 'Not allowed',
    });
  });
});
