// The job `limits.measure` (T06CS04, docs/design/part-06.md 2.12 and 4.2 "Jobs"): a tenant
// without a `records.count` or `storage.bytes` value ends at once and nothing is written; with one
// of them today's `seats`, `records` and `storage_bytes` are written with `set`, the same numbers
// as the daily sweep counts, because both measure through `measureTenantUsage`.
import { getTenantDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant, withConn } from '@erp/db/testing';
import { configureJobs, jobByName, registeredSchedules } from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import { insertRawRecord, sampleSchema } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import {
  LIMITS_MEASURE_EVERY_SECONDS,
  LIMITS_MEASURE_JOB,
  measureLimits,
  measuresFor,
} from '../../src/jobs/limits-measure.ts';
import { seedTenant } from '../../src/testing.ts';
import { sweepTenantUsage } from '../../src/usage-sweep.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  resetJobs();
  configureJobs({});
});

const schema = sampleSchema();
const jsonType = schema.types.find((t) => t.storage === 'json');
if (!jsonType) throw new Error('the sample schema has no json type');
const unique = (p: string) => `${p}${Math.random().toString(36).slice(2, 8)}`;

type Seeded = Awaited<ReturnType<typeof seedTenant>>;
const seeded: Seeded[] = [];

/** A tenant with two members, `records` live records and one clean file of 25 bytes. */
async function tenantWithData(records: number): Promise<Seeded> {
  const t = await seedTenant({
    subdomain: unique('lm'),
    plan: 'standard',
    users: [`${unique('o')}@lm.test`, `${unique('m')}@lm.test`],
  });
  seeded.push(t);
  for (let i = 0; i < records; i++) await insertRawRecord(getTenantDb(t.tenantId), jsonType.id, {});
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('select set_config($1, $2, false)', ['app.tenant_id', t.tenantId]);
    await c.query(
      `insert into tenant.file_objects (tenant_id, id, kind, name, content_type, size, status)
       values ($1::uuid, $2::uuid, 'attachment', 'f', 'text/plain', 25, 'clean')`,
      [t.tenantId, newId()],
    );
  });
  return t;
}

