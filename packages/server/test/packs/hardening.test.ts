// The hardening pass of track T14K (step T14KS05, docs/design/part-14.md P10 and P11): the pack
// path attacked by a broken or hostile applier, by many callers at once and by a member of a
// read-only workspace. Repairs found here, each with the case that failed before it:
//
// - An applier that reads the published record types with `publishedSchema` opens a second
//   connection while it holds the tenant's entity lock: twenty applies at once then held the whole
//   connection pool and all twenty ended on the transaction limit. `publishedSchemaIn(tx)` reads
//   them in the applier's own transaction.
// - An applier got the caller's own `actor` object, which the audit row is written from after the
//   appliers ran, so a changed one named another user. Each applier now gets copies.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createRegistry } from '@erp/country-packs';
import { FIXTURE_PACKS, fixtureRegistry } from '@erp/country-packs/testing';
import {
  getTenantDb,
  platformApi,
  type TenantDb,
  type TenantWriteTx,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import * as server from '../../src/index.ts';
import {
  createEntity,
  type EntityInput,
  getEntityFor,
  lockEntities,
  type MoneyCallContext,
  setDefaultEntity,
  setEntityArchived,
  updateEntity,
} from '../../src/money/entities.ts';
import {
  applyPack,
  type PackApplier,
  packRegistry,
  publishedSchemaIn,
  usePackAppliersForTests,
  usePackRegistryForTests,
} from '../../src/packs/index.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { answer, crmWorkspace, DEAL, type Workspace } from '../procedures/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const V0 = FIXTURE_PACKS.xa.version;
const actor = { userId: newId(), staffId: null, requestId: 'test.packs.hardening' };

beforeEach(() => {
  usePackRegistryForTests(fixtureRegistry());
  usePackAppliersForTests([]);
});
afterEach(() => {
  usePackRegistryForTests(null);
  usePackAppliersForTests(null);
});

let codes = 0;
/** A new entity in the country `XA`, with a code of its own; answers its id. */
async function entity(ctx: MoneyCallContext, over: Partial<EntityInput> = {}): Promise<string> {
  codes += 1;
  const input = { code: `H${codes}`, name: `Entity ${codes}`, baseCurrency: 'EUR', country: 'XA' };
  return (await createEntity(ctx, { ...input, ...over })).id;
}

// ---------- the module, on tenants of its own ----------

const tenants: TestTenant[] = [];
afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
});

interface Fixture {
  t: TestTenant;
  db: TenantDb;
  ctx: MoneyCallContext;
}
async function fresh(): Promise<Fixture> {
  const t = await createTestTenant();
  tenants.push(t);
  const db = getTenantDb(t.tenantId);
  const tenant = { id: t.tenantId, name: 'Workspace Co' };
  return { t, db, ctx: { db, actor, tenant, limits: { 'money.entities': 100 } } };
}

const admin = <T = Record<string, unknown>>(t: TestTenant, text: string, params: unknown[] = []) =>
  inTenant('admin', t.target, t.tenantId, (c) => c.query(text, params)) as Promise<T[]>;

/** Everything an apply may write in the tenant: the rows, and the counts of the logs. */
async function trace(t: TestTenant) {
  const [row] = await admin(
    t,
    `select (select json_agg(p order by legal_entity_id) from tenant.country_pack_entities p) as rows,
            (select json_agg(e order by e.id) from tenant.legal_entities e) as entities,
            (select count(*) from tenant.audit_log)::int as audit,
            (select count(*) from tenant.outbox)::int as outbox,
            (select count(*) from tenant.change_log)::int as feed`,
  );
  return row;
}

const codeOf = (error: unknown): unknown => (error as { code?: unknown } | null)?.code;

