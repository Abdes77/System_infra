// Firings of scheduled imports (T09FS08, docs/design/part-09.md 2.43, 4.6): what starts an import and
// what does not, what each ending leaves in the schedule, and that a schedule never stops in silence.
import { AUDIT_LOG_SOURCE, commitChange, failEvent, OUTBOX_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { cancelJob, enqueueJob, jobByName, registeredSchedules, subscribersOf } from '@erp/jobs';
import { resetReportThrottle } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  readConnection,
  removeConnection,
  type UpdateConnectionInput,
  updateConnection,
} from '../../src/connectors/index.ts';
import { IMPORT_SCHEDULES_FIRE_JOB } from '../../src/import-schedules/arm.ts';
import {
  pauseSchedule,
  removeSchedule,
  resumeSchedule,
  runScheduleNow,
  updateSchedule,
} from '../../src/import-schedules/store.ts';
import { IMPORT_SCHEDULES_ARM_JOB } from '../../src/jobs/import-schedules-arm.ts';
import { RECORDS_IMPORT_JOB } from '../../src/jobs/records-import.ts';
import { quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import { liveRecordsOf } from '../../src/limits/record-count.ts';
import { HOST } from '../datasources/support.ts';
import { onRows } from '../datasources/workspace.ts';
import { overrideFeatures } from '../permissions/support.ts';
import type { Member } from '../procedures/support.ts';
import {
  actor,
  at,
  F,
  FEATURES,
  type FireWorld,
  fireWorld,
  heldReply,
  type OutsideRow,
  replyOf,
  rowsOf,
  type Scheduled,
  T0,
  THING,
  tag,
} from './fire-support.ts';

vi.setConfig({ testTimeout: 60_000 });

let x: FireWorld;
beforeAll(async () => {
  x = await fireWorld();
}, 180_000);
beforeEach(() => x.reset());
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
afterAll(() => x?.close(), 60_000);

/** The time the schedule waits for, with its one queued job for that time. */
async function expectArmed(id: string): Promise<string> {
  const row = await x.row(id);
  const nextAt = row.nextAt?.toISOString() as string;
  expect(row.status).toBe('active');
  expect(await x.pending(id)).toEqual([{ id: row.outboxId, at: nextAt }]);
  return nextAt;
}

/** A firing that started nothing: the code, no import, and the next firing armed. */
async function expectCode(id: string, code: string, imports = 0): Promise<void> {
  expect((await x.row(id)).lastCode).toBe(code);
  expect(await x.imports(id)).toHaveLength(imports);
  await expectArmed(id);
}

async function expectPaused(id: string, code: string | null): Promise<void> {
  const { status, lastCode, nextAt, outboxId } = await x.row(id);
  expect({ status, lastCode, nextAt, outboxId }).toEqual({
    status: 'paused',
    lastCode: code,
    nextAt: null,
    outboxId: null,
  });
}

const fresh = () => `f8-${tag()}`;
const small = (): Promise<Scheduled> => x.schedule(replyOf(rowsOf(fresh(), 2)));
const billing = (days: number | null) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
       values ($1::uuid, now() - make_interval(days => $2::int), now())
       on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
      [x.tenantId, days],
    ),
  );

