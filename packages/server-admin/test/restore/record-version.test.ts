// A tenant restore and the versions of its records (need A12-54-3; orders 313 and 319). A client
// that saves sends the version it read (`expectedVersion`), and the record store refuses the save
// when the record moved on. That holds only when a version never comes back with other content: a
// form or a phone may hold a version it read before a restore, or between a restore and its undo.
// The writes go through the real record store, the restore through the real engine and its swap:
// - B, never restored: the control, where the stale save is refused;
// - A: restored to a point its record was at version N, changed there by somebody else, then
//   saved by the client with the version N+1 it read before the restore;
// - U: restored in the same way, then the restore undone (a second restore, to a point after the
//   last change before the first), then saved with the version read between the two;
// - D: its record was deleted since the point, so the restore brings it back;
// - L: its record is only live (made after the point): the restore removes it, the undo brings it
//   back;
// - E: restored to the point, then to a time before its first record, then to the point again. The
//   table is empty before the last swap, so only the entries of the earlier ones know the version;
// - F: the stale save touches another field than the change it missed. Such a save is merged
//   without a restore (the control) and refused after one: what it was based on is gone;
// - W: a write is under way when the swap begins; its version counts too.
// Three captures (tag `admin-restore-record-version`), dropped in `afterAll`.
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import {
  ConflictError,
  createRecordStore,
  NotFoundError,
  type RecordRow,
  type RecordStore,
} from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { sampleSchema } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AdvanceOptions,
  advanceRun,
  loadRestoreRun,
  type RestoreRun,
  requestRun,
} from '../../src/restore/engine.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from './support.ts';
import { appliedEntries, backendOf, waiterOf } from './swap-support.ts';

const kit = restoreKit('admin-restore-record-version');
const HOOK_MS = 120_000;
/** A case with a dry and a real run (a snapshot of copies each), under the load of `pnpm verify`. */
const RUN_CASE_MS = 120_000;

const schema = sampleSchema();
const type = schema.types.find((t) => t.key === 'sample_json') as (typeof schema.types)[number];
const TEXT = type.fields.find((f) => f.key === 'text')?.id as string;
const EMAIL = type.fields.find((f) => f.key === 'email')?.id as string;

let staff: RestoreStaff;
/** A time before any record, the point of the first restore (version N) and of its undo (N+2). */
let emptyPoint: Date;
let point: Date;
let undoPoint: Date;

let ahead = 0;
const engine = (): AdvanceOptions => {
  ahead += 61_000;
  const offset = ahead;
  return {
    leaseOwner: newId(),
    now: () => new Date(Date.now() + offset),
    source: kit.source,
    objectStore: null,
    budgetMs: 20_000,
  };
};

async function runToEnd(runId: string): Promise<RestoreRun> {
  for (let i = 0; i < 20; i++) {
    const res = await advanceRun(runId, engine());
    if (res.done || res.state === 'needs_command') break;
  }
  const run = (await loadRestoreRun(runId)) as RestoreRun;
  expect([run.state, run.errorCode]).toEqual(['done', null]);
  return run;
}

/** Restores the tenant to `at`: a dry run, then the real one, which swapped the rows once. */
async function restoreTo(tenant: RestoreTestTenant, at: Date): Promise<Record<string, number>> {
  const dry = await requestRun(
    { tenantId: tenant.tenantId, at: at.toISOString(), reason: 'record version test' },
    staff.actor(),
    { source: kit.source },
  );
  await runToEnd(dry.runId);
  const real = await requestRun(
    { previewRunId: dry.runId, confirmSubdomain: tenant.subdomain, confirmAccessChanges: true },
    staff.actor(),
    { source: kit.source },
  );
  await runToEnd(real.runId);
  const applied = await appliedEntries(tenant.tenantId, real.runId);
  expect(applied).toHaveLength(1);
  return (applied[0] as { versions: Record<string, number> }).versions;
}

/** What a reader sees of a record: its version and its text. */
interface Seen {
  version: number;
  text: unknown;
}
const seenOf = (row: RecordRow | null): Seen => {
  if (row === null) throw new Error('the record is gone');
  return { version: row.version, text: row.values[TEXT] };
};

/** One tenant, its record and two people who write it, each with a record store of their own. */
interface Case {
  tenant: RestoreTestTenant;
  id: string;
  /** The record as `client` reads it now. */
  read(): Promise<Seen>;
  /** Somebody else reads the record and saves `text` at once. */
  change(text: string): Promise<Seen>;
  /** The client saves `text` (or another field) with a version it read earlier. */
  save(
    text: string,
    expectedVersion: number,
    field?: string,
  ): Promise<'accepted' | 'conflict' | 'gone'>;
  /** Somebody else deletes the record. */
  remove(): Promise<void>;
}