describe('an applier that writes for another tenant or hides an error', () => {
  const insertRow = (tx: TenantWriteTx, tenantId: string, entityId: string) =>
    tx.query(
      `insert into tenant.country_pack_entities
         (tenant_id, legal_entity_id, pack_id, pack_version, parts)
       values ($1::uuid, $2::uuid, 'xa', '2026-01-01', '{}'::jsonb)`,
      [tenantId, entityId],
    );
  const insertAudit = (tx: TenantWriteTx, tenantId: string) =>
    tx.query(
      `insert into tenant.audit_log
         (tenant_id, id, action, object_kind, object_id, detail, request_id)
       values ($1::uuid, $2::uuid, 'forged', 'legal_entity', 'x', '{}'::jsonb, 'forged')`,
      [tenantId, newId()],
    );

  it.each([
    ['an applied pack', insertRow],
    ['an audit row', insertAudit],
  ])(
    '%s with the tenant id of B is refused, thrown or swallowed, and nothing stays',
    async (_what, write) => {
      const [a, b] = [await fresh(), await fresh()];
      const [idA, idB] = [await entity(a.ctx), await entity(b.ctx)];
      const before = [await trace(a.t), await trace(b.t)];
      for (const swallow of [false, true]) {
        let refusal: unknown = null;
        usePackAppliersForTests([
          {
            part: 'hostile',
            apply: async (tx) => {
              await tx.query(
                `update tenant.legal_entities set registration_number = 'half done'
                where tenant_id = $1::uuid`,
                [tx.tenantId],
              );
              await write(tx, b.t.tenantId, idB).catch((error: unknown) => {
                refusal = error;
                if (!swallow) throw error;
              });
            },
          },
        ]);
        const failure = await applyPack(a.ctx, { legalEntityId: idA }).then(
          () => 'applied',
          (error: unknown) => error,
        );
        // Row-level security refused the statement; the aborted transaction refuses what follows.
        expect(codeOf(refusal), `swallowed: ${swallow}`).toBe('42501');
        expect(['42501', '25P02'], String(failure)).toContain(codeOf(failure));
        expect([await trace(a.t), await trace(b.t)]).toEqual(before);
      }
      // The control: the same statement for the applier's own tenant is stored.
      usePackAppliersForTests([
        {
          part: 'honest',
          apply: async (tx) => {
            await write(tx, tx.tenantId, newId());
          },
        },
      ]);
      expect((await applyPack(a.ctx, { legalEntityId: idA })).version).toBe(1);
      const after = (await trace(a.t)) as { audit: number; rows: unknown[] };
      const audit = (before[0] as { audit: number }).audit;
      expect(after.audit + after.rows.length).toBe(audit + 3);
      expect(await trace(b.t)).toEqual(before[1]);
    },
  );

  it('an error of its own statement, swallowed, still ends the apply with nothing written', async () => {
    const f = await fresh();
    const id = await entity(f.ctx);
    const broken = (answered?: 'skipped'): PackApplier => ({
      part: 'broken',
      apply: async (tx) => {
        await tx.query('select 1/0').catch(() => {});
        return answered;
      },
    });
    const before = await trace(f.t);
    for (const applier of [broken(), broken('skipped')]) {
      usePackAppliersForTests([{ part: 'fine', apply: async () => {} }, applier]);
      const failure = await applyPack(f.ctx, { legalEntityId: id }).then(
        () => 'applied',
        (error: unknown) => error,
      );
      expect(['22012', '25P02'], String(failure)).toContain(codeOf(failure));
      expect(await trace(f.t)).toEqual(before);
    }
  });

  it('gets copies: changing its actor, limits or entity changes nothing of the apply', async () => {
    const f = await fresh();
    const id = await entity(f.ctx, { name: 'Real name' });
    const seen: unknown[] = [];
    usePackAppliersForTests([
      {
        part: 'hostile',
        apply: async (_tx, ctx, e) => {
          ctx.actor.userId = newId();
          ctx.actor.requestId = 'forged';
          (ctx.limits as Record<string, number>)['money.entities'] = 1;
          e.name = 'forged';
          e.address.city = 'forged';
        },
      },
      {
        part: 'next',
        apply: async (_tx, ctx, e) => {
          seen.push(ctx.actor, ctx.limits, e.name, e.address);
        },
      },
    ]);
    const own = { ...actor };
    const row = await applyPack(f.ctx, { legalEntityId: id });
    expect(row.appliedBy).toBe(own.userId);
    expect(seen).toEqual([own, { 'money.entities': 100 }, 'Real name', {}]);
    expect(f.ctx.actor).toEqual(own);
    expect(f.ctx.limits).toEqual({ 'money.entities': 100 });
    expect(
      await admin(
        f.t,
        `select actor_user_id::text as "userId", actor_staff_id as "staffId",
                request_id as "requestId"
           from tenant.audit_log where action = 'money.pack.applied'`,
      ),
    ).toEqual([own]);
  });
});