describe('a firing', () => {
  it('F8-01 a due firing makes one import, writes the records and arms the next one', async () => {
    const code = fresh();
    const s = await x.schedule(replyOf(rowsOf(code, 3)));
    expect(await expectArmed(s.id)).toBe('2031-05-06T02:30:00.000Z');
    expect(await x.fire(s.id)).toBe('done');
    expect(await expectArmed(s.id)).toBe('2031-05-07T02:30:00.000Z');

    const [queued, ...others] = await x.imports(s.id);
    expect(others).toEqual([]);
    expect(queued).toMatchObject({ status: 'queued', created_by: x.anna.userId });
    const row = await x.row(s.id);
    expect(row).toMatchObject({ lastCode: null, lastImportId: queued?.id, version: 1 });
    expect(row.lastFiredAt?.toISOString()).toBe('2031-05-06T02:30:00.000Z');

    expect(await x.work(RECORDS_IMPORT_JOB)).toEqual(['done']);
    expect(await x.imports(s.id)).toMatchObject([{ status: 'done', created: 3, chunks: 0 }]);
    expect((await x.things(code)).map((t) => t.data[F.code])).toEqual(
      rowsOf(code, 3).map((r) => r.code),
    );
    expect(s.requests()).toBe(1);
  });

  it('F8-01 the audit row and the event hold ids, the outcome and the count, and no cell', async () => {
    const word = `planted-${tag()}`;
    const s = await x.schedule(replyOf(rowsOf(word, 2, `${word}-note`)));
    await x.fire(s.id);
    const [started] = await x.imports(s.id);
    const audits = await x.audits(s.id, 'import_schedule.fire');
    expect(audits).toEqual([
      {
        by: null,
        detail: {
          scheduleId: s.id,
          typeId: THING,
          at: '2031-05-06T02:30:00.000Z',
          ownerUserId: x.anna.userId,
          connectionId: s.connectionId,
          importId: started?.id,
          code: null,
          rows: 2,
          status: 'active',
          manual: false,
        },
      },
    ]);
    const events = await onRows(
      x.tenantId,
      `select o.payload from ${OUTBOX_SOURCE} o
        where o.tenant_id = $1::uuid and o.topic = 'import_schedule.fire'
          and o.payload->>'scheduleId' = $2`,
      [s.id],
    );
    expect(events.map((e) => e.payload)).toEqual(audits.map((a) => a.detail));
    // A cell nowhere in the audit log or the events of the tenant, whatever wrote them (no record is
    // written yet); the host, which a change of its connection may name, in none of this schedule's.
    for (const [source, needle, beside] of [
      [AUDIT_LOG_SOURCE, word, ''],
      [OUTBOX_SOURCE, word, ''],
      [AUDIT_LOG_SOURCE, HOST, s.id],
      [OUTBOX_SOURCE, HOST, s.id],
    ] as const) {
      const found = await onRows(
        x.tenantId,
        `select 1 from ${source} s
          where s.tenant_id = $1::uuid and s::text like '%' || $2 || '%' and s::text like '%' || $3 || '%'`,
        [needle, beside],
      );
      expect(found, needle).toEqual([]);
    }
  });

  it('F8-01 a cell with a NUL character costs at most its own row', async () => {
    const code = fresh();
    const items: OutsideRow[] = [
      { code: `${code}-0`, note: 'plain' },
      { code: `${code}-1`, note: 'with\u0000nul' },
      { code: `${code}-2`, note: { deep: 'with\u0000nul' } },
    ];
    const s = await x.schedule(replyOf(items));
    expect(await x.fire(s.id)).toBe('done');
    await x.work();
    expect(await x.imports(s.id)).toMatchObject([{ status: 'done', created: 3, failed: 0 }]);
    expect((await x.things(code)).map((t) => t.data[F.note]).slice(0, 2)).toEqual([
      'plain',
      'withnul',
    ]);
  });

  it('F8-02 a stale time, a paused, an updated and a removed schedule: nothing and no request', async () => {
    const queue = (id: string, atTime: string) =>
      x.inWrite((tx) => enqueue(tx, id, atTime)).then((ref) => x.run(ref));
    const stale = await small();
    const armed = await expectArmed(stale.id);
    const before = await x.row(stale.id);
    expect(await queue(stale.id, '2031-05-05T02:30:00.000Z')).toBe('done');
    expect(await x.row(stale.id)).toEqual(before);

    const caller = await x.caller(x.anna);
    const paused = await small();
    await pauseSchedule(caller, paused.id);
    const removed = await small();
    await removeSchedule(caller, removed.id);
    const updated = await small();
    const { id: _id, version: _version, ...d } = await x.row(updated.id);
    await updateSchedule(caller, {
      name: d.name,
      connectionId: d.connectionId,
      operation: d.operation,
      input: d.input,
      rows: d.rows,
      mapping: d.mapping,
      typeId: d.typeId,
      schedule: { ...d.schedule, hour: 4 },
      id: updated.id,
      expectedVersion: 1,
    });
    // Each with a job for the time it was armed for before.
    for (const s of [paused, removed, updated]) expect(await queue(s.id, armed)).toBe('done');
    await expect(x.row(removed.id)).rejects.toThrow('no such schedule');
    expect(await x.row(paused.id)).toMatchObject({ status: 'paused', version: 2, lastCode: null });
    expect(await x.row(updated.id)).toMatchObject({ version: 2, lastFiredAt: null });
    // A manual firing of a schedule paused meanwhile.
    await x.queueManual(paused.id);
    expect(await x.work()).toEqual(['done']);
    for (const s of [stale, paused, removed, updated]) {
      expect(s.requests()).toBe(0);
      expect(await x.imports(s.id)).toEqual([]);
      expect(await x.audits(s.id, 'import_schedule.fire')).toEqual([]);
    }
  });

  for (const verb of ['pause', 'update', 'remove'] as const) {
    it(`F8-02 ${verb} while the call is under way: nothing at all is written`, async () => {
      const held = heldReply(() => replyOf(rowsOf(fresh(), 2)));
      const s = await x.schedule(held.handler);
      const { outboxId, nextAt } = await x.row(s.id);
      at(nextAt?.toISOString() as string);
      const running = x.run(outboxId as string);
      await held.arrived(1);
      const caller = await x.caller(x.anna);
      if (verb === 'pause') await pauseSchedule(caller, s.id);
      // The same definition: only the version tells.
      if (verb === 'update') await resumeSchedule(caller, { id: s.id, expectedVersion: 1 });
      if (verb === 'remove') await removeSchedule(caller, s.id);
      held.open();
      expect(await running).toBe('done');
      expect(await x.imports(s.id)).toEqual([]);
      expect(await x.audits(s.id, 'import_schedule.fire')).toEqual([]);
      if (verb === 'update') await expectArmed(s.id);
      else expect(await x.pending(s.id)).toEqual([]);
    });
  }

  it('F8-02 a manual firing outside while somebody else takes the schedule over: nothing is written', async () => {
    const held = heldReply(() => replyOf(rowsOf(fresh(), 2)));
    const s = await x.schedule(held.handler);
    const running = x.run(await x.queueManual(s.id));
    await held.arrived(1);
    await resumeSchedule(await x.caller(x.bert), { id: s.id, expectedVersion: 1 });
    held.open();
    expect(await running).toBe('done');
    // Judged with the rights of the owner before, so nothing of it is written for the new one.
    expect(await x.row(s.id)).toMatchObject({ ownerUserId: x.bert.userId, lastFiredAt: null });
    expect(await x.imports(s.id)).toEqual([]);
    expect(await x.audits(s.id, 'import_schedule.fire')).toEqual([]);
    await expectArmed(s.id);
  });
});

