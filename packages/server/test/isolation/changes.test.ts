// K1, the change feed and the totals memory (docs/design/part-06.md 5.1, 2.2, 2.3, 2.5, 2.6; track
// T06A, step T06AS09; requirement Q6.13). Read as an attacker of tenant A, or as one member of A
// who wants what another member may not see:
//
// - `changes.since` with A's cursor, B's cursor and forged ones (B's database id, another database
//   id, epoch 0, `txid` 0, `txid` 2^62, 500 characters) after B wrote 50 records names no type and
//   no id of B (case 1); a member without `read` on a type gets no entry for it, and a member with
//   a row rule only the ids `getMany` of their own store gives, with `partial` (case 2); a subject
//   row for one user is listed for that user only (case 3).
// - As `erp_client`: the parts of the ring are closed, the log and the ticks cannot be changed or
//   removed, a tick shows its four columns only and cannot name another tenant or a transaction
//   number of its own choosing (case 4); `feed.expire()` keeps today and the 13 days before
//   (case 5, on a database of its own: packages/db/test/feed-copy.ts).
// - The memory answer: ticks of B never change A's answer, a tick of A below A's cursor never
//   hides a change of A at or above it (case 6), and a role change reaches the user's next answers
//   once the heads saw it (case 7).
// - `records.totals` on tenants with `changes.feed`: different read rules, the same rule with
//   other hidden fields, two tenants with the same type id and rule, and an equal rule whose
//   condition or filter names `user.id` never share a total; a preview neither receives a kept
//   total nor leaves one; an equal rule with equal hidden fields shares one computation (cases
//   8 to 12).
//
// The two tenants are CRM workspaces (`crmWorkspace`): the template gives both the same record
// type ids and the same role ids, which is what the totals case of two tenants needs; their
// records carry ids only, and an answer to A is searched for every id B wrote and for B's tenant
// id. The table cases `tenant table change_log: …` and `tenant table change_feed_epoch: …` come
// from the row factories (`tables.test.ts`), the procedure case `tenant procedure changes.since:
// …` from `isolation-inputs/changes.ts` (`procedures.test.ts`).
//
// Waiting: a case that asserts what a poll returns after a commit first waits until the
// database's horizon passed that commit (`waitForHorizonPast`) and polls with
// `pollUntil`; every such case names its limit (`CASE_MS`). The cases
// of the memory answer use their own clock, heads and remembered versions (`sinceProcedure`); the
// totals use this file's own memory with a clock that never moves (`setTotalsMemoryForTests`), so
// an entry is dropped only by a write through a request store, never by time.
import './faults.ts';
import { type Change, commitChange, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  HORIZON_CASE_MS,
  HORIZON_MS,
  pollUntil,
  tenantDatabases,
  waitForHorizonPast,
  withConn,
} from '@erp/db/testing';
import { createRoleCache, type RoleCache, setUserRoles } from '@erp/permissions/server';
import {
  createTotalsMemory,
  type RecordStore,
  type TotalsMemory,
  type TotalsResult,
} from '@erp/records';
import type { Router } from '@orpc/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { countOrCode, DENIED } from '../../../db/test/contract/support.ts';
import { SCRATCH_TIMEOUT_MS } from '../../../db/test/dated/scratch.ts';
import { type FeedCopy, feedCopies, feedFacts } from '../../../db/test/feed-copy.ts';
import { type HeldConn, heldConn } from '../../../db/test/held-conn.ts';
import { accessFor, setTotalsMemoryForTests } from '../../src/context.ts';
import { formatCursor, parseCursor } from '../../src/feed/cursor.ts';
import { createFeedHeads, FEED_HEADS_MS, type FeedHeads } from '../../src/feed/heads.ts';
import {
  createFeedVersions,
  FEED_VERSIONS_SETTLE_MS,
  type SinceAnswer,
} from '../../src/feed/since.ts';
import type { RequestContext } from '../../src/middleware/context.ts';
import { sinceProcedure } from '../../src/procedures/changes.ts';
import { procedures } from '../../src/procedures/index.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  AMOUNT,
  COMPANY,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  objectOf,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { withoutIds } from '../without-ids.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

const WAIT_MS = 10_000;
/** A case waits for the horizon twice at most. */
const CASE_MS = HORIZON_MS + HORIZON_CASE_MS;
const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
const seedActor = { userId: null, staffId: null, requestId: 'k1-changes-seed' };
/** A role of both tenants (the same id): reads and creates deals, reads only the deals it owns. */
const OWN_ROLE = newId();
const ownRole = {
  id: OWN_ROLE,
  kind: 'role' as const,
  key: 'x_k1_own',
  rev: 1,
  body: {
    name: { en: 'K1 own deals' },
    grants: {},
    rules: {
      [DEAL]: {
        read: {
          allow: true,
          when: { v: 1, root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } } },
        },
        create: { allow: true },
      },
    },
  },
};

// ---------- the totals memory of this file ----------

