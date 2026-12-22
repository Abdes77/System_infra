// T06AS10: the harness of `pnpm kpi:feed` (tools/kpi/feed.mjs), one process on database
// `erp_feed_kpi`, always started as `node --import tsx --import ./tools/kpi/feed-hooks.mjs
// tools/kpi/feed-run.ts` (the hook gives every import of `@erp/db` the statement counter of
// feed-db-count.ts). It prints progress lines and, at the end, `KFD_RESULT {json}` with the raw
// measurements that feed.mjs turns into readings; it exits 1 without that line when something
// broke. Tools only: nothing here is product code.
//
// Setup: the CRM template, one tenant with `changes.feed` (an override, as the tests do), 50
// users of the template's role `admin`, one user of a role of the tenant's own that hides the
// deal amount (another read rule), a writer; each user signed in through the real sign-in.
//
// - KFD1 freshness (no held transaction): 240 deals created through the record store, one every
//   100 ms, while one user polls `changes.since` through the HTTP request path (testApp,
//   app.fetch with the session cookie) every 100 ms from its last cursor. Per change: its commit
//   time, the start of the first poll that named it, the start of the first poll that started
//   1.5 s or more after the commit.
// - KFD5 shared totals: the process's totals memory is replaced by a counting one
//   (`setTotalsMemoryForTests`); 500 equal `records.totals` requests by the 50 users, one every
//   20 ms, and 10 by the user of the other rule in the same window. Each request runs in an
//   AsyncLocalStorage context naming its user, so every key the memory is asked for, and every
//   computation, is tied to the group of the user who asked.
// - KFD3 idle poll: once the versions of the tenant's last change have settled, polls from the
//   poller's cursor until a poll costs no statement; then the database's statistics are read
//   (after the 10 s flush of PostgreSQL's statistics), 1,000 polls run 10 at a time, and the
//   counters and the statistics are read again.
// - KFD2 nothing skipped: the process's transaction limit is 30 s; 8 writers create 20,000 deals
//   through the record store, at most 80 per second together; 40 of them in a transaction held
//   1 to 20 s (a pre-commit check of this process takes the transaction number, then awaits a
//   timer; the record is written after it). 50 pollers read the change log as the procedure's
//   database way does (`readChanges` in a read transaction of the tenant) from their own cursor,
//   200 to 700 ms apart, until their cursor passed every write. Each counts the deliveries per
//   record id (`countDeliveries` of feed.mjs).
// - KFD4 large import: 50,000 deals created through the record store (10 at a time), then 25
//   polls through the request path from the cursor before them, each timed.
import { AsyncLocalStorage } from 'node:async_hooks';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import type { ConfigDoc, ConfigObject } from '../../packages/config/src/index.ts';
import { commitVersion } from '../../packages/config/src/server/index.ts';
import {
  type Actor,
  getTenantDb,
  readChanges,
  registerPreCommitCheck,
  setTransactionLimitMs,
} from '../../packages/db/src/index.ts';
import { withConn } from '../../packages/db/src/testing.ts';
import { setUserRoles } from '../../packages/permissions/src/server/index.ts';
import {
  createTotalsMemory,
  type RecordStore,
  type TotalsMemory,
} from '../../packages/records/src/index.ts';
import { accessFor, setTotalsMemoryForTests } from '../../packages/server/src/context.ts';
import { FEED_TXID_MAX } from '../../packages/server/src/feed/cursor.ts';
import { FEED_VERSIONS_SETTLE_MS, type SinceAnswer } from '../../packages/server/src/feed/since.ts';
import { seedTenant, signInAs, testApp } from '../../packages/server/src/testing.ts';
import { readTemplate, seedTemplate, templatesDir } from '../seed/templates.mjs';
import {
  countDeliveries,
  KFD1_AFTER_MS,
  KFD1_CHANGES,
  KFD1_GAP_MS,
  KFD1_POLL_MS,
  KFD2_CHANGES,
  KFD2_HELD,
  KFD2_HELD_MAX_MS,
  KFD2_HELD_MIN_MS,
  KFD2_POLLERS,
  KFD2_RATE,
  KFD2_WRITERS,
  KFD3_PARALLEL,
  KFD3_POLLS,
  KFD4_POLLS,
  KFD4_ROWS,
  KFD5_OTHER_REQUESTS,
  KFD5_REQUESTS,
  KFD5_USERS,
  KFD5_WINDOW_MS,
  RESULT_PREFIX,
} from './feed.mjs';
import { counted } from './feed-db-count.ts';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const t0 = Date.now();
const log = (line: string) =>
  console.log(`feed-run: ${line} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
const actor = (): Actor => ({ userId: null, staffId: null, requestId: 'kpi-feed-seed' });

// ---------- the workspace ----------

const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };
const objects = crm.doc.objects as ConfigObject[];
const objectOf = (kind: ConfigObject['kind'], key: string, typeId?: string): string => {
  const found = objects.find(
    (o) =>
      o.kind === kind &&
      o.key === key &&
      (typeId === undefined || (o.body as { typeId?: string }).typeId === typeId),
  );
  if (!found) throw new Error(`crm has no ${kind} ${key}`);
  return found.id;
};
const DEAL = objectOf('record_type', 'deal');
const NAME = objectOf('field', 'name', DEAL);
const STAGE = objectOf('field', 'stage', DEAL);
const AMOUNT = objectOf('field', 'amount', DEAL);
const ADMIN_ROLE = objectOf('role', 'admin');
/** A role of the tenant's own: reads deals but never their amount (another read rule). */
const OTHER_ROLE = '0190f300-0000-7000-8000-00000000fd05';
const otherRole = {
  id: OTHER_ROLE,
  kind: 'role',
  key: 'x_kfd_other',
  rev: 1,
  body: {
    name: { en: 'KFD other rule' },
    grants: {},
    rules: { [DEAL]: { read: { allow: true }, fields: { [AMOUNT]: 'hidden' } } },
  },
} as ConfigObject;

interface Session {
  userId: string;
  cookie: string;
}
interface Workspace {
  tenantId: string;
  host: string;
  users: Session[];
  other: Session;
  writerId: string;
}

async function workspace(): Promise<Workspace> {
  const seeded: { version: number } = await withConn('admin', 'platform', (conn) =>
    seedTemplate(conn, actor(), join(templatesDir, 'crm')),
  );
  const tag = Date.now().toString(36);
  const emails = Array.from({ length: KFD5_USERS }, (_, i) => `kfd-${tag}-u${i}@example.test`);
  const otherEmail = `kfd-${tag}-other@example.test`;
  const writerEmail = `kfd-${tag}-writer@example.test`;
  const tenant = await seedTenant({
    subdomain: `kfd${tag}`,
    plan: 'standard',
    users: [...emails, otherEmail, writerEmail],
  });
  const db = getTenantDb(tenant.tenantId);
  await commitVersion(db, actor(), {
    source: 'provision',
    expectedVersion: null,
    pins: [{ templateId: crm.id, version: seeded.version }],
    doc: { schemaVersion: 1, objects: [otherRole] },
  });
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `insert into platform.features (key) values ('changes.feed') on conflict do nothing`,
    );
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, '{"changes.feed": true}'::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || '{"changes.feed": true}'::jsonb`,
      [tenant.tenantId],
    );
  });
  const idOf = (email: string) => tenant.users[email] as string;
  for (const email of [...emails, writerEmail]) {
    await setUserRoles(db, actor(), idOf(email), [ADMIN_ROLE]);
  }
  await setUserRoles(db, actor(), idOf(otherEmail), [OTHER_ROLE]);
  const users: Session[] = [];
  for (const email of emails) {
    const s = await signInAs(email, tenant.host);
    users.push({ userId: s.userId, cookie: s.cookie });
  }
  const o = await signInAs(otherEmail, tenant.host);
  return {
    tenantId: tenant.tenantId,
    host: tenant.host,
    users,
    other: { userId: o.userId, cookie: o.cookie },
    writerId: idOf(writerEmail),
  };
}