/** The version the entry of a swap names for the table the tenant's records live in. */
async function givenTo(c: Case, versions: Record<string, number>): Promise<number> {
  const layout = await getTenantDb(c.tenant.tenantId).read(async (tx) => tx.storage.records);
  return Number(versions[layout === 'split' ? 'records_v2' : 'records']);
}

async function caseOf(tenant: RestoreTestTenant): Promise<Case> {
  const storeOf = (): RecordStore =>
    createRecordStore({
      db: getTenantDb(tenant.tenantId),
      schema,
      policy: systemPolicy(),
      actor: { userId: tenant.ownerId, staffId: null, requestId: newId() },
    });
  const [client, other] = [storeOf(), storeOf()];
  const { id } = await other.create(type.id, { values: { [TEXT]: 'created' } });
  return {
    tenant,
    id,
    read: async () => seenOf(await client.get(type.id, id)),
    change: async (text) => {
      const { version } = seenOf(await other.get(type.id, id));
      return seenOf(
        await other.update(type.id, id, { expectedVersion: version, values: { [TEXT]: text } }),
      );
    },
    save: async (text, expectedVersion, field = TEXT) => {
      try {
        await client.update(type.id, id, { expectedVersion, values: { [field]: text } });
        return 'accepted';
      } catch (error) {
        if (error instanceof ConflictError) return 'conflict';
        if (error instanceof NotFoundError) return 'gone';
        throw error;
      }
    },
    remove: async () => {
      const { version } = seenOf(await other.get(type.id, id));
      await other.remove(type.id, id, { expectedVersion: version });
    },
  };
}

let a: Case;
let b: Case;
let u: Case;
let d: Case;
let l: Case;
let e: Case;
let f: Case;
let w: Case;
/** What each client read at version N+1, before any restore. */
const kept = new Map<Case, Seen>();

beforeAll(async () => {
  await kit.cleanUp();
  const [owner, ...tenants] = await Promise.all([
    restoreStaffOwner(),
    seedRestoreTenant('vl'),
    seedRestoreTenant('va'),
    seedRestoreTenant('vb'),
    seedRestoreTenant('vu'),
    seedRestoreTenant('vd'),
    seedRestoreTenant('ve'),
    seedRestoreTenant('vf'),
    seedRestoreTenant('vw'),
  ]);
  staff = owner;
  const now = Date.now();
  emptyPoint = new Date(now - 210_000);
  await kit.capture(new Date(now - 240_000));
  const [tl, ...others] = tenants;
  [a, b, u, d, e, f, w] = (await Promise.all(others.map(caseOf))) as [
    Case,
    Case,
    Case,
    Case,
    Case,
    Case,
    Case,
  ];
  const all = [a, b, u, d, e, f, w];
  point = new Date(now - 150_000);
  undoPoint = new Date(now - 90_000);

  // N = 2, the restore point.
  for (const c of all) expect(await c.change('at the point')).toMatchObject({ version: 2 });
  await kit.capture(new Date(now - 180_000));
  // L's record is made after the point.
  l = await caseOf(tl as RestoreTestTenant);
  expect(await l.change('made after the point')).toMatchObject({ version: 2 });
  // N+1, which the client reads and keeps, and N+2.
  for (const c of [...all, l]) {
    await c.change('changed once');
    kept.set(c, await c.read());
    expect(kept.get(c)).toEqual({ version: 3, text: 'changed once' });
    expect(await c.change('changed twice')).toEqual({ version: 4, text: 'changed twice' });
  }
  await kit.capture(new Date(now - 120_000));
  await d.remove();
}, HOOK_MS);

afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

