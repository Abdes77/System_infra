// A tenant that lost the feature while a winner is in use and watched (TAB3S08b): closing takes the
// winner back first and ends the test in the same change. Closed twice, killed after each write, with
// something else in use by then, and by a process that does not know the kind.
import { getTenantDb, type TestTenant, withTickReach } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, tenantDatabases, withConn } from '@erp/db/testing';
import { settleReports } from '@erp/jobs';
import { resetReportThrottle } from '@erp/jobs/testing';
import { tenantArmFor, tenantArmsFor } from '@erp/server/experiments';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { removeTestKindForTests } from '../../../server/src/experiments/kinds.ts';
import { dbFaults } from '../../../server/test/experiments/faulty-db.ts';
import {
  daysAgo,
  deleteIndexRows,
  endedAt,
  indexOf,
  plantIndexRow,
  plantTest,
  plantUnits,
  unitCounts,
  writtenFor,
} from '../../../server/test/experiments/planted-tests.ts';
import { forgetPricedKinds } from '../../../server/test/experiments/priced-kinds.ts';
import {
  type Case,
  DIED,
  forgetFns,
  forgetStands,
  killed,
  registerFns,
  running,
  STAFF,
  stand,
  watched,
} from '../../../server/test/experiments/tenant-things.ts';
import { closeTenantTests, closingStep } from '../../src/experiments/close.ts';
import { upkeepStep } from '../../src/experiments/steps/upkeep.ts';
import type { PlatformTickStep } from '../../src/experiments/tick.ts';

vi.mock('@erp/db', async (importOriginal) => {
  const { faultyDb } = await import('../../../server/test/experiments/faulty-db.ts');
  return faultyDb(await importOriginal<typeof import('@erp/db')>());
});

// A case reads all that is written for its tenant after each kill, beside the other files.
vi.setConfig({ testTimeout: 60_000 });

const prefix = `tab3s08b_${newId().replaceAll('-', '').slice(-10)}`;
const MINUTE = 60_000;
const tenants: TestTenant[] = [];
/** The bodies of the reports that were sent. */
const reports: string[] = [];
/** A tenant without the feature; its tests are in the furthest database of the run. */
let t: TestTenant;
beforeEach(async () => {
  t = await createTestTenant({ database: tenantDatabases().at(-1)?.id });
  tenants.push(t);
  reports.length = 0;
  resetReportThrottle();
  vi.stubEnv('SENTRY_DSN', 'https://key@sentry.invalid/1');
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    reports.push(init.body);
    return new Response();
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  Object.assign(dbFaults, { change: null, indexPut: null });
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await forgetStands();
  await forgetPricedKinds();
  const ids = tenants.map(({ tenantId }) => tenantId);
  await deleteIndexRows(ids);
  for (const id of ids) await purgeTenant(id);
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.job_cursors where name like $1', [`${prefix}%`]),
  );
});

/** As the fleet's tick does it: by the reach of the database. */
const close = () => withTickReach(() => closeTenantTests(t.tenantId, new Date()));
const runStep = (step: PlatformTickStep, now = new Date()) =>
  withTickReach(() =>
    step.run({ now, left: () => MINUTE, cursorPrefix: prefix, tenantIds: [t.tenantId] }),
  );
const CLOSED = { state: 'ended', outcome: 'stopped', outcomeCode: 'feature_off' };
const all = async (one: Case) => ({ ...(await writtenFor(t)), inUse: await one.inUse() });
/** What the guard gives for an act while the tenant is without the feature. */
const given = async ({ kind: { key: kind }, subject }: Case) => {
  const { tenantId } = t;
  const ask = { tenantId, kind, subject, unit: `visitor:${newId()}`, act: 'use' };
  const { version, counts } = await tenantArmFor(getTenantDb(tenantId, 'admin'), ask);
  return { version, counts };
};