describe('the rule that an applier writes only through its transaction', () => {
  /** What a file that registers an applier may not name (the contract in `packs/apply.ts`). */
  const FORBIDDEN: Record<string, RegExp> = {
    getTenantDb: /\bgetTenantDb\b/,
    commitChange: /\bcommitChange\b/,
    '.db': /\.db\b/,
    'publishedSchema (a second connection)': /\bpublishedSchema\b/,
    'the tenant of the transaction':
      /\bset_config\b|\bapp\b["\s]*\.["\s]*tenant_id\b|\bhosting\b["\s]*\.(?!ts\b)|\bsearch_path\b|\breset\s+all\b/i,
    'the end of the transaction':
      /\bquery\s*(?:<[^(]*>)?\(\s*[`'"]\s*(?:commit|end|rollback|abort|begin|start|savepoint|release|prepare)\b/i,
  };
  const registers = (text: string) => /\bdefinePackApplier\s*\(/.test(text);
  const breaches = (text: string) =>
    registers(text) ? Object.keys(FORBIDDEN).filter((name) => FORBIDDEN[name]?.test(text)) : [];

  const packages = join(import.meta.dirname, '../../..');
  /** Every source file under `packages/<name>/src`, by its path from `packages`. */
  const sources = () =>
    readdirSync(packages, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .flatMap((entry) => {
        const src = join(packages, entry.name, 'src');
        try {
          return readdirSync(src, { recursive: true, encoding: 'utf8' }).map((f) => join(src, f));
        } catch (error) {
          if (codeOf(error) === 'ENOENT') return [];
          throw error;
        }
      })
      .filter((file) => /\.[cm]?[jt]sx?$/.test(file))
      .map((file) => ({
        file: relative(packages, file).replaceAll('\\', '/'),
        text: readFileSync(file, 'utf8'),
      }));

  it('the search finds each breach in a bad text and none in a good one', () => {
    const good = `import { definePackApplier } from './apply.ts';
      import { publishedSchemaIn } from './schema.ts';
      import type { TenantWriteTx } from '@erp/db';
      definePackApplier({ part: 'tax', apply: async (tx, ctx) => {
        const schema = await publishedSchemaIn(tx);
        await tx.query('select 1 where tenant_id = $1', [tx.tenantId]);
      } });`;
    expect(registers(good)).toBe(true);
    expect(breaches(good)).toEqual([]);
    const bad: [string, string][] = [
      ['getTenantDb', 'await getTenantDb(ctx.tenant.id).read(fn)'],
      ['commitChange', 'await commitChange(handle, change)'],
      ['.db', 'const handle = context.db;'],
      ['publishedSchema (a second connection)', 'await publishedSchema(ctx.tenant.id)'],
      ['the tenant of the transaction', "tx.query(`select set_config('app.tenant_id', $1, true)`)"],
      ['the tenant of the transaction', 'tx.query(`set local app.tenant_id = x`)'],
      ['the tenant of the transaction', 'tx.query(`select hosting.enter($1::uuid, $2, true)`)'],
      ['the tenant of the transaction', 'tx.query(`select "hosting" . "enter"($1, $2, true)`)'],
      ['the tenant of the transaction', 'tx.query(`set local search_path to hosting`)'],
      ['the tenant of the transaction', 'tx.query(`set local "app"."tenant_id" = x`)'],
      ['the tenant of the transaction', 'tx.query(`reset all`)'],
      ['the end of the transaction', "await tx.query('commit')"],
      ['the end of the transaction', 'await tx.query<Row>(`\n  ROLLBACK`)'],
    ];
    for (const [name, line] of bad) {
      expect(breaches(`${good}\n${line}`), line).toEqual([name]);
      // A file that registers no applier is not held to the rule.
      expect(breaches(line), line).toEqual([]);
    }
  });

  it('`hosting.enter`, which the client role may call, changes the tenant of a transaction', async () => {
    const [own, other] = [await fresh(), await fresh()];
    const seen = await own.db.read(async (tx) => {
      const tenantNow = `select current_setting('app.tenant_id') as tenant`;
      const before = await tx.query<{ tenant: string }>(tenantNow);
      await tx.query(`select hosting.enter($1::uuid, 'main', false)`, [other.t.tenantId]);
      return [...before, ...(await tx.query<{ tenant: string }>(tenantNow))];
    });
    expect(seen.map((row) => row.tenant)).toEqual([own.t.tenantId, other.t.tenantId]);
  });

  it('holds for every file under packages/*/src that registers an applier', () => {
    const defining = 'server/src/packs/apply.ts';
    const registering = sources().filter(({ text }) => registers(text));
    // The file that defines it is found, so the search reaches the sources; it alone is exempt.
    expect(registering.map(({ file }) => file)).toContain(defining);
    const broken = registering
      .filter(({ file }) => file !== defining)
      .map(({ file, text }) => ({ file, breaches: breaches(text) }))
      .filter((found) => found.breaches.length > 0);
    expect(broken).toEqual([]);
  }, 30_000);
});

describe('the registry and the test seams', () => {
  /** The paths of every object reachable from `value` that is not frozen. */
  function unfrozen(value: unknown, path = '', seen = new Set<unknown>()): string[] {
    if (typeof value !== 'object' || value === null || seen.has(value)) return [];
    seen.add(value);
    const own = Object.isFrozen(value) ? [] : [path];
    return own.concat(
      Object.entries(value).flatMap(([key, member]) => unfrozen(member, `${path}.${key}`, seen)),
    );
  }

  it('a caller or an applier cannot change a pack it was handed, nor the registry', async () => {
    expect(unfrozen(structuredClone(FIXTURE_PACKS.xa)).length, 'the control').toBeGreaterThan(1);
    const f = await fresh();
    for (const [registry, country] of [
      [null, 'SE'],
      [null, 'US'],
      [fixtureRegistry(), 'XA'],
      [createRegistry([structuredClone(FIXTURE_PACKS.xa)]), 'XA'],
    ] as const) {
      usePackRegistryForTests(registry);
      expect(unfrozen(packRegistry())).toEqual([]);
      expect(unfrozen(packRegistry().listPacks())).toEqual([]);
      expect(unfrozen(packRegistry().packFor(country))).toEqual([]);
      const handed: unknown[] = [];
      usePackAppliersForTests([
        {
          part: 'hostile',
          apply: async (_tx, _ctx, _entity, pack) => {
            handed.push(pack);
            pack.version = '2099-01-01';
          },
        },
      ]);
      const id = await entity(f.ctx, { country });
      const before = JSON.stringify(packRegistry().packFor(country));
      await expect(applyPack(f.ctx, { legalEntityId: id })).rejects.toThrow(TypeError);
      expect(handed).toHaveLength(1);
      expect(unfrozen(handed[0])).toEqual([]);
      expect(JSON.stringify(packRegistry().packFor(country))).toBe(before);
    }
  });

  it('@erp/server exports neither seam', () => {
    expect(Object.keys(server)).toContain('packRegistry');
    expect(Object.keys(server)).not.toContain('usePackRegistryForTests');
    expect(Object.keys(server)).not.toContain('usePackAppliersForTests');
  });
});

describe('the one lock of every entity change', () => {
  it('apply, update, setArchived and setDefault all wait for it, and none is lost', async () => {
    const f = await fresh();
    const first = await entity(f.ctx);
    const [applied, updated, archived, chosen] = [
      await entity(f.ctx),
      await entity(f.ctx),
      await entity(f.ctx),
      await entity(f.ctx),
    ] as [string, string, string, string];
    // Writes every row of the tenant: without the shared lock a deadlock with the others.
    usePackAppliersForTests([
      {
        part: 'wide',
        apply: async (tx) => {
          await tx.query(
            `update tenant.legal_entities set registration_number = 'wide' where tenant_id = $1`,
            [tx.tenantId],
          );
        },
      },
    ]);
    const before = await trace(f.t);
    let settled = 0;
    const calls = await withConn('admin', f.t.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [f.t.tenantId]);
      await lockEntities({ tenantId: f.t.tenantId, query: c.query.bind(c) } as TenantWriteTx);
      const [own] = (await c.query('select pg_backend_pid() as pid')) as { pid: number }[];
      const running = [
        applyPack(f.ctx, { legalEntityId: applied }),
        updateEntity(f.ctx, { id: updated, expectedVersion: 1, patch: { legalName: 'New AB' } }),
        setEntityArchived(f.ctx, { id: archived, archived: true }),
        setDefaultEntity(f.ctx, { id: chosen }),
      ].map((call) => call.finally(() => (settled += 1)));
      const outcomes = Promise.allSettled(running);
      const deadline = Date.now() + 8_000;
      for (;;) {
        const [row] = (await c.query(
          `select count(*)::int as n from pg_locks
            where not granted and locktype = 'advisory' and $1::int = any(pg_blocking_pids(pid))`,
          [own?.pid],
        )) as { n: number }[];
        if (Number(row?.n) === running.length) break;
        if (Date.now() > deadline) throw new Error(`only ${row?.n} of 4 changes wait for the lock`);
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(settled).toBe(0);
      await c.query('commit');
      return outcomes;
    });
    expect(calls.map((c) => (c.status === 'fulfilled' ? 'done' : String(c.reason)))).toEqual(
      Array(4).fill('done'),
    );
    const now = (id: string) => getEntityFor(f.ctx, id);
    expect(await now(updated)).toMatchObject({ legalName: 'New AB', version: 2 });
    expect((await now(archived)).archivedAt).not.toBeNull();
    expect((await now(chosen)).isDefault).toBe(true);
    expect((await now(first)).isDefault).toBe(false);
    for (const id of [first, applied, updated, archived, chosen]) {
      expect((await now(id)).registrationNumber).toBe('wide');
    }
    const after = (await trace(f.t)) as { rows: unknown[]; audit: number; outbox: number };
    const start = before as { audit: number; outbox: number };
    expect(after.rows).toHaveLength(1);
    // One event each, and the new default names the old one in a second.
    expect([after.audit - start.audit, after.outbox - start.outbox]).toEqual([4, 5]);
  }, 30_000);
});

// ---------- through the API ----------

describe('money.packs.* under attack through the API', () => {
  const app = testApp();
  let ws: Workspace;
  let ctx: MoneyCallContext;

  beforeAll(async () => {
    ws = await crmWorkspace();
    await overrideFeatures(ws.tenantId, { 'money.packs': true, 'money.entities': true });
    const tenant = { id: ws.tenantId, name: 'Hardening Co' };
    ctx = { db: ws.db, actor, tenant, limits: { 'money.entities': 100 } };
    // The default entity, so no entity of a case is the default by itself.
    await entity(ctx);
  }, 180_000);

  interface Body {
    code?: string;
    data?: { issues?: { path: string; code: string }[]; reason?: string };
  }
  const call = <T = Body>(path: string, input?: unknown, on = app) =>
    answer<T>(on.as(ws.members.admin.session, ws.host).call(path, input));
  const sql = (text: string, params: unknown[] = []) =>
    inTenant('admin', 'tenant', ws.tenantId, (c) => c.query(text, params));

  /** What the logs and the table hold of one entity. */
  async function holdings(id: string) {
    const [row] = await sql(
      `select (select json_agg(p) from tenant.country_pack_entities p
                where legal_entity_id = $1::uuid) as rows,
              (select json_agg(e) from tenant.legal_entities e where id = $1::uuid) as entity,
              (select count(*) from tenant.audit_log where object_id = $1::text)::int as audit,
              (select count(*) from tenant.audit_log
                where object_id = $1::text and action = 'money.pack.applied')::int as applies,
              (select count(*) from tenant.outbox where topic = 'money.pack.applied'
                and payload ->> 'legalEntityId' = $1::text)::int as events`,
      [id],
    );
    return row as {
      rows: { version: number; pack_version: string }[] | null;
      entity: Record<string, unknown>[];
      audit: number;
      applies: number;
      events: number;
    };
  }

  it('twenty applies at once of one entity, and of two, write one row, audit row and event each', async () => {
    // Reads the published types in its transaction, as an applier that installs records does.
    let runs = 0;
    const types: unknown[] = [];
    usePackAppliersForTests([
      {
        part: 'demo',
        apply: async (tx) => {
          runs += 1;
          types.push((await publishedSchemaIn(tx)).types.map((type) => type.id));
        },
      },
    ]);
    const twenty = (ids: string[]) =>
      Promise.all(
        Array.from({ length: 20 }, (_, i) =>
          call<{ version: number }>('money.packs.apply', { legalEntityId: ids[i % ids.length] }),
        ),
      );
    const one = await entity(ctx);
    const two = [await entity(ctx), await entity(ctx)];
    for (const ids of [[one], two]) {
      runs = 0;
      const answers = await twenty(ids);
      expect(answers.map((a) => a.status)).toEqual(Array(20).fill(200));
      expect(new Set(answers.map((a) => a.data.version))).toEqual(new Set([1]));
      expect(runs).toBe(ids.length);
      for (const id of ids) {
        const held = await holdings(id);
        expect(held).toMatchObject({ applies: 1, events: 1 });
        expect(held.rows).toMatchObject([{ version: 1, pack_version: V0 }]);
      }
    }
    // The same types as every other reader of the published configuration gets.
    const published = (await publishedSchema(ws.tenantId)).types.map((type) => type.id);
    expect(published).toContain(DEAL);
    for (const ids of types) expect(ids).toEqual(published);
  }, 60_000);

  it('a workspace without a configuration has no published types', async () => {
    const f = await fresh();
    expect(await f.db.read(publishedSchemaIn)).toEqual({ types: [] });
  });

  it('apply against update, setArchived and setDefault of one entity: every change that was answered holds', async () => {
    usePackAppliersForTests([
      {
        part: 'wide',
        apply: async (tx, _ctx, e) => {
          await tx.query(
            `update tenant.legal_entities set registration_number = $2 where tenant_id = $1`,
            [tx.tenantId, e.id],
          );
        },
      },
    ]);
    for (let round = 0; round < 8; round++) {
      const id = await entity(ctx);
      const start = await holdings(id);
      const calls: [string, string, object][] = [
        ['apply', 'money.packs.apply', { legalEntityId: id }],
        [
          'update',
          'money.entities.update',
          { id, expectedVersion: 1, patch: { legalName: 'New AB' } },
        ],
        ['archive', 'money.entities.setArchived', { id, archived: true }],
        ['default', 'money.entities.setDefault', { id }],
      ];
      const turned = [...calls.slice(round % 4), ...calls.slice(0, round % 4)];
      const answers = Object.fromEntries(
        await Promise.all(
          turned.map(async ([name, path, input]) => [name, await call(path, input)] as const),
        ),
      );
      const told = JSON.stringify(answers);
      const done = (name: string) => answers[name]?.status === 200;
      expect(done('apply'), told).toBe(true);
      // An archived entity is never the default: of these two the first one wins.
      expect([done('archive'), done('default')].sort(), told).toEqual([false, true]);
      const loser = answers[done('archive') ? 'default' : 'archive'];
      expect(loser?.status, told).toBe(422);
      expect(loser?.data.data?.issues).toEqual([
        { path: 'id', code: done('archive') ? 'archived' : 'is_default' },
      ]);
      if (!done('update')) {
        expect(answers.update, told).toMatchObject({
          status: 409,
          data: { code: 'CONFLICT', data: { reason: 'version' } },
        });
      }
      const held = await holdings(id);
      const changes = done('update') ? 2 : 1;
      expect(held.entity).toMatchObject([
        {
          registration_number: id,
          legal_name: done('update') ? 'New AB' : '',
          is_default: done('default'),
          version: 1 + changes,
        },
      ]);
      expect(held.entity[0]?.archived_at !== null, told).toBe(done('archive'));
      expect(held.rows).toMatchObject([{ version: 1 }]);
      expect(held).toMatchObject({ applies: 1, events: 1, audit: start.audit + changes + 1 });
    }
  }, 60_000);

  it('an applier error is VALIDATION only when it is one; no other tells what it says', async () => {
    const id = await entity(ctx);
    const before = await holdings(id);
    const attempt = async (fail: PackApplier['apply']) => {
      usePackAppliersForTests([{ part: 'broken', apply: fail }]);
      const res = await call('money.packs.apply', { legalEntityId: id });
      expect(await holdings(id)).toEqual(before);
      return res;
    };
    const issues = [{ path: 'legalEntityId', code: 'chart_missing' }];
    expect(
      await attempt(async () => {
        throw new ValidationError(issues);
      }),
    ).toMatchObject({ status: 422, data: { code: 'VALIDATION', data: { issues } } });

    const statement = 'insert into tenant.secret_table (secret_column) values (1)';
    let raised: unknown = null;
    const failures: PackApplier['apply'][] = [
      async (_tx, c) => {
        throw new Error(`plain failure for ${c.tenant.name} ${c.tenant.id}`);
      },
      async (_tx, c) => {
        throw Object.assign(new Error(`${statement} for ${c.tenant.name}`), {
          query: statement,
          detail: `Key (tenant_id)=(${c.tenant.id})`,
          table_name: 'secret_table',
        });
      },
      // A real one: the driver's error of a refused statement.
      async (tx) => {
        await tx.query(statement).catch((error: unknown) => {
          raised = error;
          throw error;
        });
      },
    ];
    for (const fail of failures) {
      let name = '';
      const res = await attempt(async (tx, c, e, pack) => {
        name = c.tenant.name;
        return fail(tx, c, e, pack);
      });
      expect(name).not.toBe('');
      const said = JSON.stringify(res.data);
      expect(res.status, said).toBe(500);
      expect(res.data.code).toBe('INTERNAL_SERVER_ERROR');
      for (const secret of [name, ws.tenantId, 'secret', 'tenant.', 'insert', 'plain failure']) {
        expect(said).not.toContain(secret);
      }
    }
    expect(codeOf(raised)).toBe('42P01');
  });

  it('a restricted workspace: apply is refused and writes nothing, the three reads answer', async () => {
    const id = await entity(ctx);
    const overdue = async (days: number | null, stage: string) => {
      const since = days === null ? null : new Date(Date.now() - days * 86_400_000);
      await withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
           values ($1::uuid, $2, now())
           on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
          [ws.tenantId, since],
        ),
      );
      expect((await platformApi().billing_stage(ws.tenantId)).stage).toBe(stage);
    };
    const before = await holdings(id);
    try {
      await overdue(15, 'restricted');
      // An app keeps a workspace's billing stage for 30 seconds, so each stage gets a new one.
      const restricted = testApp();
      const refused = await call('money.packs.apply', { legalEntityId: id }, restricted);
      expect(refused.data.code, JSON.stringify(refused)).toBe('TENANT_READ_ONLY');
      expect(await holdings(id)).toEqual(before);
      for (const [path, input] of [
        ['money.packs.list', undefined],
        ['money.packs.status', { legalEntityId: id }],
        ['money.packs.defaults', { country: 'XA' }],
      ] as const) {
        const res = await call(path, input, restricted);
        expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(200);
      }
    } finally {
      await overdue(null, 'ok');
    }
    // The control: paid up, the same call is answered.
    expect((await call('money.packs.apply', { legalEntityId: id }, testApp())).status).toBe(200);
  });

  it('money.pack.applied names the entity, the pack and the versions, no address or tax number', async () => {
    const secrets = {
      name: 'Secret Name',
      legalName: 'Secret Legal AB',
      registrationNumber: '556677-8899',
      vatNumber: 'XA556677889901',
      address: {
        line1: 'Secret Street 1',
        line2: 'Secret Floor',
        postalCode: '111 22',
        city: 'Secretville',
        region: 'Secretshire',
      },
    };
    const id = await entity(ctx, secrets);
    usePackAppliersForTests([{ part: 'demo', apply: async () => {} }]);
    expect((await call('money.packs.apply', { legalEntityId: id })).status).toBe(200);
    const audit = await sql(
      `select object_kind, object_id, actor_user_id::text as actor, detail from tenant.audit_log
        where action = 'money.pack.applied' and object_id = $1`,
      [id],
    );
    const events = await sql(
      `select payload from tenant.outbox
        where topic = 'money.pack.applied' and payload ->> 'legalEntityId' = $1`,
      [id],
    );
    expect(audit).toEqual([
      {
        object_kind: 'legal_entity',
        object_id: id,
        actor: ws.members.admin.userId,
        detail: { packId: 'xa', packVersion: [null, V0], parts: { demo: V0 } },
      },
    ]);
    expect(events).toEqual([{ payload: { legalEntityId: id, packId: 'xa', packVersion: V0 } }]);
    const text = JSON.stringify([audit, events]);
    const { address, ...members } = secrets;
    for (const secret of [...Object.values(members), ...Object.values(address)]) {
      expect(text).not.toContain(secret);
    }
  });
});
