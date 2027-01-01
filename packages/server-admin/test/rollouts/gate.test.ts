// T11ES02a (autobuild/steps/T11E-contract.md sections 4 and 9, design part 11 2.23 "Gate", Q11.59):
// `gateOf` reads whether a rollout may go on after a wave. One set of this file's own template, two
// tenants and one rollout, made once; targets are written directly in `platform.rollout_targets` in
// the states a case needs, each case on its own wave number; usage rows only for the file's tenants;
// job failures planted once, on a scratch queue, for the file's tenants. Time through the `now` the
// gate gets. Everything written is deleted.
import type { DraftOp } from '@erp/config';
import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Queue } from '@erp/db/queue';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  withConn,
} from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createTemplate,
  publishTemplateVersion,
  saveTemplateDraft,
} from '../../src/config/template-store.ts';
import {
  createRollout,
  GATE_REASONS,
  type GateRollout,
  gateOf,
} from '../../src/fleet/rollouts/index.ts';
import { addRolloutStaff } from './staff.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});
const SUFFIX = newId().replaceAll('-', '').slice(-10);
const staff = { userId: null, staffId: newId(), requestId: 't11e-gate-test' };
// Applied late on day 1; the wave ended an hour later; the gate looks on day 2.
const APPLIED = new Date('2026-12-16T22:00:00.000Z');
const DONE = new Date('2026-12-16T23:00:00.000Z');
const NOW = new Date('2026-12-17T01:00:00.000Z');
const DAY0 = '2026-12-15';
const DAY1 = '2026-12-16';
const DAY2 = '2026-12-17';
const OBSERVE = 30;

const platform = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

let templateId = '';
let rolloutId = '';
/** `withJob` has an open failure one minute after `APPLIED`; `clean` one minute before it. */
let withJob = '';
let clean = '';
let scratch: ScratchQueue;
const queueOf = async (): Promise<Queue> => scratch.queue;

beforeAll(async () => {
  await addRolloutStaff(staff.staffId);
  await withConn('admin', 'platform', async (conn: SqlRunner) => {
    const made = await createTemplate(conn, staff, { key: `t11e_gate_${SUFFIX}`, name: 'Gate' });
    templateId = made.id;
    await saveTemplateDraft(conn, staff, templateId, [
      {
        op: 'add',
        object: {
          id: newId(),
          kind: 'record_type',
          key: 'thing',
          body: { name: { en: 'Thing' }, pluralName: { en: 'Things' }, storage: 'json' },
        },
      } as DraftOp,
    ]);
    await publishTemplateVersion(conn, staff, templateId);
  });
  withJob = (await createTestTenant()).tenantId;
  clean = (await createTestTenant()).tenantId;
  rolloutId = (
    await createRollout(
      { templateId, version: 1, selector: { tenantIds: [withJob, clean] } },
      staff,
    )
  ).id;
  scratch = await scratchQueue();
  const fail = (tenantId: string, failedAt: Date) =>
    scratch.queue.failures.add({
      id: newId(),
      queue: 'bulk',
      job: `t11e.gate.${SUFFIX}`,
      tenantId,
      attempts: 1,
      code: 'timeout',
      message: 'It took too long.',
      failedAt,
    });
  await fail(withJob, new Date(APPLIED.getTime() + 60_000));
  await fail(clean, new Date(APPLIED.getTime() - 60_000));
}, 30_000);

afterAll(async () => {
  if (rolloutId) {
    await platform('delete from platform.rollout_targets where rollout_id = $1::uuid', [rolloutId]);
    await platform('delete from platform.rollouts where id = $1::uuid', [rolloutId]);
  }
  await platform('delete from platform.usage_daily where tenant_id = any($1::uuid[])', [
    [withJob, clean].filter(Boolean),
  ]);
  for (const id of [withJob, clean]) if (id) await purgeTenant(id);
  await scratch?.drop();
}, 30_000);

afterEach(() => {
  vi.unstubAllEnvs();
});

const rollout = (over: Partial<GateRollout> = {}): GateRollout => ({
  id: rolloutId,
  observeMinutes: OBSERVE,
  maxFailures: 1,
  errorThreshold: 5,
  waveDoneAt: DONE.toISOString(),
  ...over,
});

interface TargetRow {
  tenantId?: string;
  state: 'failed' | 'applied' | 'planned' | 'blocked';
  errorsAtApply?: number;
}

/**
 * Writes `rows` as the targets of `wave`, replacing every target of the rollout (a tenant is a
 * target of a rollout once, so a case's tenants never stay in another wave).
 */