/** A firing queued for a time of the case's own. */
function enqueue(
  tx: Parameters<Parameters<FireWorld['inWrite']>[0]>[0],
  scheduleId: string,
  atTime: string,
): Promise<string> {
  return enqueueJob(tx, IMPORT_SCHEDULES_FIRE_JOB, { scheduleId, at: atTime });
}

describe('the state of the workspace', () => {
  for (const key of ['imports.scheduled', 'records.csv']) {
    it(`F8-03 ${key} off since it was armed: feature_off, no request, armed`, async () => {
      const s = await small();
      await overrideFeatures(x.tenantId, { [key]: false });
      try {
        expect(await x.fire(s.id)).toBe('done');
      } finally {
        await overrideFeatures(x.tenantId, FEATURES);
      }
      await expectCode(s.id, 'feature_off');
      expect(s.requests()).toBe(0);
      // Switched on again it goes on by itself.
      await x.fire(s.id);
      expect(await x.imports(s.id)).toHaveLength(1);
    });
  }

  for (const [stage, days] of [
    ['restricted', 15],
    ['shut', 31],
  ] as const) {
    it(`F8-04 the stage ${stage}: workspace_read_only, no request, armed`, async () => {
      const s = await small();
      await billing(days);
      try {
        expect((await x.options.runtime?.get(x.tenantId))?.billing.stage).toBe(stage);
        expect(await x.fire(s.id)).toBe('done');
      } finally {
        await billing(null);
      }
      await expectCode(s.id, 'workspace_read_only');
      expect(s.requests()).toBe(0);
    });
  }

  it('F8-04 a workspace closed after its state was read keeps its owner: not paused', async () => {
    const s = await small();
    const status = (to: string) =>
      withConn('migrator', 'platform', (c) =>
        c.query('update platform.tenants set status = $2 where id = $1::uuid', [x.tenantId, to]),
      );
    const kept = await x.options.runtime?.get(x.tenantId);
    x.options.runtime = {
      get: async () => {
        await status('closed');
        return kept ?? null;
      },
    };
    try {
      expect(await x.fire(s.id)).toBe('done');
    } finally {
      await status('active');
    }
    await expectCode(s.id, 'workspace_read_only');
    expect(s.requests()).toBe(0);
  });
});