describe('a tenant that lost the feature', () => {
  it('in `running`, `waits` and `watching`: all end, and only the winner in use is taken back', async () => {
    const kind = await stand(t);
    const runs = await running(t, kind);
    const waits = await running(t, kind, { state: 'waits', winner: 'b' });
    const watches = await watched(t, kind);
    const before = await writtenFor(t);
    expect(await close()).toEqual({ closed: 3 });
    for (const one of [runs, waits, watches]) {
      expect(await one.row()).toMatchObject(CLOSED);
      expect(await one.inUse()).toBe('old');
      expect((await indexOf(t.tenantId))[one.id]).toMatchObject({ state: 'ended' });
    }
    expect(kind.calls.map(({ what, subject }) => [what, subject])).toEqual([
      ['apply', watches.subject],
      ['undo', watches.subject],
    ]);
    expect(await watches.record()).toMatchObject({
      ...{ undone_by: 'watch', undone_staff_id: null, undo_code: 'feature_off' },
    });
    const { events, audits, outbox } = await writtenFor(t);
    const stops = events.filter(({ event }) => event === 'stopped');
    expect(stops.map(({ origin }) => origin)).toEqual(['watch', 'watch', 'watch']);
    expect(audits).toHaveLength(before.audits.length + 3);
    expect(outbox).toHaveLength(before.outbox.length + 3);

    // Twice: nothing is left to do.
    const after = await all(watches);
    expect(await close()).toEqual({ closed: 0 });
    expect(await all(watches)).toEqual(after);
    expect(reports).toEqual([]);
  });

  it('by two closings at once: the winner is taken back once', async () => {
    const one = await watched(t, await stand(t));
    const both = await Promise.all([close(), close()]);
    expect(both.reduce((sum, { closed }) => sum + closed, 0)).toBe(1);
    expect(one.kind.calls.map(({ what }) => what)).toEqual(['apply', 'undo']);
    expect(await one.row()).toMatchObject(CLOSED);
  });

  it('while a return is wanted, and moved by somebody in between: it ends all the same', async () => {
    const one = await watched(t, await stand(t), STAFF);
    await withConn('migrator', t.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      await c.query(
        `update tenant.experiments set return_wanted = 'price_floor', rev = rev + 1
          where tenant_id = $1::uuid and id = $2::uuid`,
        [t.tenantId, one.id],
      );
      await c.query('commit');
    });
    expect(await close()).toEqual({ closed: 1 });
    expect(await one.row()).toMatchObject(CLOSED);
    expect(await one.inUse()).toBe('old');
  });

  it('killed after each write: nothing of it is there, and the next pass goes on', async () => {
    const one = await watched(t, await stand(t));
    const before = await all(one);
    // Of the kind, of the record, of the test and its event; then the audit row.
    for (const at of [1, 2, 3, 4, 'audit'] as const) {
      expect(String(await killed(at, close))).toContain(`${DIED} ${at}`);
      expect(await all(one), `after write ${at}`).toEqual(before);
    }
    // Killed after its commit: the platform did not hear of it.
    dbFaults.indexPut = () => Promise.reject(new Error('the process is dead'));
    await expect(close()).rejects.toThrow('the process is dead');
    dbFaults.indexPut = null;
    expect(await one.row()).toMatchObject(CLOSED);
    expect((await indexOf(t.tenantId))[one.id]).toMatchObject({ state: 'watching' });
    expect(await close()).toEqual({ closed: 0 });
    expect((await indexOf(t.tenantId))[one.id]).toMatchObject({ state: 'ended' });
    expect(await one.inUse()).toBe('old');
  });

  it('after staff changed the thing: that stays, and staff are told that the undo was refused', async () => {
    const kind = await stand(t);
    const itself = await stand(t, { watchedBy: 'kind' });
    for (const [of, watchedBy] of [
      [kind, 'engine'],
      // Closing is not the kind, so a blocked undo is not hidden from staff here either.
      [itself, 'kind'],
    ] as const) {
      const one = await watched(t, of, STAFF, { watchedBy });
      await one.put('other');
      expect(await close()).toEqual({ closed: 1 });
      expect(await one.row()).toMatchObject({
        ...{ state: 'ended', outcome: 'stopped', outcomeCode: 'undo_blocked' },
      });
      expect(await one.inUse()).toBe('other');
      expect(await one.record()).toMatchObject({
        ...{ undone_at: null, undo_code: 'changed_since', undo_refused_at: expect.any(Date) },
      });
    }
  });
});