async function targets(wave: number, rows: TargetRow[]): Promise<void> {
  await platform('delete from platform.rollout_targets where rollout_id = $1::uuid', [rolloutId]);
  for (const r of rows) {
    await platform(
      `insert into platform.rollout_targets
         (rollout_id, tenant_id, wave, state, from_version, errors_at_apply, planned_at, applied_at,
          error_code)
       values ($1::uuid, $2::uuid, $3, $4, 1, $5, $6::timestamptz, $7::timestamptz, $8)`,
      [
        rolloutId,
        r.tenantId ?? newId(),
        wave,
        r.state,
        r.state === 'applied' ? (r.errorsAtApply ?? 0) : null,
        APPLIED.toISOString(),
        r.state === 'applied' ? APPLIED.toISOString() : null,
        r.state === 'failed' ? 'internal' : null,
      ],
    );
  }
}

/** Sets the `api_errors` of `tenantId` per day (and one other metric, never counted). */
async function errors(tenantId: string, byDay: Record<string, number>): Promise<void> {
  await platform('delete from platform.usage_daily where tenant_id = $1::uuid', [tenantId]);
  for (const [day, value] of Object.entries(byDay)) {
    await platform(
      `insert into platform.usage_daily (tenant_id, day, metric, value)
       values ($1::uuid, $2::date, 'api_errors', $3), ($1::uuid, $2::date, 'api_calls', 1000)`,
      [tenantId, day, value],
    );
  }
}