/** The memory's clock: it never moves, so no entry expires or is dropped by a moved head. */
const FROZEN = Date.now();
const inner = createTotalsMemory({ now: () => FROZEN });
/** Every `run` of the memory, in order: the key and whether it computed. */
const runs: { key: string; computed: boolean }[] = [];
const memory: TotalsMemory = {
  read: (key, head) => inner.read(key, head),
  write: (key, head, result) => inner.write(key, head, result),
  run(key, head, compute) {
    const entry = { key, computed: false };
    runs.push(entry);
    return inner.run(key, head, () => {
      entry.computed = true;
      return compute();
    });
  },
  forget: (prefix) => inner.forget(prefix),
  clear: () => inner.clear(),
  get size() {
    return inner.size;
  },
};

// ---------- the world of this file ----------

let A: Workspace;
let B: Workspace;
let app: ReturnType<typeof testApp>;
/** The tenant database of A and B (the cursor's database id) and its connection target. */
let databaseId: string;
let target: ReturnType<typeof tenantDatabases>[number]['target'];
let client: HeldConn;
const copies = feedCopies('erp_k1feed_');
let copy: FeedCopy;

beforeAll(async () => {
  setTotalsMemoryForTests(memory);
  A = await crmWorkspace('standard', [ownRole as never]);
  B = await crmWorkspace('standard', [ownRole as never]);
  for (const ws of [A, B]) {
    await overrideFeatures(ws.tenantId, { 'changes.feed': true, builder: true });
  }
  // A: admin and sales read every deal and see every field, viewer reads every deal without the
  // amount, limited and mover read only the deals they own (`x_k1_own`).
  await setUserRoles(A.db, seedActor, A.members.limited.userId, [OWN_ROLE]);
  await setUserRoles(A.db, seedActor, A.mover.userId, [OWN_ROLE]);
  app = testApp();
  // A's deals: three of the admin's (one with an amount), one of limited, three of mover.
  await createDeal(app, A, A.members.admin, 'k1 admin 1', { amount: 1250, currency: 'EUR' });
  await createDeal(app, A, A.members.admin, 'k1 admin 2');
  await createDeal(app, A, A.members.admin, 'k1 admin 3');
  await createDeal(app, A, A.members.limited, 'k1 limited 1');
  for (let i = 1; i <= 3; i += 1) await createDeal(app, A, A.mover, `k1 mover ${i}`);
  const first = await poll(app, A, A.members.admin, null);
  databaseId = parseCursor(first.cursor)?.databaseId ?? 'main';
  target = tenantDatabases().find((d) => d.id === databaseId)?.target ?? 'tenant';
  client = heldConn('client', target);
}, 60_000);

afterAll(async () => {
  setTotalsMemoryForTests(null);
  client?.close();
});

// ---------- calls ----------

type App = ReturnType<typeof testApp>;
interface Res {
  status: number;
  data: unknown;
}