describe('one import at a time', () => {
  it('F8-05 an import still queued or running: still_running, no request', async () => {
    const s = await small();
    await x.fire(s.id);
    await x.fire(s.id);
    await expectCode(s.id, 'still_running', 1);
    await setImport(s.id, `status = 'running'`);
    await x.fire(s.id);
    await expectCode(s.id, 'still_running', 1);
    expect(s.requests()).toBe(1);
    await x.work(RECORDS_IMPORT_JOB);
    await x.fire(s.id);
    expect((await x.row(s.id)).lastCode).toBeNull();
    expect(await x.imports(s.id)).toHaveLength(2);
  });

  it('F8-05 an unfinished import of 25 hours ago is cancelled, its rows gone, a new one starts', async () => {
    const s = await small();
    await x.fire(s.id);
    await setImport(s.id, `created_at = now() - interval '25 hours'`);
    expect(await x.fire(s.id)).toBe('done');
    expect(await x.imports(s.id)).toMatchObject([
      { status: 'cancelled', chunks: 0 },
      { status: 'queued', chunks: 1 },
    ]);
    expect((await x.row(s.id)).lastCode).toBeNull();
  });

  it('F8-05 a firing without an import takes the lost one away too', async () => {
    const s = await small();
    await x.fire(s.id);
    await setImport(s.id, `created_at = now() - interval '25 hours'`);
    s.answer(replyOf([]));
    await x.fire(s.id);
    await expectCode(s.id, 'no_rows', 1);
    expect(await x.imports(s.id)).toMatchObject([{ status: 'cancelled', chunks: 0 }]);
  });

  it('F8-05 a firing given up at its deadline takes the lost one away too', async () => {
    const s = await small();
    await x.fire(s.id);
    await setImport(s.id, `created_at = now() - interval '25 hours'`);
    const held = heldReply(() => replyOf(rowsOf(fresh(), 1)));
    s.answer(held.handler);
    x.options.deadlineMs = 4_000;
    try {
      expect(await x.fire(s.id, { last: true })).toBe('done');
    } finally {
      held.open();
    }
    expect(s.requests()).toBe(2);
    await expectCode(s.id, 'timeout', 1);
    expect(await x.imports(s.id)).toMatchObject([{ status: 'cancelled', chunks: 0 }]);
  });

  for (const kinds of ['a due and a manual', 'two manual'] as const) {
    it(`F8-05 ${kinds} firing outside at the same time: one import, one record per row`, async () => {
      const code = fresh();
      const held = heldReply(() => replyOf(rowsOf(code, 4)));
      const s = await x.schedule(held.handler);
      const { nextAt, outboxId } = await x.row(s.id);
      at(nextAt?.toISOString() as string);
      const first = kinds === 'two manual' ? await x.queueManual(s.id) : (outboxId as string);
      const runs = [first, await x.queueManual(s.id)].map((ref) => x.run(ref));
      await held.arrived(2);
      held.open();
      expect(await Promise.all(runs)).toEqual(['done', 'done']);
      expect(await x.imports(s.id)).toHaveLength(1);
      const codes = await x.audits(s.id, 'import_schedule.fire');
      expect(codes.map((a) => a.detail.code)).toEqual([null, 'still_running']);
      await expectArmed(s.id);
      await x.work();
      expect((await x.things(code)).map((t) => t.data[F.code])).toEqual(
        rowsOf(code, 4).map((r) => r.code),
      );
    });
  }
});

/** Changes the imports of a schedule by plain SQL. */
const setImport = (scheduleId: string, set: string) =>
  onRows(
    x.tenantId,
    `update tenant.imports set ${set} where tenant_id = $1::uuid and schedule_id = $2::uuid`,
    [scheduleId],
  );