describe('gateOf', () => {
  it('is not due before observe_minutes have passed since the wave ended, and due after', async () => {
    await targets(1, [{ tenantId: clean, state: 'applied' }]);
    const before = new Date(DONE.getTime() + OBSERVE * 60_000 - 1);
    expect(await gateOf(rollout(), 1, before, { queueOf })).toEqual({
      due: false,
      ok: false,
      reasons: [],
      unchecked: [],
    });
    const at = new Date(DONE.getTime() + OBSERVE * 60_000);
    expect(await gateOf(rollout(), 1, at, { queueOf })).toEqual({
      due: true,
      ok: true,
      reasons: [],
      unchecked: [],
    });
    // A wave that has not ended is never due.
    expect((await gateOf(rollout({ waveDoneAt: null }), 1, NOW, { queueOf })).due).toBe(false);
    // observe_minutes 0: due at the wave's end.
    expect((await gateOf(rollout({ observeMinutes: 0 }), 1, DONE, { queueOf })).due).toBe(true);
  });

  it('wave_failures: more failed targets than max_failures, and not at it', async () => {
    await targets(2, [
      { state: 'failed' },
      { state: 'failed' },
      { state: 'blocked' },
      { tenantId: clean, state: 'applied' },
    ]);
    expect(await gateOf(rollout({ maxFailures: 1 }), 2, NOW, { queueOf })).toEqual({
      due: true,
      ok: false,
      reasons: ['wave_failures'],
      unchecked: [],
    });
    expect(await gateOf(rollout({ maxFailures: 2 }), 2, NOW, { queueOf })).toMatchObject({
      ok: true,
      reasons: [],
    });
    // Another wave's failures do not count.
    expect(await gateOf(rollout({ maxFailures: 0 }), 3, NOW, { queueOf })).toMatchObject({
      ok: true,
      reasons: [],
    });
  });

  it('job_failures: an open failure after applied_at, and none for one before it', async () => {
    await errors(withJob, {});
    await errors(clean, {});
    await targets(3, [{ tenantId: withJob, state: 'applied' }]);
    expect(await gateOf(rollout(), 3, NOW, { queueOf })).toEqual({
      due: true,
      ok: false,
      reasons: ['job_failures'],
      unchecked: [],
    });
    await targets(4, [{ tenantId: clean, state: 'applied' }]);
    expect(await gateOf(rollout(), 4, NOW, { queueOf })).toEqual({
      due: true,
      ok: true,
      reasons: [],
      unchecked: [],
    });
    // A failed (never applied) target's job failures do not count.
    await targets(5, [{ tenantId: withJob, state: 'failed' }]);
    expect(await gateOf(rollout(), 5, NOW, { queueOf })).toMatchObject({ ok: true, reasons: [] });
  });

  it('errors: a rise of exactly error_threshold across two days, none for one less', async () => {
    await targets(6, [{ tenantId: clean, state: 'applied', errorsAtApply: 3 }]);
    // Day 0 is before the apply and is not summed; day 1 (the apply's day) and day 2 are: 4 + 4 - 3.
    await errors(clean, { [DAY0]: 50, [DAY1]: 4, [DAY2]: 4 });
    expect(await gateOf(rollout({ errorThreshold: 5 }), 6, NOW, { queueOf })).toEqual({
      due: true,
      ok: false,
      reasons: ['errors'],
      unchecked: [],
    });
    await errors(clean, { [DAY0]: 50, [DAY1]: 4, [DAY2]: 3 });
    expect(await gateOf(rollout({ errorThreshold: 5 }), 6, NOW, { queueOf })).toMatchObject({
      ok: true,
      reasons: [],
    });
    // A day after `now` is not summed.
    await errors(clean, { [DAY1]: 4, [DAY2]: 3, '2026-12-18': 10 });
    expect(await gateOf(rollout({ errorThreshold: 5 }), 6, NOW, { queueOf })).toMatchObject({
      ok: true,
    });
    await errors(clean, {});
  });

  it('lists all three reasons at once, in order', async () => {
    await errors(withJob, { [DAY1]: 10 });
    await targets(7, [
      { state: 'failed' },
      { state: 'failed' },
      { tenantId: withJob, state: 'applied', errorsAtApply: 0 },
    ]);
    const gate = await gateOf(rollout({ maxFailures: 1 }), 7, NOW, { queueOf });
    expect(gate).toEqual({ due: true, ok: false, reasons: [...GATE_REASONS], unchecked: [] });
    expect(gate.reasons).toEqual(['wave_failures', 'job_failures', 'errors']);
    await errors(withJob, {});
  });

  it("only-workers: job_failures is checked without the queue's login", async () => {
    for (const name of Object.keys(process.env).filter((n) => n.startsWith('DISPATCH_'))) {
      vi.stubEnv(name, '');
    }
    await errors(withJob, {});
    await errors(clean, {});
    await targets(8, [{ tenantId: withJob, state: 'applied' }]);
    expect(await gateOf(rollout(), 8, NOW)).toEqual({
      due: true,
      ok: false,
      reasons: ['job_failures'],
      unchecked: [],
    });
    await targets(8, [{ tenantId: clean, state: 'applied' }]);
    expect(await gateOf(rollout(), 8, NOW)).toEqual({
      due: true,
      ok: true,
      reasons: [],
      unchecked: [],
    });
  });

  it('records job_failures as unchecked without a queue', async () => {
    await errors(withJob, {});
    await targets(8, [{ tenantId: withJob, state: 'applied' }]);
    expect(await gateOf(rollout(), 8, NOW, { queueOf: null })).toMatchObject({
      unchecked: ['job_failures'],
    });
    // The other reasons are still checked.
    await targets(9, [{ state: 'failed' }, { state: 'failed' }]);
    expect(await gateOf(rollout(), 9, NOW, { queueOf: null })).toEqual({
      due: true,
      ok: false,
      reasons: ['wave_failures'],
      unchecked: ['job_failures'],
    });
  });

  it('throws when a tenant queue cannot be read, never passing on a count it did not get', async () => {
    await errors(withJob, {});
    await targets(11, [{ tenantId: withJob, state: 'applied' }]);
    const broken = async (): Promise<Queue> => {
      throw new Error('queue down');
    };
    await expect(gateOf(rollout(), 11, NOW, { queueOf: broken })).rejects.toThrow('queue down');
  });

  it('writes nothing', async () => {
    await errors(withJob, { [DAY2]: 9 });
    await targets(10, [
      { state: 'failed' },
      { state: 'failed' },
      { tenantId: withJob, state: 'applied' },
    ]);
    const snapshot = async () => ({
      rollout: await platform('select * from platform.rollouts where id = $1::uuid', [rolloutId]),
      targets: await platform(
        'select * from platform.rollout_targets where rollout_id = $1::uuid order by wave, tenant_id',
        [rolloutId],
      ),
      usage: await platform(
        'select * from platform.usage_daily where tenant_id = $1::uuid order by day, metric',
        [withJob],
      ),
      failures: await scratch.queue.failures.list({ tenantId: withJob }),
    });
    const before = await snapshot();
    const gate = await gateOf(rollout(), 10, NOW, { queueOf });
    expect(gate.reasons).toEqual(['wave_failures', 'job_failures', 'errors']);
    expect(await snapshot()).toEqual(before);
    await errors(withJob, {});
  });
});