async function call(
  on: App,
  ws: Workspace,
  m: Member,
  procedure: string,
  input: unknown,
  headers: Record<string, string> = {},
): Promise<Res> {
  const res = await on.fetch(
    new Request(`https://${ws.host}/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${ws.host}`,
        cookie: m.session.cookie,
        'content-type': 'application/json',
        ...headers,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  const body = text ? (JSON.parse(text) as { json?: unknown }) : {};
  return { status: res.status, data: body.json ?? body };
}

/** One poll of `changes.since`; it must answer 200. */
async function poll(
  on: App,
  ws: Workspace,
  m: Member,
  cursor: string | null,
): Promise<SinceAnswer> {
  const res = await call(on, ws, m, 'changes.since', { cursor });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as SinceAnswer;
}

/** A record created through the API by `m`; resolves to its id. */
async function create(
  on: App,
  ws: Workspace,
  m: Member,
  typeId: string,
  values: Record<string, unknown>,
): Promise<string> {
  const res = await call(on, ws, m, 'records.create', { typeId, values });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return (res.data as { id: string }).id;
}

const createDeal = (
  on: App,
  ws: Workspace,
  m: Member,
  name: string,
  amount?: { amount: number; currency: string },
) =>
  create(on, ws, m, DEAL, {
    [NAME]: name,
    [STAGE]: 'lead',
    ...(amount ? { [AMOUNT]: amount } : {}),
  });

/** The record store of member `m`, as a request of theirs builds it (without the totals memory). */
async function storeOf(ws: Workspace, m: Member): Promise<RecordStore> {
  const access = await accessFor({
    tenantId: ws.tenantId,
    user: { id: m.userId },
    features: ['core'],
    db: ws.db,
    actor: { userId: m.userId, staffId: null, requestId: 'k1-changes-store' },
  });
  return access.store;
}

/** The highest tick of the tenant, once the database's horizon passed it. */
async function settled(ws: Workspace): Promise<bigint> {
  const [row] = await ws.db.read((tx) =>
    tx.query<{ t: string | null }>(
      'select max(txid)::text as t from feed.ticks where tenant_id = $1::uuid',
      [ws.tenantId],
    ),
  );
  if (!row?.t) throw new Error('the tenant has no tick');
  await waitForHorizonPast(databaseId, row.t);
  return BigInt(row.t);
}

const txidOf = (cursor: string): bigint => {
  const parsed = parseCursor(cursor);
  if (!parsed) throw new Error(`unreadable cursor ${cursor}`);
  return parsed.txid;
};

/**
 * Polls from `from` until a database answer reaches past `txid` (its new cursor above it), so it
 * covered every row of `txid`; a memory answer gives `from` back and is polled again.
 */
function pollPast(
  on: App,
  ws: Workspace,
  m: Member,
  from: string,
  txid: bigint,
): Promise<SinceAnswer> {
  return pollUntil(async () => {
    const answer = await poll(on, ws, m, from);
    return !answer.reset && txidOf(answer.cursor) > txid ? answer : null;
  }, HORIZON_MS);
}

/** An app whose `changes.since` has its own clock, heads and remembered versions. */
function clockedApp(roles?: RoleCache) {
  const state = { clock: Date.now() };
  const now = () => state.clock;
  const heads: FeedHeads = createFeedHeads({ now });
  const versions = createFeedVersions();
  const clocked = testApp({
    router: {
      ...procedures,
      changes: { since: sinceProcedure({ heads, versions, now }) },
    } as unknown as Router<never, RequestContext>,
    ...(roles ? { roles } : {}),
  });
  return { app: clocked, heads, state };
}
type Clocked = ReturnType<typeof clockedApp>;

/** Polls (the clock a second further each time) until one answer is the memory answer. */
function untilMemory(c: Clocked, ws: Workspace, m: Member, cursor: string): Promise<SinceAnswer> {
  let at = cursor;
  return pollUntil(async () => {
    c.state.clock += FEED_HEADS_MS;
    const answer = await poll(c.app, ws, m, at);
    // A database answer renews the cursor (its time is the clock's, a second later); a memory
    // answer gives the cursor back as it was sent.
    if (answer.cursor === at && !answer.reset) return answer;
    at = answer.cursor;
    return null;
  }, HORIZON_MS);
}

/** A clocked app whose remembered versions are settled, and its first memory answer. */
async function settledMemory(ws: Workspace, m: Member, roles?: RoleCache) {
  const c = clockedApp(roles);
  await c.heads.fresh(databaseId);
  c.state.clock += FEED_VERSIONS_SETTLE_MS;
  const first = await poll(c.app, ws, m, null);
  return { c, memoryAnswer: await untilMemory(c, ws, m, first.cursor) };
}

/** Commits subject rows of `ws` (one event each); resolves to the transaction number. */
async function commitSubjects(
  ws: Workspace,
  feeds: { subject: string; userId?: string }[],
): Promise<bigint> {
  let txid = 0n;
  const change: Change<null> = {
    actor: { userId: null, staffId: null, requestId: 'k1-changes-subject' },
    action: 'test.k1_subject',
    object: { kind: 'test', id: newId() },
    authorize: async (tx) => {
      const [row] = await tx.query<{ txid: string }>('select pg_current_xact_id()::text as txid');
      txid = BigInt(row?.txid ?? '0');
    },
    validate: async () => {},
    apply: async () => null,
    audit: () => ({}),
    events: () => feeds.map((feed) => ({ topic: 'test.k1_subject', payload: {}, feed })),
  };
  await commitChange(ws.db, change);
  return txid;
}

/** Text of an answer never holds an id of B nor B's tenant id. */
function expectNothingOf(answer: unknown, bIds: readonly string[], label: string): void {
  const text = JSON.stringify(answer ?? null);
  const found = [...bIds, B.tenantId].filter((id) => text.includes(id));
  expect(found, `${label}: ids of B in the answer`).toEqual([]);
}

// ---------- changes.since ----------

describe('changes.since across tenants and members', () => {
  it(
    "tenant procedure changes.since: tenant B writes 50 records; A's polls with A's cursor, B's cursor and forged cursors (B's database id, epoch 0, txid 0, txid 2^62, 500 characters) name no type and no id of B",
    async () => {
      const admin = A.members.admin;
      // A's own deals (made in beforeAll) are below the horizon before A's first cursor is taken.
      // Without this wait they can arrive after it on a slow machine, and "A's cursor" then names
      // A's own rows: the case is about B's rows, which A must never get (19 December 2026).
      await settled(A);
      const firstA = await poll(app, A, admin, null);
      const firstB = await poll(app, B, B.members.admin, null);
      const store = await storeOf(B, B.members.admin);
      const bIds: string[] = [];
      for (let i = 0; i < 50; i += 1) {
        const made = await store.create(DEAL, {
          values: { [NAME]: `k1 B deal ${i}`, [STAGE]: 'lead' } as never,
        });
        bIds.push(made.id);
      }
      const tick = await settled(B);
      // The control: B's own poll names all 50 (the rows are visible below the horizon).
      const ofB = await pollPast(app, B, B.members.admin, firstB.cursor, tick);
      expect(ofB.types).toEqual([{ typeId: DEAL, ids: bIds, partial: false }]);

      const atA = parseCursor(firstA.cursor);
      const atB = parseCursor(firstB.cursor);
      if (!atA || !atB) throw new Error('unreadable first cursor');
      const cursors: [string, string, 'reset' | 'same' | 'own' | 'refused'][] = [
        // [label, cursor, what A gets: a reset, nothing (A wrote nothing since), A's own rows, 400]
        ["A's cursor", firstA.cursor, 'same'],
        ["B's cursor", firstB.cursor, atB.databaseId === databaseId ? 'same' : 'reset'],
        [
          "B's database id",
          formatCursor({ ...atA, databaseId: atB.databaseId }),
          atB.databaseId === databaseId ? 'same' : 'reset',
        ],
        ['another database id', formatCursor({ ...atA, databaseId: 'k1-other' }), 'reset'],
        ['epoch 0', formatCursor({ ...atA, epoch: 0 }), 'reset'],
        ['txid 0', formatCursor({ ...atA, txid: 0n }), 'own'],
        ['txid 2^62', formatCursor({ ...atA, txid: 2n ** 62n }), 'reset'],
        ['500 characters', 'v'.repeat(500), 'refused'],
      ];
      const aStore = await storeOf(A, admin);
      for (const [label, cursor, expected] of cursors) {
        const res = await call(app, A, admin, 'changes.since', { cursor });
        expectNothingOf(res.data, bIds, label);
        if (expected === 'refused') {
          expect(res.status, label).toBe(400);
          continue;
        }
        expect(res.status, `${label}: ${JSON.stringify(res.data)}`).toBe(200);
        const answer = res.data as SinceAnswer;
        expect(answer.all, label).toBe(false);
        expect(answer.reset, label).toBe(expected === 'reset');
        if (expected !== 'own') {
          expect(answer.types, label).toEqual([]);
          expect(answer.subjects, label).toEqual([]);
          continue;
        }
        // From transaction 0: A's own records, each one that A's store reads.
        expect(answer.types.length, label).toBeGreaterThan(0);
        for (const t of answer.types) {
          const rows = await aStore.getMany(t.typeId, t.ids);
          expect(rows.map((r) => r.id).sort(), `${label}: ${t.typeId}`).toEqual([...t.ids].sort());
        }
      }
    },
    CASE_MS,
  );

  it(
    "tenant procedure changes.since: a member without read on a type gets no entry for it; a member with a row rule gets only the ids getMany gives, and partial: true when a colleague's row they may not see changed",
    async () => {
      const own = A.members.limited;
      const admin = A.members.admin;
      const ownFirst = await poll(app, A, own, null);
      const adminFirst = await poll(app, A, admin, null);
      const colleague = await createDeal(app, A, admin, 'k1 colleague deal');
      const company = await create(app, A, admin, COMPANY, { [COMPANY_NAME]: 'k1 company' });
      const mine = await createDeal(app, A, own, 'k1 own deal');
      const tick = await settled(A);

      const ofOwn = await pollPast(app, A, own, ownFirst.cursor, tick);
      const visible = (await (await storeOf(A, own)).getMany(DEAL, [colleague, mine])).map(
        (r) => r.id,
      );
      expect(visible).toEqual([mine]);
      // No entry for the company type (no read), and of the deals only what getMany gave.
      expect(ofOwn.types).toEqual([{ typeId: DEAL, ids: visible, partial: true }]);
      const text = JSON.stringify(ofOwn);
      for (const id of [colleague, company, COMPANY]) expect(text).not.toContain(id);

      // The control: the admin reads both types and both deals, nothing partial.
      const ofAdmin = await pollPast(app, A, admin, adminFirst.cursor, tick);
      expect(ofAdmin.types).toHaveLength(2);
      expect(ofAdmin.types).toEqual(
        expect.arrayContaining([
          { typeId: DEAL, ids: [colleague, mine], partial: false },
          { typeId: COMPANY, ids: [company], partial: false },
        ]),
      );
    },
    CASE_MS,
  );

  it(
    'tenant procedure changes.since: a subject row with the user id of user X is listed for X and not for user Y',
    async () => {
      const x = A.members.sales;
      const y = A.members.viewer;
      const fromX = await poll(app, A, x, null);
      const fromY = await poll(app, A, y, null);
      const txid = await commitSubjects(A, [
        { subject: 'k1.for_x', userId: x.userId },
        { subject: 'k1.everyone' },
      ]);
      await waitForHorizonPast(databaseId, txid);
      const ofX = await pollPast(app, A, x, fromX.cursor, txid);
      expect(ofX.subjects).toEqual(['k1.everyone', 'k1.for_x']);
      // Y's answer covers the same transaction (the subject for everyone is there), not X's row.
      const ofY = await pollPast(app, A, y, fromY.cursor, txid);
      expect(ofY.subjects).toEqual(['k1.everyone']);
      // Nor does a member of B, whatever the cursor, nor X's user id in any of them.
      const ofB = await poll(app, B, B.members.sales, fromX.cursor);
      expect(ofB.subjects).toEqual([]);
      expect(JSON.stringify([ofY, ofB])).not.toContain(x.userId);
    },
    CASE_MS,
  );
});

// ---------- erp_client ----------

describe('the change feed as erp_client', () => {
  beforeAll(async () => {
    copy = await copies.make();
  }, SCRATCH_TIMEOUT_MS);
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("tenant table change_log: as erp_client with A's tenant set, the parts of feed_part are refused, the log and the ticks cannot be updated or deleted, a tick of B shows its four columns only, and a tick naming B or a forged txid is refused", async () => {
    // B has ticks of this hour: it wrote in the cases above, or now.
    await commitSubjects(B, [{ subject: 'k1.tick' }]);
    const count = (dml: string) =>
      `with x as (${dml} returning 1) select count(*)::int as n from x`;
    const got = await client.run(async (q: SqlRunner) => {
      await q.query('begin');
      try {
        await q.query(`select set_config('app.tenant_id', $1, true)`, [A.tenantId]);
        const [own] = await q.query<{ txid: string }>('select pg_current_xact_id()::text as txid');
        const txid = BigInt(own?.txid ?? '0');
        const tick = (tenantId: string, tx: bigint | null) =>
          countOrCode(
            q,
            tx === null
              ? count('insert into feed.ticks (tenant_id) values ($1::uuid)')
              : count('insert into feed.ticks (tenant_id, txid) values ($1::uuid, $2::bigint)'),
            tx === null ? [tenantId] : [tenantId, tx.toString()],
          );
        const bTicks = await q.query<Record<string, unknown>>(
          'select * from feed.ticks where tenant_id = $1::uuid limit 1',
          [B.tenantId],
        );
        return {
          logPart: await countOrCode(q, 'select count(*)::int as n from feed_part.change_log_s00'),
          tickPart: await countOrCode(q, 'select count(*)::int as n from feed_part.ticks_s0'),
          logUpdate: await countOrCode(q, count('update tenant.change_log set kind = kind')),
          logDelete: await countOrCode(q, count('delete from tenant.change_log')),
          tickUpdate: await countOrCode(q, count('update feed.ticks set at = at')),
          tickDelete: await countOrCode(
            q,
            count(`delete from feed.ticks where tenant_id = '${B.tenantId}'`),
          ),
          tickOfB: await tick(B.tenantId, null),
          tickOfBWithOwnTxid: await tick(B.tenantId, txid),
          tickTxidZero: await tick(A.tenantId, 0n),
          tickTxidEarlier: await tick(A.tenantId, txid - 1n),
          tickTxidLater: await tick(A.tenantId, txid + 1n),
          tickOwn: await tick(A.tenantId, null),
          columnsOfB: bTicks.map((r) => Object.keys(r).sort()),
        };
      } finally {
        await q.query('rollback');
      }
    });
    expect(got).toEqual({
      logPart: DENIED,
      tickPart: DENIED,
      logUpdate: DENIED,
      logDelete: DENIED,
      tickUpdate: DENIED,
      tickDelete: DENIED,
      tickOfB: DENIED,
      tickOfBWithOwnTxid: DENIED,
      tickTxidZero: DENIED,
      tickTxidEarlier: DENIED,
      tickTxidLater: DENIED,
      // The control: a tick of the tenant set, with the transaction's own number.
      tickOwn: 1,
      columnsOfB: [['at', 'slot', 'tenant_id', 'txid']],
    });
    // And the catalog: exactly the four columns, none holding tenant data.
    const columns = await client.run((q: SqlRunner) =>
      q.query<{ name: string }>(
        `select a.attname::text as name from pg_attribute a
          where a.attrelid = 'feed.ticks'::regclass and a.attnum > 0 and not a.attisdropped
          order by a.attnum`,
      ),
    );
    expect(columns.map((c) => c.name)).toEqual(['slot', 'txid', 'tenant_id', 'at']);
  });

  it('tenant table change_log: feed.expire() called as erp_client leaves the rows of today and of the last 13 days in place', async () => {
    copy.stubTenant();
    const tenantId = newId();
    // One row of a tenant in every slot of the ring, as the table owner.
    await withConn('migrator', copy.target, async (q: SqlRunner) => {
      await q.query('begin');
      try {
        await q.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
        await q.query(
          `insert into tenant.change_log (tenant_id, slot, id, type_id, record_id, kind)
           select $1::uuid, s.n - 1, s.id, s.id, s.id, 'created'
             from unnest($2::uuid[]) with ordinality as s(id, n)`,
          [tenantId, Array.from({ length: 16 }, () => newId())],
        );
        await q.query('commit');
      } catch (e) {
        await q.query('rollback');
        throw e;
      }
    });
    const expireAndCount = async (q: SqlRunner) => {
      await q.query('begin');
      try {
        await q.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
        const [now] = await q.query<{ d: number }>(
          'select (extract(epoch from now())::bigint / 86400 % 16)::int as d',
        );
        await q.query('select feed.expire()');
        // Right after this transaction's own call: the counts of this tenant's rows per slot.
        const rows = await q.query<{ slot: number; n: number }>(
          `select slot::int as slot, count(*)::int as n from tenant.change_log
            where tenant_id = $1::uuid group by slot`,
          [tenantId],
        );
        await q.query('commit');
        return { d: now?.d ?? -1, rows };
      } catch (e) {
        await q.query('rollback');
        throw e;
      }
    };
    const got = await withConn('client', copy.target, expireAndCount);
    // The call speaks for every tenant database of the run: the function, the parts it empties,
    // their owners and grants are the same there (a read of the catalogs, which no lock holds up).
    const called = await withConn('client', copy.target, feedFacts);
    for (const db of tenantDatabases()) {
      if (db.id === copy.id) continue;
      expect(await withConn('client', db.target, feedFacts), db.id).toEqual(called);
    }
    const counts = Array.from({ length: 16 }, (_, s) => got.rows.find((r) => r.slot === s)?.n ?? 0);
    // Today (d) and the 13 days before keep their row; the two slots ahead are emptied.
    const kept = Array.from({ length: 14 }, (_, back) => (got.d - back + 16) % 16);
    expect(kept.map((s) => counts[s])).toEqual(kept.map(() => 1));
    expect([(got.d + 1) % 16, (got.d + 2) % 16].map((s) => counts[s])).toEqual([0, 0]);
  });
});

// ---------- the memory answer ----------

describe('changes.since from memory', () => {
  it(
    "tenant procedure changes.since: a memory answer of A is unchanged by any number of ticks of B, and a tick of A below A's cursor never hides a change of A at or above it",
    async () => {
      const admin = A.members.admin;
      const { c, memoryAnswer } = await settledMemory(A, admin);
      const at = txidOf(memoryAnswer.cursor);
      const store = await storeOf(B, B.members.admin);
      for (let i = 0; i < 20; i += 1) {
        await store.create(DEAL, { values: { [NAME]: `k1 tick ${i}`, [STAGE]: 'lead' } as never });
      }
      const bTick = await settled(B);
      await pollUntil(async () => {
        c.state.clock += FEED_HEADS_MS;
        expect(await poll(c.app, A, admin, memoryAnswer.cursor)).toEqual(memoryAnswer);
        return (c.heads.headOf(B.tenantId) ?? -1n) >= bTick;
      }, WAIT_MS);
      // B's head is above A's cursor now, and A's answer is still the same memory answer.
      expect(bTick > at).toBe(true);
      c.state.clock += FEED_HEADS_MS;
      expect(await poll(c.app, A, admin, memoryAnswer.cursor)).toEqual(memoryAnswer);

      // A's head is a tick of A below A's cursor (A wrote before it: the deals of `beforeAll` and
      // of the cases above, read by the heads' first read); A's next write is at or above it.
      const headBefore = c.heads.headOf(A.tenantId);
      expect(headBefore).not.toBeNull();
      expect((headBefore ?? at) < at).toBe(true);
      const id = await createDeal(app, A, A.members.sales, 'k1 after the cursor');
      const aTick = await settled(A);
      expect(aTick >= at).toBe(true);
      const named = await pollUntil(async () => {
        c.state.clock += FEED_HEADS_MS;
        const answer = await poll(c.app, A, admin, memoryAnswer.cursor);
        if (answer.cursor === memoryAnswer.cursor) {
          // Still the memory answer: only while the heads have not seen A's write.
          expect(answer).toEqual(memoryAnswer);
          const head = c.heads.headOf(A.tenantId);
          expect(head === null || head < at).toBe(true);
          return null;
        }
        return answer;
      }, WAIT_MS);
      expect(named.reset).toBe(false);
      expect(named.types.find((t) => t.typeId === DEAL)?.ids).toContain(id);
    },
    CASE_MS,
  );

  it(
    "tenant procedure changes.since: after a role change of a user, that user's next answers carry the new permissionsVersion once the heads saw the change",
    async () => {
      // A role cache without lag: how long the shared one's 30 s may keep old versions is bounded
      // by FEED_VERSIONS_SETTLE_MS (packages/server/test/feed/memory.test.ts).
      const roles = createRoleCache({ ttlMs: 0 });
      const mover = B.mover;
      const { c, memoryAnswer } = await settledMemory(B, mover, roles);
      const me = async () =>
        ((await call(c.app, B, mover, 'me.get', undefined)).data as { permissionsVersion: number })
          .permissionsVersion;
      const before = await me();
      expect(memoryAnswer.permissionsVersion).toBe(before);

      await setUserRoles(B.db, seedActor, mover.userId, [ROLE_IDS.sales]);
      const after = await me();
      expect(after).not.toBe(before);
      const tick = await settled(B);
      const moved = await pollUntil(async () => {
        c.state.clock += FEED_HEADS_MS;
        const answer = await poll(c.app, B, mover, memoryAnswer.cursor);
        if ((c.heads.headOf(B.tenantId) ?? -1n) < tick) {
          // The heads have not seen the change: the memory answer as it was.
          expect(answer).toEqual(memoryAnswer);
          return null;
        }
        expect(answer.permissionsVersion).toBe(after);
        return answer;
      }, WAIT_MS);
      // Every answer after it, memory answers included, carries the new version.
      let cursor = moved.cursor;
      for (let i = 0; i < 3; i += 1) {
        c.state.clock += FEED_HEADS_MS;
        const answer = await poll(c.app, B, mover, cursor);
        expect(answer.permissionsVersion).toBe(after);
        cursor = answer.cursor;
      }
      const again = await untilMemory(c, B, mover, cursor);
      expect(again.permissionsVersion).toBe(after);
      // Polls of the old cursor too: the old version is remembered nowhere.
      c.state.clock += FEED_HEADS_MS;
      expect((await poll(c.app, B, mover, memoryAnswer.cursor)).permissionsVersion).toBe(after);
      roles.clear();
    },
    CASE_MS,
  );
});

// ---------- records.totals ----------

/** A filter no other case uses: its key is new, so the first request computes. */
const fresh = (label: string) => ({
  v: 1,
  root: { op: 'ne', left: { field: NAME }, right: { value: `k1 ${label} ${newId()}` } },
});
const byOwner = { v: 1, root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } } };

interface Totalled {
  status: number;
  value: unknown;
  data: unknown;
  /** The memory's runs of this request: none when it did not ask the memory. */
  runs: { key: string; computed: boolean }[];
}

/** One `records.totals` of `m` with the memory's runs it made. */
async function totalsOf(
  ws: Workspace,
  m: Member,
  query: Record<string, unknown>,
  headers: Record<string, string> = {},
): Promise<Totalled> {
  const from = runs.length;
  const res = await call(app, ws, m, 'records.totals', { typeId: DEAL, ...query }, headers);
  const value =
    res.status === 200 ? (res.data as TotalsResult).groups[0]?.values[0] : (undefined as unknown);
  return { status: res.status, value, data: res.data, runs: runs.slice(from) };
}

const COUNT = { measures: [{ fn: 'count' }] };

/** The count of `m` with `filter`, computed now (`fresh: true`, never through the memory). */
async function realCount(ws: Workspace, m: Member, filter: unknown): Promise<unknown> {
  const got = await totalsOf(ws, m, { ...COUNT, filter, fresh: true });
  expect(got.status, JSON.stringify(got.data)).toBe(200);
  expect(got.runs).toEqual([]);
  return got.value;
}

/** A request that went through the memory once and computed (or not). */
function expectRun(got: Totalled, computed: boolean, label: string): string {
  expect(got.status, `${label}: ${JSON.stringify(got.data)}`).toBe(200);
  expect(
    got.runs.map((r) => r.computed),
    label,
  ).toEqual([computed]);
  return got.runs[0]?.key ?? '';
}