describe('the outside system', () => {
  it('F8-06 fails twice for a moment, then answers: one import', async () => {
    const code = fresh();
    let calls = 0;
    const s = await x.schedule(() => {
      calls += 1;
      return calls < 3 ? { status: 503, body: 'planted' } : replyOf(rowsOf(code, 2));
    });
    await x.queueManual(s.id);
    expect(await x.work()).toEqual(['failed', 'failed', 'done']);
    expect(s.requests()).toBe(3);
    expect(await x.imports(s.id)).toMatchObject([{ status: 'done', created: 2 }]);
    expect((await x.row(s.id)).lastCode).toBeNull();
  });

  it('F8-06 fails to the last attempt: the code then, armed', async () => {
    const s = await x.schedule({ status: 503, body: 'planted' });
    const armed = await expectArmed(s.id);
    expect(await x.fire(s.id)).toBe('failed');
    expect(x.failures.map((f) => f.code)).toEqual(['upstream_status']);
    expect(await x.row(s.id)).toMatchObject({ lastCode: null, lastFiredAt: null });
    expect(await expectArmed(s.id)).toBe(armed);
    expect(await x.fire(s.id, { last: true })).toBe('done');
    await expectCode(s.id, 'upstream_status');
    expect((await expectArmed(s.id)) > armed).toBe(true);
  });

  it('F8-06 answers 404: the code at once, armed', async () => {
    const s = await x.schedule({ status: 404 });
    expect(await x.fire(s.id)).toBe('done');
    await expectCode(s.id, 'upstream_status');
    expect(s.requests()).toBe(1);
  });

  it('F8-06 a disabled and a removed connection: the code, no request, armed', async () => {
    const s = await small();
    await change(s.connectionId, x.bert, { status: 'disabled' });
    await x.fire(s.id);
    await expectCode(s.id, 'connection_disabled');
    // Enabled again it is a changed one: nothing is called before the owner has looked at it.
    await change(s.connectionId, x.bert, { status: 'active' });
    await x.fire(s.id);
    await expectPaused(s.id, 'connection_changed');

    const gone = await small();
    await removeConnection(x.w.ws.db, actor, gone.connectionId);
    await x.fire(gone.id);
    await expectCode(gone.id, 'connection_missing');
    expect(s.requests() + gone.requests()).toBe(0);
  });

  it('F8-08 more rows than an import takes, no row, and a full quota: no import, armed', async () => {
    const many = await x.schedule(replyOf(rowsOf(fresh(), 6)));
    await x.setLimits({ 'import.rows': 5 });
    await x.fire(many.id);
    await expectCode(many.id, 'too_many_rows');

    const none = await x.schedule(replyOf([]));
    await x.fire(none.id);
    await expectCode(none.id, 'no_rows');

    const full = await x.schedule(replyOf(rowsOf(fresh(), 2)));
    const was = setQuotaUsage(quotaUsageCache({ read: async () => [] }));
    // A small limit is held against the records there are now.
    const there = await liveRecordsOf(x.tenantId)(5_000);
    try {
      await x.setLimits({ 'records.count': there + 1, 'limits.enforce': 1 });
      await x.fire(full.id);
      await expectCode(full.id, 'quota_exceeded');
      await x.setLimits({ 'records.count': there + 2, 'limits.enforce': 1 });
      await x.fire(full.id);
      expect(await x.imports(full.id)).toHaveLength(1);
    } finally {
      setQuotaUsage(was);
    }
  });

  it('F8-09 a second run updates by the match field and creates only the new', async () => {
    const code = fresh();
    const s = await x.schedule(replyOf(rowsOf(code, 3)), { matchFieldId: F.code });
    await x.fire(s.id);
    await x.work();
    const first = await x.things(code);
    const next = [
      { code: `${code}-0`, note: 'first' },
      { code: `${code}-1`, note: 'second' },
      { code: `${code}-3`, note: 'second' },
    ];
    s.answer(replyOf(next));
    await x.fire(s.id);
    await x.work();
    expect(await x.imports(s.id)).toMatchObject([
      { status: 'done', created: 3, updated: 0 },
      { status: 'done', created: 1, updated: 1 },
    ]);
    const second = await x.things(code);
    expect(second.slice(0, 3).map((t) => t.id)).toEqual(first.map((t) => t.id));
    expect(second.map((t) => t.data[F.note])).toEqual(['first', 'second', 'first', 'second']);
  });
});

/** One change of a connection by a member, at the version it has now. */
async function change(
  id: string,
  by: Member,
  input: Partial<UpdateConnectionInput>,
): Promise<void> {
  const row = await readConnection(x.w.ws.db, id);
  if (!row) throw new Error('no connection');
  await updateConnection(
    x.w.ws.db,
    { userId: by.userId, staffId: null, requestId: 'fire-test' },
    { ...input, id, expectedVersion: row.version },
  );
}