async function setOverride(tenantId: string, limits: Record<string, number>): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
       on conflict (tenant_id) do update set limits = platform.tenant_overrides.limits || $2::jsonb`,
      [tenantId, JSON.stringify(limits)],
    ),
  );
}

/** The usage of a tenant on a day, by metric. */
async function usage(tenantId: string, day: string): Promise<Record<string, number>> {
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query(
      'select metric, value::int as value from platform.usage_daily where tenant_id = $1 and day = $2',
      [tenantId, day],
    ),
  );
  return Object.fromEntries(
    (rows as { metric: string; value: number }[]).map((r) => [r.metric, r.value]),
  );
}

const options = { schemaOf: async () => ({ types: [jsonType] }) };
let plain: Seeded;
let limited: Seeded;

beforeAll(async () => {
  plain = await tenantWithData(2);
  limited = await tenantWithData(3);
});
afterAll(async () => {
  for (const t of seeded) await purgeTenant(t.tenantId);
});

describe('limits.measure', () => {
  it('is registered on queue bulk, feature core, scheduled every 900 s', () => {
    resetJobs();
    registerServerJobs();
    expect(jobByName(LIMITS_MEASURE_JOB)).toMatchObject({ queue: 'bulk', feature: 'core' });
    expect(registeredSchedules().find((s) => s.job.name === LIMITS_MEASURE_JOB)).toMatchObject({
      everySeconds: LIMITS_MEASURE_EVERY_SECONDS,
    });
    expect(LIMITS_MEASURE_EVERY_SECONDS).toBe(900);
  });

  it('only records.count or storage.bytes with a value make it measure', () => {
    expect(measuresFor({})).toBe(false);
    expect(measuresFor({ 'ai.tokens_month': 1000, 'rate.user': 5 })).toBe(false);
    expect(measuresFor({ 'records.count': 0 })).toBe(false);
    expect(measuresFor({ 'records.count': 100 })).toBe(true);
    expect(measuresFor({ 'storage.bytes': 10_737_418_240 })).toBe(true);
  });

  it('a tenant without either quota: nothing is written', async () => {
    const day = '2031-05-06';
    const now = () => new Date(`${day}T10:00:00Z`);
    expect(await measureLimits({ tenantId: plain.tenantId }, { ...options, now })).toBe(false);
    expect(await usage(plain.tenantId, day)).toEqual({});
  });

  it("with a quota: today's values, the same numbers as the daily sweep", async () => {
    await setOverride(limited.tenantId, { 'records.count': 50 });
    const day = '2031-05-07';
    const now = () => new Date(`${day}T10:00:00Z`);
    expect(await measureLimits({ tenantId: limited.tenantId }, { ...options, now })).toBe(true);
    const measured = await usage(limited.tenantId, day);
    expect(measured).toEqual({ seats: 2, records: 3, storage_bytes: 25 });

    // The daily sweep of the next day counts the same.
    const next = '2031-05-08';
    await platformApi().job_cursor_set(`usage.sweep:${limited.tenantId}`, '');
    expect(
      await sweepTenantUsage(limited.tenantId, {
        ...options,
        now: () => new Date(`${next}T01:00:00Z`),
      }),
    ).toBe(true);
    expect(await usage(limited.tenantId, next)).toEqual(measured);

    // Measured again the same day, the values are replaced, never added up.
    await insertRawRecord(getTenantDb(limited.tenantId), jsonType.id, {});
    expect(await measureLimits({ tenantId: limited.tenantId }, { ...options, now })).toBe(true);
    expect(await usage(limited.tenantId, day)).toEqual({ seats: 2, records: 4, storage_bytes: 25 });
    // The tenant without a quota stays unwritten.
    expect(await usage(plain.tenantId, day)).toEqual({});
  });

  it("a trial offer's records.count makes it measure, as the request path reads the trial's limits", async () => {
    // T06C merge review (T06B): the request path's quotas read the limits with the billing state
    // applied (`allowanceIn`), so a quota only the trial offer gives must be measured every 15
    // minutes too, not once a day by the sweep.
    const t = await tenantWithData(1);
    const offer = newId();
    await withConn('migrator', 'platform', async (c) => {
      await c.query(
        `insert into platform.trial_offers (id, scope, code, plan_key, days, card_required, limits,
           created_by)
         values ($1::uuid, 'campaign', $2, 'standard', 14, false, $3::jsonb, $4::uuid)`,
        [offer, `lm-${offer.slice(-12)}`, JSON.stringify({ 'records.count': 50 }), newId()],
      );
      await c.query(
        `insert into platform.tenant_billing (tenant_id, trial_ends_at, trial_offer_id, updated_at)
         values ($1::uuid, now() + interval '10 days', $2::uuid, now())
         on conflict (tenant_id) do update
           set trial_ends_at = now() + interval '10 days', trial_offer_id = $2::uuid,
               updated_at = now()`,
        [t.tenantId, offer],
      );
    });
    try {
      expect((await platformApi().billing_state(t.tenantId)).state).toBe('trialing');
      const raw = await platformApi().tenant_runtime(t.tenantId);
      expect(measuresFor(raw?.limits ?? {})).toBe(false);
      const day = '2031-05-10';
      const now = () => new Date(`${day}T10:00:00Z`);
      expect(await measureLimits({ tenantId: t.tenantId }, { ...options, now })).toBe(true);
      expect(await usage(t.tenantId, day)).toEqual({ seats: 2, records: 1, storage_bytes: 25 });
    } finally {
      await withConn('migrator', 'platform', async (c) => {
        await c.query(
          `update platform.tenant_billing set trial_ends_at = null, trial_offer_id = null
            where tenant_id = $1::uuid`,
          [t.tenantId],
        );
        await c.query('delete from platform.trial_offers where id = $1::uuid', [offer]);
      });
    }
  });

  it('a storage.bytes quota alone makes it measure', async () => {
    await setOverride(plain.tenantId, { 'storage.bytes': 10_737_418_240 });
    const day = '2031-05-09';
    const now = () => new Date(`${day}T10:00:00Z`);
    expect(await measureLimits({ tenantId: plain.tenantId }, { ...options, now })).toBe(true);
    expect(await usage(plain.tenantId, day)).toEqual({ seats: 2, records: 2, storage_bytes: 25 });
  });
});
