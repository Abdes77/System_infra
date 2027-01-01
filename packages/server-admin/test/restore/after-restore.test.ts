// What people meet after a tenant restore, over the client API (docs/DECISIONS.md KR3-2 to KR3-6).
// One CRM workspace, walked through a chain of restores; every restore signs everyone out, so the
// client signs in again and keeps what it had read before:
// - no (record, version) it ever read comes back with other content, through a restore, a restore
//   to a point after the first one, the undo of that, one to a time before the first record, new
//   records, and one to the first point again;
// - a save of a record nobody changed is refused after a restore with the ordinary CONFLICT that
//   carries the current record, and works once the client has read it again;
// - the history of a record reads and pages over the jump, before and after a later restore;
// - a save sent while a swap holds the tenant's writes waits for it: up to the limit of its own
//   transaction, else it is answered when the swap is done.
// Three captures (tag `admin-restore-after`), dropped in `afterAll`.
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { signInAs, testApp } from '@erp/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  AMOUNT,
  answer,
  crmWorkspace,
  DEAL,
  NAME,
  STAGE,
  type Workspace,
} from '../../../server/test/procedures/support.ts';
import {
  type AdvanceOptions,
  advanceRun,
  loadRestoreRun,
  type RestoreRun,
  requestRun,
} from '../../src/restore/engine.ts';
import { registerRestoreReplay } from '../../src/restore/replay.ts';
import { type RestoreStaff, restoreKit, restoreStaffOwner } from './support.ts';
import { appliedEntries } from './swap-support.ts';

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

const kit = restoreKit('admin-restore-after');
const HOOK_MS = 120_000;
/** The chain: four restores (a dry and a real run each), under the load of `pnpm verify`. */
const CHAIN_MS = 300_000;

interface Row {
  id: string;
  version: number;
  values: Record<string, unknown>;
}
interface Failure {
  code: string;
  data?: { current?: Row; fields?: string[] };
}
interface History {
  entries: { version: number; action: string }[];
  nextCursor?: string;
}

const app = testApp();
let staff: RestoreStaff;
let ws: Workspace;
let session: Awaited<ReturnType<typeof signInAs>>;
let limitBefore: string | undefined;

const call = <T>(path: string, input: unknown) =>
  answer<T>(app.as(session, ws.host).call(path, input));
const signIn = async () => {
  session = await signInAs(ws.members.admin.email, ws.host);
};

// ---- the client: it remembers every version of every record it read ----

const read = new Map<string, string>();
/** Notes a record as read; a version read before must have the same content. */
function seen(row: Row): Row {
  const key = `${row.id} v${row.version}`;
  const content = JSON.stringify(Object.entries(row.values).sort());
  expect([key, content]).toEqual([key, read.get(key) ?? content]);
  read.set(key, content);
  return row;
}
/** Every deal as the client reads it now. */
async function look(): Promise<Row[]> {
  const res = await call<{ rows: Row[] }>('records.list', { typeId: DEAL, limit: 100 });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data.rows.map(seen);
}
async function get(id: string): Promise<Row> {
  const res = await call<Row>('records.get', { typeId: DEAL, id });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return seen(res.data);
}
async function create(name: string): Promise<Row> {
  const res = await call<Row>('records.create', {
    typeId: DEAL,
    values: { [NAME]: name, [STAGE]: 'lead', [AMOUNT]: { amount: 100, currency: 'EUR' } },
  });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return seen(res.data);
}
const save = <T>(id: string, expectedVersion: number, name: string) =>
  call<T>('records.update', { typeId: DEAL, id, expectedVersion, values: { [NAME]: name } });
