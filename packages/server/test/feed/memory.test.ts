// T06AS05: "nothing changed" from memory (docs/design/part-06.md 2.3, 4.1 `since.ts` item 3, 9
// KF3). Through the real app, with real session cookies, every statement that reaches a tenant
// database is counted by a wrapper around `getTenantDb` (each read transaction and each statement
// in it, per tenant) and `tenantPool` (each call of the pool, per database) of `@erp/db`; the
// package itself is not changed for it. The process's heads are read by `readFeedHeads` inside
// `@erp/db` (the `feed.ticks` of the whole database, at most once a second, no tenant set): that
// read holds no tenant data and is not a statement of the tenant.
//
// The cases that move time use the same handler with their own clock, heads and remembered
// versions (`sinceProcedure`), so a time that decides a result is read through an injected clock.
import type { DbRole, TenantDb, TenantReadTx } from '@erp/db';
import { bumpFeedEpoch } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  HORIZON_CASE_MS,
  HORIZON_MS,
  pollUntil,
  purgeTenant,
  tenantDatabases,
  waitForHorizonPast,
  withConn,
} from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import type { Router } from '@orpc/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { formatCursor, parseCursor } from '../../src/feed/cursor.ts';
import { createFeedHeads, FEED_HEADS_MS, type FeedHeads, feedHeads } from '../../src/feed/heads.ts';
import {
  createFeedVersions,
  FEED_MEMORY_MAX_AGE_SECONDS,
  FEED_VERSIONS_SETTLE_MS,
  type FeedVersions,
  pollSeconds,
  type SinceAnswer,
} from '../../src/feed/since.ts';
import type { RequestContext } from '../../src/middleware/context.ts';
import { sinceProcedure } from '../../src/procedures/changes.ts';
import { procedures } from '../../src/procedures/index.ts';
import { testApp } from '../../src/testing.ts';
import { setLimits } from '../email/tenant-support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  AMOUNT,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { rememberedSignIn } from '../request-path/remembered-sign-in.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await closeConnections();
  vi.resetModules();
});

// ---------- the counting wrapper ----------

/** A case waits for the horizon twice at most. */
const CASE_MS = HORIZON_MS + HORIZON_CASE_MS;
const counted = vi.hoisted(() => ({
  /** Statements (and read transactions) on a tenant database, by tenant id. */
  tenants: new Map<string, number>(),
  /** Calls of a tenant database's pool from outside `@erp/db`, by database id. */
  databases: new Map<string, number>(),
}));

vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const add = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);
  const countingTx = (tenantId: string, tx: TenantReadTx): TenantReadTx =>
    new Proxy(tx, {
      get(target, key) {
        const value = Reflect.get(target, key) as unknown;
        if (key === 'query' && typeof value === 'function') {
          return (...args: unknown[]) => {
            add(counted.tenants, tenantId);
            return (value as (...a: unknown[]) => unknown).apply(target, args);
          };
        }
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  return {
    ...real,
    getTenantDb(tenantId: string, role?: DbRole): TenantDb {
      // The same object (commitChange finds its connection by it), its `read` counted.
      const db = real.getTenantDb(tenantId, role);
      const read = db.read.bind(db);
      (db as { read: TenantDb['read'] }).read = (fn) => {
        add(counted.tenants, tenantId);
        return read((tx) => fn(countingTx(tenantId, tx)));
      };
      return db;
    },
    tenantPool(databaseId: string, role: DbRole, env?: Parameters<typeof real.tenantPool>[2]) {
      const sql = real.tenantPool(databaseId, role, env);
      return new Proxy(sql, {
        apply(target, self, args) {
          add(counted.databases, databaseId);
          return Reflect.apply(target as never, self, args);
        },
        get(target, key) {
          const value = Reflect.get(target, key) as unknown;
          if (typeof value !== 'function') return value;
          if (key === 'unsafe' || key === 'begin' || key === 'reserve' || key === 'file') {
            return (...args: unknown[]) => {
              add(counted.databases, databaseId);
              return (value as (...a: unknown[]) => unknown).apply(target, args);
            };
          }
          return (value as (...a: unknown[]) => unknown).bind(target);
        },
      });
    },
  };
});

// ---------- the workspace and the calls ----------

const POLLS = 1_000;
const PARALLEL = 10;
const actor = { userId: null, staffId: null, requestId: 'feed-memory-test' };

let ws: Workspace;
let databaseId: string;
const others: string[] = [];
beforeAll(async () => {
  ws = await crmWorkspace();
  await overrideFeatures(ws.tenantId, { 'changes.feed': true });
  // Limits above what the file asks for. Past the default ones (600 requests a minute of one
  // user, four at a time) nothing is refused, but each poll over them writes `over.*` usage on
  // one platform row, up to two writes a poll, all in line for that row (limits have their own
  // tests, test/limits). A place at the front door is free a turn after its answer, so two rounds
  // of polls may hold one.
  await setLimits(ws.tenantId, { 'rate.user': 6_000, 'db.concurrent': 2 * PARALLEL });
}, 60_000);
afterAll(async () => {
  for (const id of others) await purgeTenant(id);
});

type App = ReturnType<typeof testApp>;

/** One poll of `m`; `headers` are added to the request. */
async function poll(
  app: App,
  m: Member,
  cursor: string | null,
  headers: Record<string, string> = {},
): Promise<SinceAnswer> {
  const res = await app.fetch(
    new Request(`https://${ws.host}/api/rpc/changes/since`, {
      method: 'POST',
      headers: {
        origin: `https://${ws.host}`,
        cookie: m.session.cookie,
        'content-type': 'application/json',
        ...headers,
      },
      body: JSON.stringify({ json: { cursor } }),
    }),
  );
  const body = (await res.json()) as { json: SinceAnswer };
  expect(res.status, JSON.stringify(body)).toBe(200);
  return body.json;
}

const tenantStatements = (tenantId: string): number => counted.tenants.get(tenantId) ?? 0;
const poolCalls = (): number => [...counted.databases.values()].reduce((a, b) => a + b, 0);

/** A poll and the statements it cost on this file's tenant. */
async function costed(
  app: App,
  m: Member,
  cursor: string | null,
  headers: Record<string, string> = {},
): Promise<{ answer: SinceAnswer; cost: number }> {
  const before = tenantStatements(ws.tenantId);
  const answer = await poll(app, m, cursor, headers);
  return { answer, cost: tenantStatements(ws.tenantId) - before };
}

/**
 * Polls from `cursor` on until one poll costs no statement; resolves to that memory answer. There is none
 * before the horizon passed what the tenant wrote last.
 */
async function untilMemory(app: App, m: Member, cursor: string, tick = () => {}) {
  let at = cursor;
  return pollUntil(async () => {
    tick();
    const { answer, cost } = await costed(app, m, at);
    if (cost === 0) return answer;
    at = answer.cursor;
    return null;
  }, HORIZON_MS);
}

const me = async (app: App, m: Member) =>
  (await app.as(m.session, ws.host).call('me.get')).data as {
    permissionsVersion: number;
    configVersion: number;
  };

/** A deal created by `m` through the API; resolves to its id. */
async function createDeal(app: App, m: Member, name: string): Promise<string> {
  const res = await app.as(m.session, ws.host).call('records.create', {
    typeId: DEAL,
    values: { [NAME]: name, [STAGE]: 'lead', [AMOUNT]: { amount: 100, currency: 'EUR' } },
  });
  expect(res.status).toBe(200);
  return (res.data as { id: string }).id;
}

/** Waits until every transaction that ended before now is below the database's horizon. */
async function settledDatabase(): Promise<void> {
  const target = tenantDatabases().find((d) => d.id === databaseId)?.target ?? 'tenant';
  const [row] = await withConn('migrator', target, (c) =>
    c.query<{ txid: string }>('select pg_current_xact_id()::text as txid'),
  );
  await waitForHorizonPast(databaseId, String(row?.txid));
}

/** An app whose `changes.since` reads these heads, versions and clock. */
const appWith = (own: { heads: FeedHeads; versions: FeedVersions; now: () => number }) =>
  testApp({
    router: {
      ...procedures,
      changes: { since: sinceProcedure(own) },
    } as unknown as Router<never, RequestContext>,
  });

/** An app whose `changes.since` has its own clock, heads and versions. */
function clockedApp() {
  const state = { clock: Date.now() };
  const now = () => state.clock;
  const heads: FeedHeads = createFeedHeads({ now });
  const versions: FeedVersions = createFeedVersions();
  return { app: appWith({ heads, versions, now }), heads, versions, state, now };
}

/**
 * A clocked app whose remembered versions are settled: the heads are read first, the first poll
 * comes `FEED_VERSIONS_SETTLE_MS` later, then polls a second apart until one is a memory answer.
 * What the tenant wrote before is below the horizon by then: seen later, it would end the memory answer.
 */
async function settledClockedApp(m: Member) {
  await settledDatabase();
  const c = clockedApp();
  await c.heads.fresh(databaseId);
  c.state.clock += FEED_VERSIONS_SETTLE_MS;
  const first = await poll(c.app, m, null);
  const answer = await untilMemory(c.app, m, first.cursor, () => {
    c.state.clock += FEED_HEADS_MS;
  });
  return { ...c, answer };
}

describe('changes.since from memory', () => {
  it(
    `after a database answer, ${POLLS} polls with nothing new cost 0 tenant statements`,
    async () => {
      const app = testApp();
      const admin = ws.members.admin;
      const mine = await me(app, admin);
      const first = await poll(app, admin, null);
      databaseId = parseCursor(first.cursor)?.databaseId ?? 'main';
      const memory = await untilMemory(app, admin, first.cursor);
      const expected: SinceAnswer = {
        cursor: memory.cursor,
        reset: false,
        all: false,
        types: [],
        subjects: [],
        permissionsVersion: mine.permissionsVersion,
        configVersion: mine.configVersion,
        pollSeconds: pollSeconds(),
      };
      expect(memory).toEqual(expected);

      const statementsBefore = tenantStatements(ws.tenantId);
      const poolBefore = poolCalls();
      // Ten polls at a time, as ten open tabs would; every answer is the memory answer. The polls
      // that arrive together ask the sign-in library once who their one member is (each round asks
      // again); that costs platform statements only, as the poll above without it has shown.
      const signIn = rememberedSignIn();
      const tabs = testApp({ auth: signIn.auth });
      for (let i = 0; i < POLLS; i += PARALLEL) {
        signIn.forget();
        const answers = await Promise.all(
          Array.from({ length: PARALLEL }, () => poll(tabs, admin, memory.cursor)),
        );
        for (const answer of answers) expect(answer).toEqual(expected);
      }
      const statements = tenantStatements(ws.tenantId) - statementsBefore;
      expect({ statements, poolCalls: poolCalls() - poolBefore }).toEqual({
        statements: 0,
        poolCalls: 0,
      });
      // The process's heads hold no tick of this tenant at or above the cursor.
      const head = feedHeads.headOf(ws.tenantId);
      expect(head === null || head < (parseCursor(memory.cursor)?.txid ?? 0n)).toBe(true);
    },
    CASE_MS,
  );

  it(
    'a write by another member makes a later poll take the database way and name the change',
    async () => {
      const app = testApp();
      const admin = ws.members.admin;
      const first = await poll(app, admin, null);
      const memory = await untilMemory(app, admin, first.cursor);
      const id = await createDeal(app, ws.members.sales, 'Memory deal');
      const named = await pollUntil(async () => {
        const { answer, cost } = await costed(app, admin, memory.cursor);
        if (cost === 0) {
          // Not seen yet (the heads are read at most once a second): still the memory answer.
          expect(answer).toEqual(memory);
          return null;
        }
        return answer.types.find((t) => t.typeId === DEAL)?.ids.includes(id) ? answer : null;
      }, HORIZON_MS);
      expect(named.reset).toBe(false);
      expect(named.cursor).not.toBe(memory.cursor);
    },
    CASE_MS,
  );

  it(
    'a role change of the user makes a later poll carry the new permissionsVersion',
    async () => {
      // A role cache without lag: how long the shared one's 30 s may keep old versions is the
      // `FEED_VERSIONS_SETTLE_MS` case below.
      const roles = createRoleCache({ ttlMs: 0 });
      const app = testApp({ roles });
      const mover = ws.mover;
      const before = await me(app, mover);
      const first = await poll(app, mover, null);
      expect(first.permissionsVersion).toBe(before.permissionsVersion);
      const memory = await untilMemory(app, mover, first.cursor);
      expect(memory.permissionsVersion).toBe(before.permissionsVersion);

      await setUserRoles(ws.db, actor, mover.userId, [ROLE_IDS.sales]);
      const after = await me(app, mover);
      expect(after.permissionsVersion).not.toBe(before.permissionsVersion);
      const moved = await pollUntil(async () => {
        const { answer } = await costed(app, mover, memory.cursor);
        return answer.permissionsVersion === after.permissionsVersion ? answer : null;
      }, HORIZON_MS);
      // The next memory answer carries the new version too.
      const again = await untilMemory(app, mover, moved.cursor);
      expect(again.permissionsVersion).toBe(after.permissionsVersion);
      roles.clear();
    },
    CASE_MS,
  );

  it(
    `a cursor older than ${FEED_MEMORY_MAX_AGE_SECONDS} s and a cursor below base take the database way`,
    async () => {
      const app = testApp();
      const admin = ws.members.admin;
      const first = await poll(app, admin, null);
      const memory = await untilMemory(app, admin, first.cursor);
      const parts = parseCursor(memory.cursor);
      if (!parts) throw new Error('unreadable cursor');

      const older = formatCursor({
        ...parts,
        issuedAt: parts.issuedAt - FEED_MEMORY_MAX_AGE_SECONDS - 1,
      });
      const old = await costed(app, admin, older);
      expect(old.cost).toBeGreaterThan(0);
      expect(old.answer.reset).toBe(false);
      expect(old.answer.cursor).not.toBe(older);

      const view = await feedHeads.fresh(databaseId);
      if (!view) throw new Error('the heads could not be read');
      const below = formatCursor({ ...parts, txid: view.base - 1n });
      const low = await costed(app, admin, below);
      expect(low.cost).toBeGreaterThan(0);
      expect(low.answer.reset).toBe(false);
      expect(low.answer.cursor).not.toBe(below);

      // The memory cursor itself is still answered from memory.
      expect(await costed(app, admin, memory.cursor)).toEqual({ answer: memory, cost: 0 });
    },
    CASE_MS,
  );

  it(
    'a cursor above the horizon takes the database way and gets its reset (2.2), not "nothing new"',
    async () => {
      const app = testApp();
      const admin = ws.members.admin;
      const first = await poll(app, admin, null);
      const memory = await untilMemory(app, admin, first.cursor);
      const parts = parseCursor(memory.cursor);
      if (!parts) throw new Error('unreadable cursor');
      // Same database, epoch and time as the memory cursor, but a transaction number no database
      // horizon reaches (as after a restore, or a forged cursor): no tick of the tenant lies at or
      // above it, yet the database way refuses it.
      const ahead = formatCursor({ ...parts, txid: 2n ** 62n });
      const answer = await costed(app, admin, ahead);
      expect(answer.cost).toBeGreaterThan(0);
      expect(answer.answer.reset).toBe(true);
      expect(answer.answer.cursor).not.toBe(ahead);
      expect(await costed(app, admin, memory.cursor)).toEqual({ answer: memory, cost: 0 });
    },
    CASE_MS,
  );

  it(
    "another tenant's ticks never change this tenant's answer",
    async () => {
      const admin = ws.members.admin;
      const { app, heads, state, answer } = await settledClockedApp(admin);
      const other = await createTestTenant();
      others.push(other.tenantId);
      for (let i = 0; i < 3; i += 1) await bumpFeedEpoch(other.tenantId);
      await settledDatabase();
      await pollUntil(async () => {
        state.clock += FEED_HEADS_MS;
        expect(await costed(app, admin, answer.cursor)).toEqual({ answer, cost: 0 });
        return heads.headOf(other.tenantId) !== null;
      }, HORIZON_MS);
      // The other tenant's head is above this cursor; this tenant's answer is the same.
      expect((heads.headOf(other.tenantId) ?? 0n) >= (parseCursor(answer.cursor)?.txid ?? 0n)).toBe(
        true,
      );
      state.clock += FEED_HEADS_MS;
      expect(await costed(app, admin, answer.cursor)).toEqual({ answer, cost: 0 });
      expect(tenantStatements(other.tenantId)).toBe(0);
    },
    CASE_MS,
  );

  it(
    'a preview header changes nothing a memory answer says',
    async () => {
      const admin = ws.members.admin;
      const { app, versions, state, answer } = await settledClockedApp(admin);
      const remembered = versions.get(ws.tenantId, admin.userId);
      // A poll with a preview header always takes the database way, as before this step, and
      // remembers nothing.
      for (const headers of [
        { 'x-config-preview': '1' },
        { 'x-config-preview-roles': ROLE_IDS.viewer },
      ]) {
        const preview = await costed(app, admin, answer.cursor, headers);
        expect(preview.cost).toBeGreaterThan(0);
        expect(versions.get(ws.tenantId, admin.userId)).toEqual(remembered);
      }
      state.clock += FEED_HEADS_MS;
      expect(await costed(app, admin, answer.cursor)).toEqual({ answer, cost: 0 });
    },
    CASE_MS,
  );

  it(
    `versions built before a change the heads saw later are used at most ${FEED_VERSIONS_SETTLE_MS} ms`,
    async () => {
      const admin = ws.members.admin;
      const { app, state } = await settledClockedApp(admin);
      // A change of the tenant, then a database answer before the heads saw it: its versions may
      // come from the role and attribute caches of before the change.
      await createDeal(app, ws.members.sales, 'Settle deal');
      await settledDatabase();
      const fresh = await poll(app, admin, null);
      // The heads see the change below the cursor: memory may still answer, for a while.
      state.clock += FEED_HEADS_MS;
      expect((await costed(app, admin, fresh.cursor)).cost).toBe(0);
      // That read (now) is when the heads saw the change.
      state.clock += FEED_VERSIONS_SETTLE_MS - 1;
      expect((await costed(app, admin, fresh.cursor)).cost).toBe(0);
      // Then the versions are built again, from the database.
      state.clock += 1;
      const rebuilt = await costed(app, admin, fresh.cursor);
      expect(rebuilt.cost).toBeGreaterThan(0);
      // Built long enough after the change, they are kept until the cursor is too old.
      const memory = await untilMemory(app, admin, rebuilt.answer.cursor, () => {
        state.clock += FEED_HEADS_MS;
      });
      state.clock += (FEED_MEMORY_MAX_AGE_SECONDS - 10) * 1000;
      // The kept epoch is older than 60 s: one read transaction of the tenant reads it again
      // (the epoch and the horizon, nothing else), and the answer is still the memory answer.
      const later = await costed(app, admin, memory.cursor);
      expect(later.answer).toEqual(memory);
      expect(later.cost).toBeLessThanOrEqual(4);
      expect(await costed(app, admin, memory.cursor)).toEqual({ answer: memory, cost: 0 });
      state.clock += 11 * 1000;
      expect((await costed(app, admin, memory.cursor)).cost).toBeGreaterThan(0);
    },
    CASE_MS,
  );

  // THREAT_MODEL FD-6: the versions are remembered per tenant and user, and the cursor is of the
  // caller's database and of the kept epoch. Each case starts from a cursor memory does answer.
  it(
    'versions remembered for the same user in another company are never used here',
    async () => {
      const admin = ws.members.admin;
      const { heads, state, now, answer } = await settledClockedApp(admin);
      // A process that knows this person from another company only.
      const versions = createFeedVersions();
      const elsewhere = { permissionsVersion: 987_654, configVersion: 876_543, at: state.clock };
      const other = newId();
      versions.set(other, admin.userId, elsewhere);
      expect(versions.get(ws.tenantId, admin.userId)).toBeNull();
      const app = appWith({ heads, versions, now });
      const first = await costed(app, admin, answer.cursor);
      expect(first.cost).toBeGreaterThan(0);
      expect(first.answer.permissionsVersion).toBe(answer.permissionsVersion);
      expect(first.answer.configVersion).toBe(answer.configVersion);
      // Nor do this company's take the place of the other's.
      expect(versions.get(other, admin.userId)).toEqual(elsewhere);
      expect(versions.get(ws.tenantId, admin.userId)).toMatchObject({
        permissionsVersion: answer.permissionsVersion,
        configVersion: answer.configVersion,
      });
    },
    CASE_MS,
  );

  it(
    "a colleague's remembered versions are never used for another member of the company",
    async () => {
      const { admin, sales } = ws.members;
      const { app, versions, answer } = await settledClockedApp(admin);
      const own = await me(app, sales);
      expect(own.permissionsVersion).not.toBe(answer.permissionsVersion);
      expect(versions.get(ws.tenantId, sales.userId)).toBeNull();
      // The cursor is the company's: memory would answer it if it knew this member.
      const first = await costed(app, sales, answer.cursor);
      expect(first.cost).toBeGreaterThan(0);
      expect(first.answer.permissionsVersion).toBe(own.permissionsVersion);
      // Nor does the colleague's poll change what the first member is told.
      expect(await costed(app, admin, answer.cursor)).toEqual({ answer, cost: 0 });
    },
    CASE_MS,
  );

  it(
    'a cursor of another database takes the database way and gets its reset, not "nothing new"',
    async () => {
      const admin = ws.members.admin;
      const { app, answer } = await settledClockedApp(admin);
      const parts = parseCursor(answer.cursor);
      if (!parts) throw new Error('unreadable cursor');
      const foreign = formatCursor({ ...parts, databaseId: `${parts.databaseId}_other` });
      const moved = await costed(app, admin, foreign);
      expect(moved.cost).toBeGreaterThan(0);
      expect(moved.answer.reset).toBe(true);
      expect(parseCursor(moved.answer.cursor)?.databaseId).toBe(parts.databaseId);
      expect(await costed(app, admin, answer.cursor)).toEqual({ answer, cost: 0 });
    },
    CASE_MS,
  );

  it(
    'a cursor of another epoch takes the database way and gets its reset, not "nothing new"',
    async () => {
      const admin = ws.members.admin;
      const { app, answer } = await settledClockedApp(admin);
      const parts = parseCursor(answer.cursor);
      if (!parts) throw new Error('unreadable cursor');
      for (const epoch of [parts.epoch + 1, parts.epoch - 1].filter((e) => e >= 0)) {
        const before = await costed(app, admin, formatCursor({ ...parts, epoch }));
        expect(before.cost).toBeGreaterThan(0);
        expect(before.answer.reset).toBe(true);
        expect(parseCursor(before.answer.cursor)?.epoch).toBe(parts.epoch);
      }
      expect(await costed(app, admin, answer.cursor)).toEqual({ answer, cost: 0 });
    },
    CASE_MS,
  );
});