// ---------- calls ----------

const app = testApp();
/** The user each request runs for (KFD5 ties the totals memory's keys to it). */
const requestUser = new AsyncLocalStorage<{ group: 'one' | 'other' }>();

async function rpc(
  ws: Workspace,
  user: Session,
  procedure: string,
  input: unknown,
): Promise<{ status: number; data: unknown }> {
  const res = await app.fetch(
    new Request(`https://${ws.host}/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${ws.host}`,
        cookie: user.cookie,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  const body = text ? (JSON.parse(text) as { json?: unknown }) : {};
  return { status: res.status, data: body.json };
}

/** One poll of `changes.since` through the request path; throws on an error answer. */
async function poll(ws: Workspace, user: Session, cursor: string | null): Promise<SinceAnswer> {
  const res = await rpc(ws, user, 'changes.since', { cursor });
  if (res.status !== 200) {
    throw new Error(`changes.since answered ${res.status}: ${JSON.stringify(res.data)}`);
  }
  return res.data as SinceAnswer;
}

const dealIds = (answer: SinceAnswer): string[] =>
  answer.types.find((t) => t.typeId === DEAL)?.ids ?? [];

async function writerStore(ws: Workspace): Promise<RecordStore> {
  const access = await accessFor({
    tenantId: ws.tenantId,
    user: { id: ws.writerId },
    features: ['core'],
    db: getTenantDb(ws.tenantId),
    actor: { userId: ws.writerId, staffId: null, requestId: 'kpi-feed-writer' },
  });
  return access.store;
}

let made = 0;
async function createDeal(store: RecordStore): Promise<string> {
  made += 1;
  const row = await store.create(DEAL, {
    values: { [NAME]: `kfd deal ${made}`, [STAGE]: 'lead' } as never,
  });
  return row.id;
}

// ---------- KFD1 ----------

async function measureKfd1(ws: Workspace, store: RecordStore) {
  const poller = ws.users[0] as Session;
  let cursor = (await poll(ws, poller, null)).cursor;
  const commits: { id: string; commitAt: number }[] = [];
  const firstSeen = new Map<string, number>();
  const pollStarts: number[] = [];
  let writing = true;
  let lastCommit = 0;
  const polling = (async () => {
    for (;;) {
      const start = Date.now();
      // Stops once a poll started 1.5 s after the last commit and every change was named (or
      // 15 s after the last commit).
      // A poll that started 1.5 s or more after the last commit must be among them, or the last
      // change has no next poll (a slow poll may jump past the window).
      const after = start - lastCommit;
      const named = firstSeen.size >= commits.length;
      const nextTaken = (pollStarts.at(-1) ?? 0) >= lastCommit + KFD1_AFTER_MS;
      if (
        !writing &&
        nextTaken &&
        after > KFD1_AFTER_MS + 2 * KFD1_POLL_MS &&
        (named || after > 15_000)
      )
        break;
      pollStarts.push(start);
      const answer = await poll(ws, poller, cursor);
      if (answer.reset || answer.all) {
        throw new Error(`KFD1: an answer said ${answer.reset ? 'reset' : 'all'}`);
      }
      for (const id of dealIds(answer)) if (!firstSeen.has(id)) firstSeen.set(id, start);
      cursor = answer.cursor;
      await sleep(Math.max(0, start + KFD1_POLL_MS - Date.now()));
    }
  })();
  try {
    for (let i = 0; i < KFD1_CHANGES; i++) {
      const at = Date.now();
      const id = await createDeal(store);
      lastCommit = Date.now();
      commits.push({ id, commitAt: lastCommit });
      await sleep(Math.max(0, at + KFD1_GAP_MS - Date.now()));
    }
  } finally {
    writing = false;
  }
  await polling;
  const changes = commits.map((c) => ({
    commitAt: c.commitAt,
    seenAt: firstSeen.get(c.id) ?? null,
    nextPollAt: pollStarts.find((s) => s >= c.commitAt + KFD1_AFTER_MS) ?? null,
  }));
  log(`KFD1: ${commits.length} changes, ${pollStarts.length} polls, ${firstSeen.size} named`);
  return {
    result: {
      changes,
      pollMs: KFD1_POLL_MS,
      waitedMs: (pollStarts.at(-1) ?? lastCommit) - (commits[0]?.commitAt ?? 0),
    },
    cursor,
    lastWrite: lastCommit,
  };
}

// ---------- KFD5 ----------

async function measureKfd5(ws: Workspace) {
  const inner = createTotalsMemory();
  const keys = { one: new Set<string>(), other: new Set<string>() };
  const computed = { one: 0, other: 0 };
  /** The requests that reached the memory: one each, or a total was computed past the counter. */
  const asked = { one: 0, other: 0 };
  /** The keys the other user's requests asked for. */
  const otherAsked: string[] = [];
  const memory: TotalsMemory = {
    read: (key, head) => inner.read(key, head),
    write: (key, head, result) => inner.write(key, head, result),
    run(key, head, compute) {
      const group = requestUser.getStore()?.group;
      if (!group) throw new Error('KFD5: a totals request outside a measured request');
      keys[group].add(key);
      asked[group] += 1;
      if (group === 'other') otherAsked.push(key);
      return inner.run(key, head, () => {
        computed[group] += 1;
        return compute();
      });
    },
    forget: (prefix) => inner.forget(prefix),
    clear: () => inner.clear(),
    get size() {
      return inner.size;
    },
  };
  setTotalsMemoryForTests(memory);
  const input = { typeId: DEAL, measures: [{ fn: 'count' }] };
  const gap = Math.floor(KFD5_WINDOW_MS / KFD5_REQUESTS) - 1;
  const otherEvery = Math.floor(KFD5_REQUESTS / KFD5_OTHER_REQUESTS);
  const calls: Promise<number>[] = [];
  let otherRequests = 0;
  const oneUsers = new Set<string>();
  const call = (group: 'one' | 'other', user: Session) =>
    requestUser.run({ group }, () =>
      rpc(ws, user, 'records.totals', input).then((r) => (r.status === 200 ? 0 : 1)),
    );
  const first = Date.now();
  let last = first;
  for (let i = 0; i < KFD5_REQUESTS; i++) {
    const due = first + i * gap;
    await sleep(Math.max(0, due - Date.now()));
    last = Date.now();
    const user = ws.users[i % KFD5_USERS] as Session;
    oneUsers.add(user.userId);
    calls.push(call('one', user));
    if (i % otherEvery === otherEvery - 1) {
      otherRequests += 1;
      calls.push(call('other', ws.other));
    }
  }
  const errors = (await Promise.all(calls)).reduce((a, b) => a + b, 0);
  setTotalsMemoryForTests(null);
  const shared = otherAsked.filter((k) => keys.one.has(k)).length;
  log(`KFD5: ${calls.length} requests, ${computed.one} + ${computed.other} computations`);
  return {
    requests: KFD5_REQUESTS,
    users: oneUsers.size,
    spanMs: last - first,
    errors,
    computations: computed.one,
    memoryRuns: asked.one,
    keys: keys.one.size,
    other: {
      requests: otherRequests,
      computations: computed.other,
      memoryRuns: asked.other,
      shared,
    },
  };
}

// ---------- KFD3 ----------

/**
 * Rows written in the measurement's database, from PostgreSQL's own statistics: inserted,
 * updated and deleted rows of every table of every schema of the product (platform, tenant and
 * the others); the system catalogs, which statistics and vacuum also write, are left out.
 */
async function databaseWrites(): Promise<number> {
  const [row] = await withConn('migrator', 'platform', (c) =>
    c.query<{ n: string }>(
      `select coalesce(sum(n_tup_ins + n_tup_upd + n_tup_del), 0)::text as n
         from pg_stat_all_tables
        where schemaname not in ('pg_catalog', 'information_schema')
          and schemaname not like 'pg_toast%'`,
    ),
  );
  return Number(row?.n);
}
/** PostgreSQL flushes an idle backend's statistics within 10 s. */
const STATS_FLUSH_MS = 12_000;

async function measureKfd3(ws: Workspace, from: string, lastWrite: number) {
  const poller = ws.users[0] as Session;
  // Versions built less than FEED_VERSIONS_SETTLE_MS after the last change are used only that
  // long: wait until a database answer is settled, so the memory answer holds through the run.
  await sleep(Math.max(0, lastWrite + FEED_VERSIONS_SETTLE_MS + 3000 - Date.now()));
  let cursor = from;
  let memoryAnswer: SinceAnswer | null = null;
  // The database answers before the memory answer prove that the counter counts.
  const warmStart = counted().statements;
  for (let i = 0; i < 50 && memoryAnswer === null; i++) {
    const before = counted().statements;
    const answer = await poll(ws, poller, cursor);
    if (counted().statements === before) memoryAnswer = answer;
    else cursor = answer.cursor;
    await sleep(200);
  }
  if (memoryAnswer === null) throw new Error('KFD3: no poll was answered from memory');
  const warmupStatements = counted().statements - warmStart;
  const expected = JSON.stringify(memoryAnswer);
  await sleep(STATS_FLUSH_MS);
  const writesBefore = await databaseWrites();
  const before = counted();
  let polls = 0;
  let notMemory = 0;
  for (let i = 0; i < KFD3_POLLS; i += KFD3_PARALLEL) {
    const answers = await Promise.all(
      Array.from({ length: KFD3_PARALLEL }, () => poll(ws, poller, cursor)),
    );
    polls += answers.length;
    for (const a of answers) if (JSON.stringify(a) !== expected) notMemory += 1;
  }
  const after = counted();
  await sleep(STATS_FLUSH_MS);
  const writesAfter = await databaseWrites();
  log(`KFD3: ${polls} polls, ${after.statements - before.statements} statements`);
  return {
    polls,
    notMemory,
    warmupStatements,
    statements: after.statements - before.statements,
    writes: after.writes - before.writes,
    headsReads: after.headsReads - before.headsReads,
    dbWrites: writesAfter - writesBefore,
  };
}

// ---------- KFD2 ----------

/** The hold of the write in flight in this async context (a pre-commit check reads it). */
const holding = new AsyncLocalStorage<{ ms: number; heldMs?: number }>();

async function measureKfd2(ws: Workspace) {
  setTransactionLimitMs(30_000);
  const removeCheck = registerPreCommitCheck(async (_change, tx) => {
    const hold = holding.getStore();
    if (!hold) return;
    // The transaction number is taken first (it holds the database's horizon back), then the
    // transaction waits between two statements; the record is written after the wait.
    const start = Date.now();
    await tx.query('select pg_current_xact_id()::text as txid');
    await sleep(hold.ms);
    await tx.query('select 1');
    hold.heldMs = Date.now() - start;
  });
  const db = getTenantDb(ws.tenantId);
  const startCursor = await db.read((tx) => readChanges(tx, FEED_TXID_MAX));
  const expected = new Set<string>();
  // The 40 holds: 1 to 20 s spread evenly, at changes spread over the middle of the run.
  const holds = new Map<number, number>();
  for (let i = 0; i < KFD2_HELD; i++) {
    const ms = Math.round(
      KFD2_HELD_MIN_MS + ((KFD2_HELD_MAX_MS - KFD2_HELD_MIN_MS) * i) / (KFD2_HELD - 1),
    );
    let at: number;
    do at = Math.floor(KFD2_CHANGES * (0.05 + 0.85 * Math.random()));
    while (holds.has(at));
    holds.set(at, ms);
  }
  const heldMs: number[] = [];
  let next = 0;
  let nextSlot = Date.now();
  /** The next change to write, at most KFD2_RATE per second over all writers. */
  const take = async (): Promise<number | null> => {
    if (next >= KFD2_CHANGES) return null;
    const n = next++;
    const slot = Math.max(Date.now(), nextSlot);
    nextSlot = slot + 1000 / KFD2_RATE;
    await sleep(slot - Date.now());
    return n;
  };
  const stores = await Promise.all(Array.from({ length: KFD2_WRITERS }, () => writerStore(ws)));
  let writersDone = false;
  const started = Date.now();
  const writers = stores.map(async (store) => {
    for (;;) {
      const n = await take();
      if (n === null) return;
      const ms = holds.get(n);
      if (ms === undefined) {
        expected.add(await createDeal(store));
      } else {
        const hold: { ms: number; heldMs?: number } = { ms };
        expected.add(await holding.run(hold, () => createDeal(store)));
        heldMs.push(hold.heldMs ?? 0);
      }
    }
  });
  let endHorizon: bigint | null = null;
  const pollers = Array.from({ length: KFD2_POLLERS }, async () => {
    const seen = new Map<string, number>();
    let cursor = startCursor.horizon;
    let polls = 0;
    let overflow = 0;
    for (;;) {
      const read = await db.read((tx) => readChanges(tx, cursor));
      polls += 1;
      if (read.epoch !== startCursor.epoch) throw new Error('KFD2: the epoch changed');
      if (read.overflow) overflow += 1;
      for (const row of read.rows) {
        if (row.typeId !== DEAL || row.recordId === null) continue;
        seen.set(row.recordId, (seen.get(row.recordId) ?? 0) + 1);
      }
      cursor = read.horizon;
      if (writersDone && endHorizon !== null && cursor >= endHorizon) break;
      await sleep(200 + Math.floor(Math.random() * 500));
    }
    return { polls, overflow, seen };
  });
  const progress = setInterval(() => log(`KFD2: ${next} of ${KFD2_CHANGES} changes`), 30_000);
  try {
    await Promise.all(writers);
  } finally {
    clearInterval(progress);
  }
  // Every write has ended: the horizon read now is above each of them.
  endHorizon = (await db.read((tx) => readChanges(tx, FEED_TXID_MAX))).horizon;
  writersDone = true;
  const tookMs = Date.now() - started;
  const ended = await Promise.all(pollers);
  removeCheck();
  const [log2] = await db.read((tx) =>
    tx.query<{ n: string; r: string }>(
      `select count(*)::text as n, count(distinct record_id)::text as r from tenant.change_log
        where tenant_id = $1::uuid and type_id = $2::uuid and record_id = any($3::uuid[])`,
      [ws.tenantId, DEAL, [...expected]],
    ),
  );
  log(`KFD2: ${expected.size} changes in ${(tookMs / 1000).toFixed(1)} s, ${heldMs.length} held`);
  return {
    changes: expected.size,
    writers: KFD2_WRITERS,
    held: heldMs,
    pollers: ended.map((p) => ({
      polls: p.polls,
      overflow: p.overflow,
      ...countDeliveries(expected, p.seen),
    })),
    logRows: Number(log2?.n),
    logRecords: Number(log2?.r),
    tookMs,
  };
}

// ---------- KFD4 ----------

async function measureKfd4(ws: Workspace) {
  const poller = ws.users[1] as Session;
  const from = (await poll(ws, poller, null)).cursor;
  const stores = await Promise.all(Array.from({ length: 10 }, () => writerStore(ws)));
  let next = 0;
  const started = Date.now();
  const progress = setInterval(() => log(`KFD4: ${next} of ${KFD4_ROWS} rows`), 30_000);
  try {
    await Promise.all(
      stores.map(async (store) => {
        while (next < KFD4_ROWS) {
          next += 1;
          await createDeal(store);
        }
      }),
    );
  } finally {
    clearInterval(progress);
  }
  log(`KFD4: ${next} rows in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  // Every write has ended, so each poll's horizon is above all of them.
  const timesMs: number[] = [];
  let allAnswers = 0;
  for (let i = 0; i < KFD4_POLLS; i++) {
    const start = performance.now();
    const answer = await poll(ws, poller, from);
    timesMs.push(performance.now() - start);
    if (answer.all && !answer.reset) allAnswers += 1;
  }
  return { rows: next, timesMs, allAnswers };
}

// ---------- the run ----------

async function main(): Promise<void> {
  log('seeding');
  const ws = await workspace();
  log(`tenant ${ws.tenantId}: ${ws.users.length + 1} users signed in`);
  const store = await writerStore(ws);
  const kfd1 = await measureKfd1(ws, store);
  const kfd5 = await measureKfd5(ws);
  const kfd3 = await measureKfd3(ws, kfd1.cursor, kfd1.lastWrite);
  const kfd2 = await measureKfd2(ws);
  const kfd4 = await measureKfd4(ws);
  console.log(`${RESULT_PREFIX}${JSON.stringify({ kfd1: kfd1.result, kfd2, kfd3, kfd4, kfd5 })}`);
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(`feed-run: ${error instanceof Error ? (error.stack ?? error.message) : error}`);
    process.exit(1);
  },
);