/** Saves `name` over the record as it is now. */
async function rename(id: string, name: string): Promise<Row> {
  const res = await save<Row>(id, (await get(id)).version, name);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return seen(res.data);
}
/** The versions of the record's history, two entries a page. */
async function history(id: string): Promise<number[]> {
  const versions: number[] = [];
  let cursor: string | undefined;
  do {
    const res = await call<History>('records.history', {
      typeId: DEAL,
      id,
      limit: 2,
      ...(cursor === undefined ? {} : { cursor }),
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    versions.push(...res.data.entries.map((e) => e.version));
    cursor = res.data.nextCursor;
  } while (cursor !== undefined);
  return versions;
}

// ---- the engine ----

let ahead = 60_000;
/** A clock past every lease, and far enough ahead that a capture's moment may be restored to. */
const later = (): (() => Date) => {
  ahead += 61_000;
  const offset = ahead;
  return () => new Date(Date.now() + offset);
};
const engine = (): AdvanceOptions => ({
  leaseOwner: newId(),
  now: later(),
  source: kit.source,
  objectStore: null,
  budgetMs: 20_000,
});
async function runToEnd(runId: string): Promise<void> {
  for (let n = 0; n < 20; n++) {
    const res = await advanceRun(runId, engine());
    if (res.done || res.state === 'needs_command') break;
  }
  const run = (await loadRestoreRun(runId)) as RestoreRun;
  expect([run.state, run.errorCode]).toEqual(['done', null]);
}
async function preview(at: Date): Promise<string> {
  const { runId } = await requestRun(
    { tenantId: ws.tenantId, at: at.toISOString(), reason: 'after restore test' },
    staff.actor(),
    { source: kit.source, now: later() },
  );
  await runToEnd(runId);
  return runId;
}
async function start(previewRunId: string): Promise<string> {
  const { runId } = await requestRun(
    {
      previewRunId,
      confirmSubdomain: ws.host.split('.')[0] as string,
      confirmAccessChanges: true,
    },
    staff.actor(),
    { source: kit.source, now: later() },
  );
  return runId;
}
/** Restores the workspace to `at`; answers the versions its entry names. The client signs in. */
async function restore(at: Date): Promise<Record<string, number>> {
  const runId = await start(await preview(at));
  await runToEnd(runId);
  // Everyone is signed out: a form left open cannot save before its person signs in again.
  expect((await call('records.list', { typeId: DEAL })).status).toBe(401);
  await signIn();
  const [entry] = (await appliedEntries(ws.tenantId, runId)) as {
    versions: Record<string, number>;
  }[];
  return entry?.versions as Record<string, number>;
}
/** A capture of now; its moment is the restore point. */
async function capture(): Promise<Date> {
  const at = new Date();
  await kit.capture(at);
  return at;
}

beforeAll(async () => {
  limitBefore = process.env.TENANT_TX_LIMIT_MS;
  await kit.cleanUp();
  [staff, ws] = await Promise.all([restoreStaffOwner(), crmWorkspace()]);
  // Not made to look older, as the other restore tests do: the setup of a test run beside this one
  // closes tenants older than five minutes, and every capture here is later than the tenant anyway.
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      'records.history',
    ]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, '{"records.history": true}'::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || excluded.features`,
      [ws.tenantId],
    );
  });
  await signIn();
}, HOOK_MS);

afterAll(async () => {
  if (limitBefore === undefined) delete process.env.TENANT_TX_LIMIT_MS;
  else process.env.TENANT_TX_LIMIT_MS = limitBefore;
  resetJobs();
  await closeJobsHarness();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

describe('a client that remembers everything it read', () => {
  let empty: Date;
  let untouched: Row;
  let edited: Row;

  it(
    'never reads a version twice with other content, through a chain of restores',
    async () => {
      empty = await capture();
      untouched = await create('Nobody changes this one');
      edited = await create('Edited, 1');
      await rename(edited.id, 'Edited, 2');
      const first = await capture();
      await rename(edited.id, 'Edited, 3 (undone)');
      await rename(edited.id, 'Edited, 4 (undone)');
      const beforeFirst = await look();

      // 1. To the first point. A record nobody changed has a new version too.
      await restore(first);
      const [form] = beforeFirst.filter((r) => r.id === untouched.id) as [Row];
      const refused = await save<Failure>(untouched.id, form.version, 'From the open form');
      expect([refused.status, refused.data.code]).toEqual([409, 'CONFLICT']);
      // The answer carries what a client needs to offer a reload, and the content is the same.
      const current = refused.data.data?.current as Row;
      expect(current.version).toBeGreaterThan(form.version);
      expect(current.values).toEqual(form.values);
      const again = await save<Row>(untouched.id, current.version, 'After the reload');
      expect(again.status, JSON.stringify(again.data)).toBe(200);
      seen(again.data);
      expect((await get(edited.id)).values[NAME]).toBe('Edited, 2');
      // Its history has a gap where the versions jumped, and reads and pages over it.
      const jumped = await rename(edited.id, 'Edited after the first restore');
      expect(jumped.version).toBeGreaterThan(5);
      expect(await history(edited.id)).toEqual([jumped.version, 2, 1]);
      await look();

      // 2. To a point after the first restore, over the gap.
      const second = await capture();
      const lost = await rename(edited.id, 'Edited again (undone)');
      const { version: top } = lost;
      await restore(second);
      const back = await get(edited.id);
      expect(back.values[NAME]).toBe('Edited after the first restore');
      expect(back.version).toBeGreaterThan(top);
      expect(await history(edited.id)).toEqual([jumped.version, 2, 1]);
      await look();

      // 3. To a time before the first record, then new records in their place.
      await restore(empty);
      expect(await look()).toEqual([]);
      const fresh = await create('Edited, 1');
      expect([...read.keys()].filter((k) => k.startsWith(fresh.id))).toHaveLength(1);
      await rename(fresh.id, 'A new record');
      await look();

      // 4. To the first point again, before the gap was made.
      await restore(first);
      expect((await get(edited.id)).values[NAME]).toBe('Edited, 2');
      expect(await history(edited.id)).toEqual([2, 1]);
      const last = await look();
      expect(last.map((r) => r.id).sort()).toEqual([untouched.id, edited.id].sort());

      // Every version the client ever held of the records that are here again is refused.
      const held = [...read.keys()]
        .map((k) => k.split(' v') as [string, string])
        .filter(([id, v]) => last.some((r) => r.id === id && r.version !== Number(v)));
      expect(held.length).toBeGreaterThan(10);
      for (const [id, version] of held) {
        const res = await save<Failure>(id, Number(version), 'Stale');
        expect([id, version, res.status, res.data.code]).toEqual([id, version, 409, 'CONFLICT']);
      }
      expect(await look()).toEqual(last);
    },
    CHAIN_MS,
  );

  it(
    'a save sent while the swap runs waits for it, at most for the limit of its transaction',
    async () => {
      const point = await capture();
      const runId = await start(await preview(point));
      let release = () => {};
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      let reached = () => {};
      const holding = new Promise<void>((resolve) => {
        reached = resolve;
      });
      // The swap stands still inside its transaction, with its locks and before a row is replaced.
      const off = registerRestoreReplay({
        name: 'test.after.holds',
        before: async (_tx, ctx) => {
          if (ctx.tenantId !== ws.tenantId) return;
          reached();
          await released;
        },
        run: async () => {},
      });
      const held = await get(edited.id);
      process.env.TENANT_TX_LIMIT_MS = '0';
      const swap = runToEnd(runId);
      swap.catch(() => {});
      try {
        await Promise.race([holding, swap]);
        // Reading goes on. A save waits and ends with its own transaction's limit: nothing saved.
        expect((await get(edited.id)).version).toBe(held.version);
        process.env.TENANT_TX_LIMIT_MS = '1500';
        const began = performance.now();
        const late = await save<Failure>(edited.id, held.version, 'Waited too long');
        const ms = performance.now() - began;
        expect([late.status, late.data.code]).toEqual([429, 'TENANT_BUSY']);
        expect(ms).toBeGreaterThan(1_400);
        expect((await get(edited.id)).version).toBe(held.version);
        // One whose limit is not reached is answered once the swap is done: a conflict.
        process.env.TENANT_TX_LIMIT_MS = '30000';
        const waiting = save<Failure>(edited.id, held.version, 'Waited for the swap');
        await new Promise((resolve) => setTimeout(resolve, 300));
        release();
        const answered = await waiting;
        expect([answered.status, answered.data.code]).toEqual([409, 'CONFLICT']);
      } finally {
        release();
        await Promise.allSettled([swap]);
        off();
        if (limitBefore === undefined) delete process.env.TENANT_TX_LIMIT_MS;
        else process.env.TENANT_TX_LIMIT_MS = limitBefore;
      }
      await swap;
      await signIn();
      expect((await get(edited.id)).values).toEqual(held.values);
    },
    CHAIN_MS,
  );
});