describe('records.totals on tenants with changes.feed', () => {
  it('tenant procedure records.totals: two users of one tenant with different read rules never receive each other’s total', async () => {
    const admin = A.members.admin;
    const own = A.members.limited;
    for (const [first, second] of [
      [admin, own],
      [own, admin],
    ] as const) {
      const filter = fresh('rules');
      const one = await totalsOf(A, first, { ...COUNT, filter });
      const keyOne = expectRun(one, true, `${first.role} first`);
      const two = await totalsOf(A, second, { ...COUNT, filter });
      const keyTwo = expectRun(two, true, `${second.role} second`);
      expect(keyTwo).not.toBe(keyOne);
      expect(one.value).toBe(await realCount(A, first, filter));
      expect(two.value).toBe(await realCount(A, second, filter));
      expect(one.value).not.toBe(two.value);
    }
  });

  it('tenant procedure records.totals: two users of one tenant with the same read rule but different hidden fields never receive each other’s total', async () => {
    const admin = A.members.admin;
    const viewer = A.members.viewer;
    const filter = fresh('hidden');
    // B's own amount in the same field: without the tenant's policy it is in A's sum below.
    await createDeal(app, B, B.members.admin, 'k1 b amount', { amount: 900, currency: 'EUR' });
    const adminCount = await totalsOf(A, admin, { ...COUNT, filter });
    const viewerCount = await totalsOf(A, viewer, { ...COUNT, filter });
    expect(expectRun(viewerCount, true, 'viewer')).not.toBe(expectRun(adminCount, true, 'admin'));
    // The sum of the field the viewer may not see: kept for the admin, refused to the viewer.
    const sum = { measures: [{ fn: 'sum', field: AMOUNT }], filter };
    const adminSum = await totalsOf(A, admin, sum);
    expectRun(adminSum, true, 'admin sum');
    expect(adminSum.value).toEqual([{ currency: 'EUR', amount: 1250 }]);
    const viewerSum = await totalsOf(A, viewer, sum);
    expect(viewerSum.status, JSON.stringify(viewerSum.data)).toBe(422);
    expect(
      (viewerSum.data as { data?: { issues?: { code: string }[] } }).data?.issues?.map(
        (i) => i.code,
      ),
    ).toEqual(['unknown_field']);
    expect(viewerSum.runs).toEqual([]);
    expect(withoutIds(JSON.stringify(viewerSum.data))).not.toContain('1250');
  });

  it('tenant procedure records.totals: two tenants with the same type id and the same rule never receive each other’s total', async () => {
    const filter = fresh('tenants');
    const ofB = await totalsOf(B, B.members.admin, { ...COUNT, filter });
    const keyB = expectRun(ofB, true, 'B');
    const ofA = await totalsOf(A, A.members.admin, { ...COUNT, filter });
    const keyA = expectRun(ofA, true, 'A');
    expect(keyA.startsWith(`${A.tenantId}:`)).toBe(true);
    expect(keyB.startsWith(`${B.tenantId}:`)).toBe(true);
    expect(ofA.value).toBe(await realCount(A, A.members.admin, filter));
    expect(ofB.value).toBe(await realCount(B, B.members.admin, filter));
    expect(ofA.value).not.toBe(ofB.value);
    // And back: B's next equal request is B's own kept total.
    const againB = await totalsOf(B, B.members.admin, { ...COUNT, filter });
    expect(expectRun(againB, false, 'B again')).toBe(keyB);
    expect(againB.value).toBe(ofB.value);
  });

  it('tenant procedure records.totals: two users with an equal rule whose condition or filter names user.id never share a total', async () => {
    // The rule `x_k1_own` names user.id: limited owns 2 deals, mover 3.
    const filter = fresh('own rule');
    const limited = await totalsOf(A, A.members.limited, { ...COUNT, filter });
    const mover = await totalsOf(A, A.mover, { ...COUNT, filter });
    expect(expectRun(mover, true, 'mover')).not.toBe(expectRun(limited, true, 'limited'));
    expect(limited.value).toBe(await realCount(A, A.members.limited, filter));
    expect(mover.value).toBe(await realCount(A, A.mover, filter));
    expect(limited.value).not.toBe(mover.value);
    // The rule `admin` and `sales` share, but their filter names user.id: the admin owns deals,
    // sales owns fewer.
    const admin = await totalsOf(A, A.members.admin, { ...COUNT, filter: byOwner });
    const sales = await totalsOf(A, A.members.sales, { ...COUNT, filter: byOwner });
    expect(expectRun(sales, true, 'sales')).not.toBe(expectRun(admin, true, 'admin'));
    expect(admin.value).toBe(await realCount(A, A.members.admin, byOwner));
    expect(sales.value).toBe(await realCount(A, A.members.sales, byOwner));
    expect(admin.value).not.toBe(sales.value);
  });

  it('tenant procedure records.totals: a preview request never receives a kept total nor leaves one', async () => {
    const admin = A.members.admin;
    const preview = { 'x-config-preview': '1' };
    // A preview first: it computes without the memory and leaves nothing for the published.
    const filter = fresh('preview');
    const size = inner.size;
    const first = await totalsOf(A, admin, { ...COUNT, filter }, preview);
    expect(first.status, JSON.stringify(first.data)).toBe(200);
    expect(first.runs).toEqual([]);
    expect(inner.size).toBe(size);
    const published = await totalsOf(A, admin, { ...COUNT, filter });
    const key = expectRun(published, true, 'published after the preview');
    // A deal written where the memory does not see it: the kept total is now behind.
    const store = await storeOf(A, A.members.sales);
    await store.create(DEAL, { values: { [NAME]: 'k1 preview deal', [STAGE]: 'lead' } as never });
    const real = await realCount(A, admin, filter);
    expect(real).not.toBe(published.value);
    // The preview does not receive the kept total: it computes the real one.
    const second = await totalsOf(A, admin, { ...COUNT, filter }, preview);
    expect(second.runs).toEqual([]);
    expect(second.value).toBe(real);
    expect(inner.size).toBe(size + 1);
    // The published request still gets the kept total: the preview did not replace it.
    const kept = await totalsOf(A, admin, { ...COUNT, filter });
    expect(expectRun(kept, false, 'published again')).toBe(key);
    expect(kept.value).toBe(published.value);
  });

  it('tenant procedure records.totals: two users with an equal rule and equal hidden fields share one computation', async () => {
    const filter = fresh('share');
    const admin = await totalsOf(A, A.members.admin, { ...COUNT, filter });
    const sales = await totalsOf(A, A.members.sales, { ...COUNT, filter });
    expect(expectRun(sales, false, 'sales')).toBe(expectRun(admin, true, 'admin'));
    expect(sales.value).toBe(admin.value);
    expect(sales.value).toBe(await realCount(A, A.members.sales, filter));
  });
});