describe('a changed connection', () => {
  const settings = { baseUrl: `https://${HOST}/elsewhere`, auth: 'bearer' };
  const changes: Record<string, (s: Scheduled) => Promise<void>> = {
    'the path': (s) => change(s.connectionId, x.bert, { settings }),
    'only the secret': (s) =>
      change(s.connectionId, x.bert, { secrets: { token: `tok-other-${tag()}` } }),
    'by the owner': (s) => change(s.connectionId, x.anna, { settings }),
    'by another administrator, then a rename by the owner': async (s) => {
      await change(s.connectionId, x.bert, { settings });
      await change(s.connectionId, x.anna, { name: 'Renamed' });
    },
    'removed and made again with the same id': async (s) => {
      await removeConnection(x.w.ws.db, actor, s.connectionId);
      await x.w.connect({ id: s.connectionId, key: `c_${tag()}` });
    },
  };
  for (const [what, make] of Object.entries(changes)) {
    it(`F8-07 ${what}: paused, connection_changed, no request; the owner resumes it`, async () => {
      const s = await small();
      await make(s);
      const before = x.out.requests.length;
      expect(await x.fire(s.id)).toBe('done');
      await expectPaused(s.id, 'connection_changed');
      expect(x.out.requests.length).toBe(before);
      expect(await x.pending(s.id)).toEqual([]);

      // The connection as the owner wants it, then one call of theirs.
      await change(s.connectionId, x.anna, {
        settings: { baseUrl: `https://${HOST}/v1`, auth: 'bearer' },
      });
      const { version } = await x.row(s.id);
      await resumeSchedule(await x.caller(x.anna), { id: s.id, expectedVersion: version });
      await x.fire(s.id);
      expect((await x.row(s.id)).lastCode).toBeNull();
      expect(await x.imports(s.id)).toHaveLength(1);
    });
  }

  for (const [what, make] of [
    ['changed', (s: Scheduled) => change(s.connectionId, x.bert, { name: 'Other' })],
    ['removed', (s: Scheduled) => removeConnection(x.w.ws.db, actor, s.connectionId)],
  ] as const) {
    it(`F8-07 ${what} while the call is under way: nothing imported, paused`, async () => {
      const code = fresh();
      const held = heldReply(() => replyOf(rowsOf(code, 2)));
      const s = await x.schedule(held.handler);
      const running = x.fire(s.id);
      await held.arrived(1);
      await make(s);
      held.open();
      expect(await running).toBe('done');
      await expectPaused(s.id, 'connection_changed');
      expect(await x.imports(s.id)).toEqual([]);
      await x.work();
      expect(await x.things(code)).toEqual([]);
    });
  }

  it('F8-07 a manual firing pauses without asking for the queued one, whose job then does nothing', async () => {
    const s = await small();
    const { outboxId, nextAt } = await x.row(s.id);
    const manual = await x.queueManual(s.id);
    await change(s.connectionId, x.bert, { name: 'Other' });
    // A change of the schedule that took the queued job away and will wait for the row: were the
    // firing to ask for that job while it holds the row, neither would go on.
    await x
      .inWrite(async (tx) => {
        await cancelJob(tx, outboxId as string);
        expect(await x.run(manual)).toBe('done');
        throw new Rollback();
      })
      .catch((error) => {
        if (!(error instanceof Rollback)) throw error;
      });
    await expectPaused(s.id, 'connection_changed');
    // The queued job is still there and ends without a trace when its time comes.
    expect(await x.pending(s.id)).toEqual([{ id: outboxId, at: nextAt?.toISOString() }]);
    at(nextAt?.toISOString() as string);
    expect(await x.run(outboxId as string)).toBe('done');
    await expectPaused(s.id, 'connection_changed');
    expect(await x.pending(s.id)).toEqual([]);
    expect(s.requests()).toBe(0);
  });

  it('F8-07 resumed for the time of the job left behind: one import all the same', async () => {
    const s = await small();
    const left = (await x.row(s.id)).outboxId as string;
    const manual = await x.queueManual(s.id);
    await change(s.connectionId, x.bert, { name: 'Other' });
    await x.run(manual);
    const { version } = await x.row(s.id);
    await resumeSchedule(await x.caller(x.anna), { id: s.id, expectedVersion: version });
    const { outboxId, nextAt } = await x.row(s.id);
    expect(outboxId).not.toBe(left);
    at(nextAt?.toISOString() as string);
    expect(await Promise.all([x.run(left), x.run(outboxId as string)])).toContain('done');
    expect(await x.imports(s.id)).toHaveLength(1);
    await expectArmed(s.id);
  });
});

class Rollback extends Error {}

