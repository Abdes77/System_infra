// The attacks of T09FS09 that no case of the steps before covers (docs/design/part-09.md 2.43, 5):
// the connection changed at each moment of a firing (A5), payloads nobody of the product writes (A6),
// a due and a manual firing at once under a worker whose clock is behind (A7), the largest answer an
// import takes (A8), a tenant at its database cap (A9), what each new procedure asks of its caller
// (A11) and a firing that died (A12). The moments are reached by module mocks that only wait.
import { fairUseOf } from '@erp/config';
import { OUTBOX_SOURCE, TENANT_WORK_DEFAULT } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, setTenantWorkWaitMs } from '@erp/db/testing';
import { enqueueJob, jobByName } from '@erp/jobs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readConnection, updateConnection } from '../../src/connectors/index.ts';
import { IMPORT_SCHEDULES_FIRE_JOB } from '../../src/import-schedules/arm.ts';
import { listSchedules, resumeSchedule } from '../../src/import-schedules/store.ts';
import { IMPORT_SCHEDULES_ARM_JOB } from '../../src/jobs/import-schedules-arm.ts';
import { quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import { impl } from '../../src/procedures/base.ts';
import { HOST } from '../datasources/support.ts';
import { onRows } from '../datasources/workspace.ts';
import {
  at,
  F,
  type FireWorld,
  fireWorld,
  heldReply,
  replyOf,
  rowsOf,
  type Scheduled,
  THING,
  tag,
} from './fire-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** What a case does at a moment of the next firing, once. */
const moments = vi.hoisted(() => ({
  at: null as string | null,
  act: null as null | (() => Promise<void>),
  /** Done when the outside call ended with an exception, before the firing sees it. */
  threw: null as null | (() => Promise<void>),
  async reach(moment: string): Promise<void> {
    if (this.at !== moment) return;
    this.at = null;
    await this.act?.();
  },
}));
vi.mock('../../src/datasources/index.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/datasources/index.ts')>();
  const connectorRows: typeof real.connectorRows = async (...args) => {
    await moments.reach('after it was judged, before the call');
    const found = await real.connectorRows(...args).catch(async (error: unknown) => {
      await moments.threw?.();
      throw error;
    });
    await moments.reach('after the answer');
    return found;
  };
  return { ...real, connectorRows };
});
vi.mock('../../src/imports/start.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/imports/start.ts')>();
  const prepareImport: typeof real.prepareImport = async (...args) => {
    const prepared = await real.prepareImport(...args);
    await moments.reach('after the import was prepared');
    return prepared;
  };
  const writeImport: typeof real.writeImport = async (...args) => {
    await moments.reach('inside the commit');
    return real.writeImport(...args);
  };
  return { ...real, prepareImport, writeImport };
});

vi.setConfig({ testTimeout: 120_000 });

let x: FireWorld;
beforeAll(async () => {
  x = await fireWorld();
}, 180_000);
beforeEach(() => x.reset());
afterEach(() => {
  moments.at = null;
  moments.act = null;
  moments.threw = null;
  setTenantWorkWaitMs(null);
});
afterAll(() => x?.close(), 60_000);

const fresh = () => `a9-${tag()}`;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/** Another administrator gives the connection of a schedule a secret of theirs, and another address. */
async function redirect(s: Scheduled, path = 'theirs'): Promise<void> {
  const settings = { baseUrl: `https://${HOST}/${path}`, auth: 'bearer' };
  const row = await readConnection(x.w.ws.db, s.connectionId);
  if (!row) throw new Error('no connection');
  await updateConnection(
    x.w.ws.db,
    { userId: x.bert.userId, staffId: null, requestId: 'attacks-test' },
    {
      id: s.connectionId,
      expectedVersion: row.version,
      settings,
      secrets: { token: 'tok-theirs' },
    },
  );
}