describe('a save with a version read before a tenant restore', () => {
  it('control: without a restore it is refused and the newer content stands', async () => {
    const held = kept.get(b) as Seen;
    const theirs = await b.change('by somebody else');
    const save = await b.save('by the client', held.version);
    expect({ save, record: await b.read() }).toEqual({ save: 'conflict', record: theirs });
  });

  it(
    'after a restore it is refused and the content the client never saw stands',
    async () => {
      const held = kept.get(a) as Seen;
      await restoreTo(a.tenant, point);
      const restored = await a.read();
      expect(restored.text).toBe('at the point');
      const theirs = await a.change('by somebody else');
      const save = await a.save('by the client', held.version);
      const steps = `held ${JSON.stringify(held)}, restored ${JSON.stringify(restored)}, changed by somebody else ${JSON.stringify(theirs)}`;
      expect({ save, record: await a.read() }, steps).toEqual({ save: 'conflict', record: theirs });
    },
    RUN_CASE_MS,
  );

  it(
    'after the undo of a restore a version read between the two is refused too',
    async () => {
      await restoreTo(u.tenant, point);
      // Changed twice after the restore, as before it; the client reads the second change.
      await u.change('after the restore');
      await u.change('after the restore, again');
      const held = await u.read();
      await restoreTo(u.tenant, undoPoint);
      const undone = await u.read();
      expect(undone.text).toBe('changed twice');
      const save = await u.save('by the client', held.version);
      const steps = `held ${JSON.stringify(held)}, undone ${JSON.stringify(undone)}`;
      expect({ save, record: await u.read() }, steps).toEqual({ save: 'conflict', record: undone });
    },
    RUN_CASE_MS,
  );

  it(
    'a record deleted since the point comes back above every version it had',
    async () => {
      const held = kept.get(d) as Seen;
      const given = await givenTo(d, await restoreTo(d.tenant, point));
      const restored = await d.read();
      // Deleted at version 5: one above it, no range is burned.
      expect(restored).toEqual({ version: 6, text: 'at the point' });
      expect(given).toBe(6);
      const save = await d.save('by the client', held.version);
      expect({ save, record: await d.read() }).toEqual({ save: 'conflict', record: restored });
    },
    RUN_CASE_MS,
  );

  it(
    'a record made after the point is gone after the restore and comes back above its versions with the undo',
    async () => {
      const held = kept.get(l) as Seen;
      const given = await givenTo(l, await restoreTo(l.tenant, point));
      expect(given).toBe(5);
      expect(await l.save('by the client', held.version)).toBe('gone');
      await restoreTo(l.tenant, undoPoint);
      const undone = await l.read();
      expect(undone).toEqual({ version: 6, text: 'changed twice' });
      for (const version of [held.version, 4, given]) {
        expect([version, await l.save('by the client', version)]).toEqual([version, 'conflict']);
      }
      expect(await l.read()).toEqual(undone);
    },
    RUN_CASE_MS,
  );

  it(
    'a version given by an earlier restore does not come back when the table was empty in between',
    async () => {
      await restoreTo(e.tenant, point);
      const held = await e.change('after the first restore');
      expect(held.version).toBe(6);
      expect(await givenTo(e, await restoreTo(e.tenant, emptyPoint))).toBe(7);
      expect(await e.save('by the client', held.version)).toBe('gone');
      await restoreTo(e.tenant, point);
      const back = await e.read();
      expect(back).toEqual({ version: 8, text: 'at the point' });
      const save = await e.save('by the client', held.version);
      expect({ save, record: await e.read() }).toEqual({ save: 'conflict', record: back });
    },
    3 * RUN_CASE_MS,
  );

  it(
    'a stale save of another field is merged without a restore and refused after one',
    async () => {
      const held = kept.get(f) as Seen;
      expect(await f.save('one@client.test', held.version, EMAIL)).toBe('accepted');
      await restoreTo(f.tenant, point);
      const restored = await f.read();
      expect(await f.save('two@client.test', held.version, EMAIL)).toBe('conflict');
      expect(await f.read()).toEqual(restored);
    },
    RUN_CASE_MS,
  );

  it(
    'a write under way when the swap begins commits first and its version does not come back',
    async () => {
      const { tenantId, ownerId } = w.tenant;
      let release = () => {};
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      let ready = (_pid: number) => {};
      const pid = new Promise<number>((resolve) => {
        ready = resolve;
      });
      // Several versions at once, so an uncounted write is seen whatever the swap gives.
      const write = commitChange(getTenantDb(tenantId), {
        actor: { userId: ownerId, staffId: null, requestId: newId() },
        action: 'test.version',
        object: { kind: 'test', id: w.id },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          const table = tx.storage.records === 'split' ? 'records_v2' : 'records';
          const [row] = await tx.query<{ version: number }>(
            `update tenant.${table} set version = version + 5
              where tenant_id = $1::uuid and id = $2::uuid returning version`,
            [tenantId, w.id],
          );
          ready(await backendOf((text, params) => tx.query(text, params ?? [])));
          await released;
          return Number(row?.version);
        },
        audit: () => ({}),
        events: () => [{ topic: 'test.version', payload: {} }],
      });
      const restored = restoreTo(w.tenant, point);
      restored.catch(() => {});
      try {
        await Promise.race([waiterOf(tenantId, await pid), restored]);
      } finally {
        release();
      }
      expect(await write).toBe(9);
      await restored;
      expect(await w.read()).toEqual({ version: 10, text: 'at the point' });
      expect(await w.save('by the client', 9)).toBe('conflict');
    },
    RUN_CASE_MS,
  );
});