describe('the times', () => {
  it('F8-10 a manual firing leaves the next time and its job', async () => {
    const code = fresh();
    const s = await x.schedule(replyOf(rowsOf(code, 2)));
    const before = await x.row(s.id);
    await runScheduleNow(await x.caller(x.anna), s.id);
    expect(await x.work()).toEqual(['done']);
    const after = await x.row(s.id);
    expect(after).toMatchObject({ nextAt: before.nextAt, outboxId: before.outboxId, version: 1 });
    expect(after.lastFiredAt?.toISOString()).toBe(T0);
    expect(await expectArmed(s.id)).toBe('2031-05-06T02:30:00.000Z');
    expect(await x.things(code)).toHaveLength(2);
  });

  it('F8-12 three days without a worker: one next time, in the future', async () => {
    const s = await small();
    const { outboxId } = await x.row(s.id);
    at('2031-05-09T12:00:00.000Z');
    expect(await x.run(outboxId as string)).toBe('done');
    expect(await expectArmed(s.id)).toBe('2031-05-10T02:30:00.000Z');
    expect(await x.imports(s.id)).toHaveLength(1);
  });

  it('F8-12 a worker whose clock is behind arms the time after, never the same again', async () => {
    const s = await small();
    const { outboxId } = await x.row(s.id);
    at('2031-05-06T02:29:58.000Z');
    expect(await x.run(outboxId as string)).toBe('done');
    expect(await expectArmed(s.id)).toBe('2031-05-07T02:30:00.000Z');
  });

  it('F8-12 a schedule that is none any more is paused, not left without a time', async () => {
    const s = await small();
    await onRows(
      x.tenantId,
      `update tenant.import_schedules set schedule = schedule || '{"timeZone":"Gone/Zone"}'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [s.id],
    );
    expect(await x.fire(s.id)).toBe('done');
    await expectPaused(s.id, 'invalid_schedule');
    expect(s.requests()).toBe(0);
  });
});

describe('import_schedules.arm', () => {
  /** Runs the arm job of the tenant once, by an event of its own. */
  async function arm(): Promise<void> {
    await commitChange(x.w.ws.db, {
      actor,
      action: 'test.arm',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => null,
      audit: () => ({}),
      events: () => [{ topic: `job.${IMPORT_SCHEDULES_ARM_JOB}`, payload: {} }],
    });
    expect(await x.work(IMPORT_SCHEDULES_ARM_JOB)).toEqual(['done']);
  }
  const armings = () => x.audits(x.tenantId, 'import_schedule.arm');

  it('F8-11 is registered for config.published and once a day', () => {
    expect(jobByName(IMPORT_SCHEDULES_ARM_JOB)).toMatchObject({ queue: 'bulk', feature: 'core' });
    expect(jobByName(IMPORT_SCHEDULES_FIRE_JOB)).toMatchObject({ queue: 'bulk', feature: 'core' });
    expect(subscribersOf('config.published').map((j) => j.name)).toContain(
      IMPORT_SCHEDULES_ARM_JOB,
    );
    const daily = registeredSchedules().find((d) => d.job.name === IMPORT_SCHEDULES_ARM_JOB);
    expect(daily?.everySeconds).toBe(86_400);
  });

  it('F8-11 arms a schedule whose job is gone, done or failed, leaves a pending one, then nothing', async () => {
    const [gone, unnamed, done, failed, pending, paused] = (await Promise.all(
      Array.from({ length: 6 }, small),
    )) as [Scheduled, Scheduled, Scheduled, Scheduled, Scheduled, Scheduled];
    const jobOf = async (s: Scheduled) => (await x.row(s.id)).outboxId as string;
    // As a tenant restore leaves them: the row names a job that is not there, or none.
    const goneJob = await jobOf(gone);
    const name = (s: Scheduled, job: string | null) =>
      onRows(
        x.tenantId,
        `update tenant.import_schedules set outbox_id = $3::uuid
          where tenant_id = $1::uuid and id = $2::uuid`,
        [s.id, job],
      );
    await name(gone, newId());
    await x.inWrite((tx) => cancelJob(tx, goneJob));
    const unnamedJob = await jobOf(unnamed);
    await name(unnamed, null);
    await x.inWrite((tx) => cancelJob(tx, unnamedJob));
    const doneJob = await jobOf(done);
    await x.inWrite((tx) => cancelJob(tx, doneJob));
    await failEvent(x.w.ws.db, await jobOf(failed));
    await pauseSchedule(await x.caller(x.anna), paused.id);
    const kept = await x.row(pending.id);

    at('2031-05-20T12:00:00.000Z');
    const before = (await armings()).length;
    await arm();
    for (const s of [gone, unnamed, done, failed]) {
      expect(await expectArmed(s.id)).toBe('2031-05-21T02:30:00.000Z');
    }
    expect(await x.row(pending.id)).toEqual(kept);
    await expectPaused(paused.id, null);
    // A dead firing does not look healthy; the others never fired.
    expect((await x.row(failed.id)).lastCode).toBe('failed');
    expect((await x.row(done.id)).lastCode).toBeNull();
    const audits = (await armings()).slice(before);
    expect(audits).toHaveLength(1);
    expect(audits[0]?.detail.armed).toEqual(
      expect.arrayContaining([gone.id, unnamed.id, done.id, failed.id]),
    );
    expect(audits[0]?.detail.armed).not.toContain(pending.id);

    await arm();
    expect((await armings()).length).toBe(before + 1);
  });

  it('F8-11 arms with the keys off too: the firing asks for them, and goes on once they are on', async () => {
    const s = await small();
    await failEvent(x.w.ws.db, (await x.row(s.id)).outboxId as string);
    await overrideFeatures(x.tenantId, { 'imports.scheduled': false });
    try {
      await arm();
      await expectArmed(s.id);
      await x.fire(s.id);
      await expectCode(s.id, 'feature_off');
    } finally {
      await overrideFeatures(x.tenantId, FEATURES);
    }
    await x.fire(s.id);
    expect(await x.imports(s.id)).toHaveLength(1);
    expect(s.requests()).toBe(1);
  });

  it('F8-11 a schedule that is none any more is paused and the others are armed', async () => {
    const [bad, good] = [await small(), await small()];
    for (const s of [bad, good]) await failEvent(x.w.ws.db, (await x.row(s.id)).outboxId as string);
    await onRows(
      x.tenantId,
      `update tenant.import_schedules set schedule = schedule || '{"timeZone":"Gone/Zone"}'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [bad.id],
    );
    await arm();
    await expectPaused(bad.id, 'invalid_schedule');
    await expectArmed(good.id);
  });

  it('F8-19 a job that died with 10 attempts is armed again, last_code failed', async () => {
    const held = heldReply(() => replyOf(rowsOf(fresh(), 1)));
    const s = await x.schedule(held.handler);
    // The runner cuts the last run before the firing's own deadline: no commit is possible then.
    expect(await x.fire(s.id, { last: true, timeLimitMs: 400 })).toBe('failed');
    held.open();
    expect(await x.pending(s.id)).toEqual([]);
    expect(await x.row(s.id)).toMatchObject({ status: 'active', lastCode: null });
    await arm();
    expect((await x.row(s.id)).lastCode).toBe('failed');
    await expectArmed(s.id);
  });
});