describe('A5 the connection changed by another administrator', () => {
  for (const moment of [
    'after it was judged, before the call',
    'after the answer',
    'after the import was prepared',
  ]) {
    it(`A5 ${moment}: nothing is imported, paused`, async () => {
      const code = fresh();
      const s = await x.schedule(replyOf(rowsOf(code, 2)));
      moments.at = moment;
      // Changed before the call: the same address with another secret, so that it answers rows.
      moments.act = () => redirect(s, moment.endsWith('before the call') ? 'v1' : undefined);
      expect(await x.fire(s.id)).toBe('done');
      expect(moments.at, 'the moment came').toBeNull();
      expect(await x.row(s.id)).toMatchObject({
        status: 'paused',
        lastCode: 'connection_changed',
        nextAt: null,
        ownerUserId: x.anna.userId,
        lastImportId: null,
      });
      expect(await x.imports(s.id)).toEqual([]);
      await x.work();
      expect(await x.things(code)).toEqual([]);
    });
  }

  it('A5 changed before the call to an address that has no rows: its code, and the next firing pauses', async () => {
    const s = await x.schedule(replyOf(rowsOf(fresh(), 2)));
    moments.at = 'after it was judged, before the call';
    moments.act = () => redirect(s);
    await x.fire(s.id);
    expect(await x.row(s.id)).toMatchObject({ status: 'active', lastCode: 'upstream_status' });
    const { requests } = x.out;
    const before = requests.length;
    await x.fire(s.id);
    expect(await x.row(s.id)).toMatchObject({ status: 'paused', lastCode: 'connection_changed' });
    expect(requests.length).toBe(before);
    expect(await x.imports(s.id)).toEqual([]);
  });

  it('A5 inside the commit: the change waits, what was agreed is imported, the next firing pauses', async () => {
    const code = fresh();
    const s = await x.schedule(replyOf(rowsOf(code, 2)));
    let changed = false;
    let change: Promise<void> = Promise.resolve();
    moments.at = 'inside the commit';
    moments.act = async () => {
      change = redirect(s).then(() => {
        changed = true;
      });
      await sleep(300);
      expect(changed, 'the commit holds the connection').toBe(false);
    };
    expect(await x.fire(s.id)).toBe('done');
    await change;
    expect(await x.row(s.id)).toMatchObject({ status: 'active', lastCode: null });
    await x.work();
    expect(await x.things(code)).toHaveLength(2);
    // The first call after the change never happens.
    expect(await x.fire(s.id)).toBe('done');
    expect(await x.row(s.id)).toMatchObject({ status: 'paused', lastCode: 'connection_changed' });
    expect(s.requests()).toBe(1);
    expect(await x.imports(s.id)).toHaveLength(1);
  });

  it('A5 changed, and the schedule taken over by who changed it, while the call is under way: nothing of the old call', async () => {
    const code = fresh();
    const s = await x.schedule(replyOf(rowsOf(code, 2)));
    moments.at = 'after the answer';
    moments.act = async () => {
      await redirect(s);
      await resumeSchedule(await x.caller(x.bert), { id: s.id, expectedVersion: 1 });
    };
    expect(await x.fire(s.id)).toBe('done');
    const row = await x.row(s.id);
    expect(row).toMatchObject({ status: 'active', ownerUserId: x.bert.userId, lastFiredAt: null });
    expect(await x.pending(s.id)).toEqual([{ id: row.outboxId, at: row.nextAt?.toISOString() }]);
    expect(await x.imports(s.id)).toEqual([]);
  });
});

describe('A6 payloads', () => {
  it('A6 foreign, malformed and missing members do nothing and end done', async () => {
    const s = await x.schedule(replyOf(rowsOf(fresh(), 1)));
    const before = await x.row(s.id);
    const due = before.nextAt?.toISOString() as string;
    at(due);
    const payloads: Record<string, unknown>[] = [
      {},
      { scheduleId: s.id },
      { at: due },
      { scheduleId: s.id, at: null },
      { scheduleId: s.id, at: 'tomorrow', manual: true },
      { scheduleId: s.id, at: Date.parse(due) },
      { scheduleId: s.id, at: '+275760-09-13T00:00:00.001Z', manual: true },
      { scheduleId: s.id.toUpperCase(), at: due },
      { scheduleId: `${s.id} `, at: due },
      { scheduleId: [s.id], at: due, manual: true },
      { scheduleId: { id: s.id }, at: due },
      { scheduleId: `${s.id}' or 'a'='a`, at: due, manual: true },
      { scheduleId: newId(), at: due, manual: true },
      { scheduleId: s.connectionId, at: due },
      { scheduleId: x.tenantId, at: due, manual: true },
      // Not the boolean: a due firing, of a time the schedule does not wait for.
      { scheduleId: s.id, at: '2031-05-06T02:30:00.001Z', manual: 'true' },
      { scheduleId: s.id, at: '2031-05-06T02:29:59.999Z', manual: 1 },
    ];
    for (const payload of payloads) {
      const ref = await x.inWrite((tx) =>
        enqueueJob(tx, IMPORT_SCHEDULES_FIRE_JOB, payload as never),
      );
      expect(await x.run(ref), JSON.stringify(payload)).toBe('done');
    }
    expect(s.requests()).toBe(0);
    expect(await x.imports(s.id)).toEqual([]);
    expect(await x.row(s.id)).toEqual(before);
    expect(await x.audits(s.id, 'import_schedule.fire')).toEqual([]);
    // Control: the same time as the product writes it.
    expect(await x.run(before.outboxId as string)).toBe('done');
    expect(await x.imports(s.id)).toHaveLength(1);
  });
});