describe('a kind that this process does not know', () => {
  it('keeps its test open and reported, the others end, and the next pass tries again', async () => {
    const kind = await stand(t);
    const lost = await watched(t, kind);
    const beside = await watched(t, await stand(t));
    const runs = await running(t, kind);
    const before = await lost.record();
    forgetFns(kind);
    const now = new Date();
    expect(await runStep(closingStep, now)).toEqual({ units: 2 });
    expect(await lost.row()).toMatchObject({ state: 'watching', winner: 'b', outcome: null });
    expect([await lost.inUse(), await lost.record()]).toEqual(['new', before]);
    for (const one of [beside, runs]) expect(await one.row()).toMatchObject(CLOSED);
    await settleReports();
    expect(reports).toHaveLength(1);
    expect(reports[0]).toContain(
      `closing failed for the test ${lost.id} of the tenant ${t.tenantId} (no_apply)`,
    );
    expect(reports[0]).not.toContain(lost.subject);
    // Until then a page gives `a` alone, and an act the version in use; nobody is counted (TAB3S06b).
    const page = await tenantArmsFor(getTenantDb(t.tenantId, 'admin'), {
      ...{ tenantId: t.tenantId, kind: kind.key, subject: lost.subject },
    });
    expect(page.allowed.map(({ version }) => version)).toEqual(['a']);
    expect(await given(lost)).toEqual({ version: 'b', counts: null });
    expect((await indexOf(t.tenantId))[lost.id]).toMatchObject({ state: 'watching' });

    registerFns(kind);
    const next = new Date(now.getTime() + 5 * MINUTE);
    expect(await runStep(closingStep, next)).toEqual({ units: 1 });
    expect(await lost.row()).toMatchObject(CLOSED);
    expect(await lost.inUse()).toBe('old');
  });

  it('and whose definition is missing too is not ended with its winner in use', async () => {
    const one = await watched(t, await stand(t));
    forgetFns(one.kind);
    removeTestKindForTests(one.kind.key);
    expect(await close()).toEqual({ closed: 0 });
    expect(await one.row()).toMatchObject({ state: 'watching' });
    expect(await given(one)).toEqual({ version: 'none', counts: null });
  });
});

describe('a test that fails', () => {
  it('leaves the others to be ended, and its error is thrown at the end', async () => {
    const kind = await stand(t);
    const one = await watched(t, kind);
    const beside = await watched(t, await stand(t));
    kind.over.undo = () => Promise.reject(new Error('the shop is closed'));
    await expect(close()).rejects.toThrow('the shop is closed');
    expect(await one.row()).toMatchObject({ state: 'watching' });
    expect(await beside.row()).toMatchObject(CLOSED);
    kind.over = {};
    expect(await close()).toEqual({ closed: 1 });
    expect(await one.inUse()).toBe('old');
  });
});

describe('the daily pass', () => {
  it('takes a winner back too, and a kind it does not know does not keep it from the old units', async () => {
    const kind = await stand(t);
    const [one, lost] = [await watched(t, kind), await watched(t, await stand(t))];
    // The index says that they ended, so `closing` does not come here.
    await plantIndexRow(t.tenantId, one.id, 'ended', 9);
    await plantIndexRow(t.tenantId, lost.id, 'ended', 9);
    const old = await plantTest(t, endedAt(daysAgo(40)));
    await plantUnits(t, old, 4);
    forgetFns(lost.kind);
    const now = new Date();
    expect(await runStep(closingStep, now)).toEqual({ units: 0 });
    expect(await runStep(upkeepStep, now)).toEqual({ units: 5 });
    expect(await one.row()).toMatchObject(CLOSED);
    expect(await one.inUse()).toBe('old');
    expect(await lost.row()).toMatchObject({ state: 'watching' });
    expect(await unitCounts(t)).toEqual({});
  });
});