describe('no silent end', () => {
  it('F8-19 past the deadline: tried again, on the last attempt timeout and armed', async () => {
    const held = heldReply(() => replyOf(rowsOf(fresh(), 1)));
    const s = await x.schedule(held.handler);
    x.options.deadlineMs = 400;
    try {
      expect(await x.fire(s.id)).toBe('failed');
      expect(x.failures.map((f) => f.code)).toEqual(['timeout']);
      expect((await x.row(s.id)).lastFiredAt).toBeNull();
      expect(await x.fire(s.id, { last: true })).toBe('done');
    } finally {
      held.open();
    }
    await expectCode(s.id, 'timeout');
  });

  it('F8-19 an unexpected error on the last attempt: failed, armed, reported, its text kept nowhere', async () => {
    const word = `planted-secret-${tag()}`;
    const s = await small();
    x.options.runtime = {
      get: async () => {
        throw new Error(word);
      },
    };
    const sent: string[] = [];
    vi.stubEnv('SENTRY_DSN', 'https://key@sentry.example.test/1');
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      sent.push(init.body);
      return new Response();
    });
    resetReportThrottle();
    const logged: string[] = [];
    const log = vi.spyOn(console, 'error').mockImplementation((...a) => {
      logged.push(a.join(' '));
    });
    try {
      expect(await x.fire(s.id)).toBe('failed');
      expect(await x.row(s.id)).toMatchObject({ lastCode: null, lastFiredAt: null });
      expect(sent).toEqual([]);
      expect(await x.fire(s.id, { last: true })).toBe('done');
    } finally {
      log.mockRestore();
    }
    await expectCode(s.id, 'failed');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain(IMPORT_SCHEDULES_FIRE_JOB);
    const [audit] = await x.audits(s.id, 'import_schedule.fire');
    expect(audit?.detail).toMatchObject({ code: 'failed', importId: null });
    for (const text of [
      sent[0],
      JSON.stringify(x.failures),
      logged.join(),
      JSON.stringify(audit),
    ]) {
      expect(text).not.toContain(word);
    }
    const stored = await onRows(
      x.tenantId,
      `select 1 from ${OUTBOX_SOURCE} o where o.tenant_id = $1::uuid and o::text like '%' || $2 || '%'
       union all select 1 from ${AUDIT_LOG_SOURCE} a
        where a.tenant_id = $1::uuid and a::text like '%' || $2 || '%'`,
      [word],
    );
    expect(stored).toEqual([]);
  });
});