describe('A7 the clocks', () => {
  it('A7 a due and a manual firing at once, the clock behind the due time: one import, armed once for later', async () => {
    const code = fresh();
    const held = heldReply(() => replyOf(rowsOf(code, 3)));
    const s = await x.schedule(held.handler);
    const { outboxId } = await x.row(s.id);
    // Two seconds before the time the queue thinks has come.
    at('2031-05-06T02:29:58.000Z');
    const runs = [x.run(outboxId as string), x.run(await x.queueManual(s.id))];
    await held.arrived(2);
    held.open();
    expect(await Promise.all(runs)).toEqual(['done', 'done']);
    expect(await x.imports(s.id)).toHaveLength(1);
    const row = await x.row(s.id);
    expect(row.nextAt?.toISOString()).toBe('2031-05-07T02:30:00.000Z');
    expect(await x.pending(s.id)).toEqual([{ id: row.outboxId, at: row.nextAt?.toISOString() }]);
    await x.work();
    expect(await x.things(code)).toHaveLength(3);
  });
});

describe('A8 the largest answer', () => {
  it('A8 5,000 rows of 100 columns, matched and counted against a quota: within the deadline, in little memory', async () => {
    const TYPE = newId();
    const ids = Array.from({ length: 100 }, () => newId());
    const role = newId();
    const yes = { allow: true };
    const op = (id: string, kind: string, key: string, body: unknown) => ({
      op: 'add',
      object: { id, kind, key, body },
    });
    await x.w.publish([
      op(TYPE, 'record_type', 'x_wide', {
        name: { en: 'Wide' },
        pluralName: { en: 'Wide' },
        storage: 'json',
        labelFieldId: ids[0],
      }),
      ...ids.map((id, i) =>
        op(id, 'field', `x_f${i}`, {
          typeId: TYPE,
          name: { en: `F${i}` },
          order: i + 1,
          type: 'text',
          ...(i === 0 ? { indexed: true } : {}),
        }),
      ),
      op(role, 'role', 'x_wide_role', {
        name: { en: 'Wide' },
        grants: { 'config.edit.workflows': true },
        rules: { [TYPE]: { read: yes, create: yes, update: yes } },
      }),
    ] as never);
    await x.hold(x.anna, role);
    // CSV has the most cells for its bytes: close to the 5 MB an answer may have.
    const header = ids.map((_, i) => `c${i}`).join(',');
    const lines = Array.from({ length: 5_000 }, (_, r) =>
      ids.map((_, c) => `${r}-${c}-${(r * c) % 97}`.padEnd(8, 'x').slice(0, 9)).join(','),
    );
    const body = [header, ...lines].join('\n');
    expect(body.length).toBeGreaterThan(4_900_000);
    expect(body.length).toBeLessThan(5_242_880);
    const s = await x.schedule(
      { status: 200, headers: { 'content-type': 'text/csv' }, body },
      {
        typeId: TYPE,
        rows: { format: 'csv' },
        mapping: ids.map((fieldId, i) => ({ from: `c${i}`, fieldId })),
        matchFieldId: ids[0] as string,
      },
    );
    // A quota that counts: every distinct value is looked up.
    await x.setLimits({ 'records.count': 1_000_000, 'limits.enforce': 1 });
    const wasUsage = setQuotaUsage(quotaUsageCache({ read: async () => [] }));
    const base = process.memoryUsage().rss;
    let peak = base;
    const watch = setInterval(() => {
      peak = Math.max(peak, process.memoryUsage().rss);
    }, 20);
    const started = Date.now();
    try {
      expect(await x.fire(s.id)).toBe('done');
    } finally {
      clearInterval(watch);
      setQuotaUsage(wasUsage);
    }
    const ms = Date.now() - started;
    const mb = Math.round((peak - base) / 1_048_576);
    console.log(`A8: 5000 rows of 100 columns fired in ${ms} ms, ${mb} MB above the start`);
    expect(await x.row(s.id)).toMatchObject({ lastCode: null, status: 'active' });
    expect(await x.imports(s.id)).toMatchObject([{ status: 'queued', chunks: 10 }]);
    expect(ms).toBeLessThan(15_000);
    expect(mb).toBeLessThan(1_024);
    // The rows themselves are T06C's to write (test/limits/import-job.slow.test.ts).
    await onRows(
      x.tenantId,
      `update tenant.imports set status = 'cancelled', finished_at = now()
        where tenant_id = $1::uuid and schedule_id = $2::uuid`,
      [s.id],
    );
  });
});

describe('A9 the tenant at its database cap', () => {
  /** A transaction of the tenant that holds its only place until `release`. */
  async function holdPlace(): Promise<{ release: () => Promise<void> }> {
    let open: () => void = () => {};
    const until = new Promise<void>((resolve) => {
      open = resolve;
    });
    let begun: () => void = () => {};
    const running = new Promise<void>((resolve) => {
      begun = resolve;
    });
    const done = x.w.ws.db.read(async () => {
      begun();
      await until;
    });
    await running;
    return {
      release: async () => {
        open();
        await done;
      },
    };
  }

  it('A9 before, during and after the call, on the last attempt too: run again, no attempt used, one import', async () => {
    const code = fresh();
    let duringCall: (() => Promise<void>) | null = null;
    const s = await x.schedule(async () => {
      await duringCall?.();
      return replyOf(rowsOf(code, 2));
    });
    const { outboxId, nextAt } = await x.row(s.id);
    const ref = outboxId as string;
    at(nextAt?.toISOString() as string);
    await x.setLimits({ 'db.concurrent': 1, 'limits.enforce': 1 });
    setTenantWorkWaitMs(100);
    try {
      const before = await holdPlace();
      expect(await x.run(ref), 'busy before the call').toBe('again');
      expect(await x.run(ref, { last: true }), 'on the last attempt').toBe('again');
      await before.release();
      expect(s.requests()).toBe(0);

      let during: Awaited<ReturnType<typeof holdPlace>> | null = null;
      duringCall = async () => {
        duringCall = null;
        during = await holdPlace();
      };
      expect(await x.run(ref, { last: true }), 'busy once the answer is there').toBe('again');
      await (during as unknown as { release: () => Promise<void> }).release();

      let late: Awaited<ReturnType<typeof holdPlace>> | null = null;
      moments.at = 'after the import was prepared';
      moments.act = async () => {
        late = await holdPlace();
      };
      expect(await x.run(ref, { last: true }), 'busy at the commit').toBe('again');
      await (late as unknown as { release: () => Promise<void> }).release();
      expect(await x.imports(s.id)).toEqual([]);
      expect(await x.audits(s.id, 'import_schedule.fire')).toEqual([]);
    } finally {
      setTenantWorkWaitMs(null);
      await x.setLimits({});
    }
    expect(x.failures).toEqual([]);
    const [event] = await onRows(
      x.tenantId,
      `select o.attempts, o.processed_at from ${OUTBOX_SOURCE} o
        where o.tenant_id = $1::uuid and o.id = $2::uuid`,
      [ref],
    );
    expect(event).toEqual({ attempts: 0, processed_at: null });
    // A place is free again.
    expect(await x.run(ref)).toBe('done');
    expect(await x.run(ref), 'the copies the queue still holds').toBe('skipped');
    expect(await x.imports(s.id)).toHaveLength(1);
    expect(await x.audits(s.id, 'import_schedule.fire')).toHaveLength(1);
    await x.work();
    expect(await x.things(code)).toHaveLength(2);
    expect(TENANT_WORK_DEFAULT).toBeGreaterThan(1);
  });

  it('A9 busy on the last attempt and free again at the commit: run again, not written off as failed', async () => {
    const code = fresh();
    const s = await x.schedule(replyOf(rowsOf(code, 2)));
    const { outboxId, nextAt } = await x.row(s.id);
    at(nextAt?.toISOString() as string);
    await x.setLimits({ 'db.concurrent': 1, 'limits.enforce': 1 });
    setTenantWorkWaitMs(100);
    let place: Awaited<ReturnType<typeof holdPlace>> | null = null;
    moments.at = 'after it was judged, before the call';
    moments.act = async () => {
      place = await holdPlace();
    };
    // The commit of the firing would find the place free: only the error itself keeps it from one.
    let threw = 0;
    moments.threw = async () => {
      threw += 1;
      await place?.release();
      place = null;
    };
    try {
      expect(await x.run(outboxId as string, { last: true })).toBe('again');
    } finally {
      await (place as Awaited<ReturnType<typeof holdPlace>> | null)?.release();
      setTenantWorkWaitMs(null);
      await x.setLimits({});
    }
    expect(threw, 'the judging was busy').toBe(1);
    expect(await x.row(s.id)).toMatchObject({
      outboxId,
      nextAt,
      lastCode: null,
      lastFiredAt: null,
    });
    expect(await x.audits(s.id, 'import_schedule.fire')).toEqual([]);
    expect(x.failures).toEqual([]);
    expect(await x.run(outboxId as string)).toBe('done');
    await x.work();
    expect(await x.things(code)).toHaveLength(2);
  });
});

describe('A11 what each procedure and job asks', () => {
  const metaOf = (procedure: unknown) =>
    (procedure as { '~orpc': { meta: Record<string, unknown> } })['~orpc'].meta;

  it('A11 every procedure of the track has its feature, grant, effect and quota', () => {
    const rows = { feature: 'datasources.core', effect: 'read', quota: 'datasources.calls_month' };
    expect(Object.keys(impl.dataSources)).toEqual(expect.arrayContaining(['rows']));
    expect(metaOf(impl.dataSources.rows)).toMatchObject({ scope: 'tenant', ...rows });
    expect(metaOf(impl.dataSources.rows).grant).toBeUndefined();
    const manage = {
      scope: 'tenant',
      feature: 'imports.scheduled',
      grant: 'config.edit.workflows',
    };
    for (const [verb, effect] of Object.entries({
      list: 'read',
      create: 'change',
      update: 'change',
      pause: 'change',
      resume: 'change',
      remove: 'change',
      runNow: 'change',
      preview: 'change',
    } as const)) {
      const meta = metaOf(impl.importSchedules[verb as 'list']);
      expect(meta, verb).toMatchObject({ ...manage, effect });
      expect(meta.quota, verb).toBe(verb === 'preview' ? 'datasources.calls_month' : undefined);
    }
    for (const job of [IMPORT_SCHEDULES_FIRE_JOB, IMPORT_SCHEDULES_ARM_JOB]) {
      expect(jobByName(job)).toMatchObject({ queue: 'bulk', feature: 'core' });
    }
  });

  it('A11 the limits of the track: their defaults, and what an override makes of them', () => {
    expect(fairUseOf({})).toMatchObject({ importSchedules: 10, importRows: 5_000 });
    expect(fairUseOf({ 'imports.schedules': 3 }).importSchedules).toBe(3);
    expect(fairUseOf({ 'import.rows': 7 }).importRows).toBe(7);
  });
});

describe('A12 a firing that died', () => {
  it('A12 shows in the list: its time is past, and once it is armed again its code is failed', async () => {
    const held = heldReply(() => replyOf(rowsOf(fresh(), 1)));
    const s = await x.schedule(held.handler);
    expect(await x.fire(s.id, { last: true, timeLimitMs: 400 })).toBe('failed');
    held.open();
    const item = async () => (await listSchedules(x.w.ws.db)).find((i) => i.id === s.id);
    const due = '2031-05-06T02:30:00.000Z';
    expect(await item()).toMatchObject({ status: 'active', nextAt: due, runs: [] });
    at('2031-05-06T09:00:00.000Z');
    await x.inWrite((tx) => enqueueJob(tx, IMPORT_SCHEDULES_ARM_JOB, {}));
    expect(await x.work(IMPORT_SCHEDULES_ARM_JOB)).toEqual(['done']);
    expect(await item()).toMatchObject({
      status: 'active',
      lastCode: 'failed',
      nextAt: '2031-05-07T02:30:00.000Z',
    });
  });

  it('A12 an unchanged second run is done with nothing written', async () => {
    const code = fresh();
    const s = await x.schedule(replyOf(rowsOf(code, 3)), { matchFieldId: F.code });
    await x.fire(s.id);
    await x.work();
    const print = () =>
      onRows(
        x.tenantId,
        `select v::text as t from tenant.record_versions v where v.tenant_id = $1::uuid
            and v.type_id = $2::uuid order by 1`,
        [THING],
      );
    const [things, versions] = [await x.things(code), await print()];
    expect(things).toHaveLength(3);
    await x.fire(s.id);
    await x.work();
    expect(await x.imports(s.id)).toMatchObject([
      { status: 'done', created: 3, updated: 0 },
      { status: 'done', created: 0, updated: 0, failed: 0 },
    ]);
    expect(await x.things(code)).toEqual(things);
    expect(await print()).toEqual(versions);
  });
});
