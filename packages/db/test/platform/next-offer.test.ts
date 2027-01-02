// Migration platform/4203 (TOF1S09b): which offer a company can go on with (`tenant_next_offer`), and how it
// came to its present one (`tenant_offer_change`). The first is held to `tenant_take_offer`: in every case
// here both are asked, and the one names a version exactly when the other gives it. The calls run as
// `erp_client` through `platformApi()`. The database is this file's own, as that of offer-versions.test.ts.
import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { platformApi } from '../../src/index.ts';
import { newTenantId as uuid, withConn } from '../../src/testing.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from '../dated/scratch.ts';

const dbs = scratchDatabases('erp_nextoffer_');
let db: ScratchDb;
const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c: SqlRunner) => c.query(text, params), db.env);
const api = () => platformApi('client', db.env);

const PLAN = 'nxo_present';
const NEXT_PLAN = 'nxo_next';
const DAY = 86_400_000;
const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');

interface Version {
  days?: number | null;
  card?: boolean;
  scope?: 'campaign' | 'prospect';
  status?: 'draft' | 'active' | 'ended';
  nextFamily?: string;
  perPerson?: number;
  /** More columns, as they are stored. */
  more?: Record<string, unknown>;
}
/** One version, a card-less campaign of 20 days unless said otherwise; answers its id. */
async function version(plan: string, v: Version = {}): Promise<string> {
  const id = uuid();
  const row = {
    id,
    scope: v.scope ?? 'campaign',
    code: v.scope === 'prospect' ? null : `nxo-${id.slice(-12)}`,
    email: v.scope === 'prospect' ? `nxo.${id.slice(-12)}@example.test` : null,
    plan_key: plan,
    days: v.days === undefined ? 20 : v.days,
    card_required: v.card ?? false,
    status: v.status ?? 'active',
    next_family: v.nextFamily ?? null,
    per_person: v.perPerson ?? 1,
    created_by: id,
    ...v.more,
  };
  const columns = Object.keys(row).join(', ');
  await sql(
    `insert into platform.trial_offers (${columns})
     select ${columns} from jsonb_populate_record(null::platform.trial_offers, $1::text::jsonb)`,
    [JSON.stringify(row)],
  );
  return id;
}

interface Company {
  /** Whose it is; a hash stands in the uses. */
  person?: string;
  /** Days from now the offer ends; negative is past. Default 10; null for an offer without an end. */
  ends?: number | null;
  more?: string;
}
/** A company on the version, as a signup leaves it. */
async function company(offer: string | null, c: Company = {}): Promise<string> {
  const id = uuid();
  const key = `nxo${id.replaceAll('-', '').slice(-14)}`;
  await sql(
    `insert into platform.tenants (id, name, subdomain, plan_key, status, database_id)
     values ($1::uuid, 'NXO', $2, $3, 'active', 'main')`,
    [id, key, PLAN],
  );
  const ends = c.ends === undefined ? 10 : c.ends;
  await sql(
    `insert into platform.tenant_billing (tenant_id, trial_offer_id, trial_ends_at, updated_at)
     values ($1::uuid, $2::uuid, $3::timestamptz, now())
     on conflict (tenant_id) do update
       set trial_offer_id = excluded.trial_offer_id, trial_ends_at = excluded.trial_ends_at`,
    [id, offer, ends === null ? null : new Date(Date.now() + ends * DAY)],
  );
  if (offer) {
    await sql(
      `insert into platform.trial_uses (id, offer_id, email_hash, card_required, tenant_id, no_end, created_at)
       values (gen_random_uuid(), $1::uuid, $2, false, $3::uuid, $4, now() - interval '5 days')`,
      [offer, sha256(c.person ?? id), id, ends === null],
    );
  }
  return id;
}

const taking = (tenantId: string, versionId: string): Promise<unknown> =>
  api()
    .tenant_take_offer(tenantId, versionId)
    .catch((error: unknown) => (error as { code?: unknown }).code);

/** Both functions say no: the one names nothing, the other refuses with `code`. */
async function neither(tenantId: string, versionId: string, code: string): Promise<void> {
  expect((await api().tenant_next_offer(tenantId))?.id, code).not.toBe(versionId);
  expect(await taking(tenantId, versionId), code).toBe(code);
}
/** Both say yes, and afterwards there is nothing more to take. */
async function both(tenantId: string, versionId: string): Promise<void> {
  expect((await api().tenant_next_offer(tenantId))?.id).toBe(versionId);
  expect(await taking(tenantId, versionId)).toMatchObject({ taken: true, offerId: versionId });
  expect((await api().tenant_next_offer(tenantId))?.id ?? null).not.toBe(versionId);
}

beforeAll(async () => {
  db = await dbs.createMigrated();
  await sql(
    `insert into platform.features (key) values ('core'), ('nxo.a'), ('nxo.b'), ('nxo.c')
     on conflict do nothing`,
  );
  await sql(
    `insert into platform.plans (key, name, limits)
     values ($1, 'Present', '{"seats":9}'), ($2, 'Next', '{"seats":4,"records.count":70}')`,
    [PLAN, NEXT_PLAN],
  );
  await sql(
    `insert into platform.plan_features (plan_key, feature_key)
     values ($1, 'core'), ($2, 'core'), ($2, 'nxo.a'), ($2, 'nxo.b')`,
    [PLAN, NEXT_PLAN],
  );
}, SCRATCH_TIMEOUT_MS);

describe('tenant_next_offer', () => {
  it('tells the version, what it leaves out, and what its plan gives this company', async () => {
    const next = await version(NEXT_PLAN, {
      days: null,
      more: {
        title: { en: 'Small' },
        description: { en: 'Goes on' },
        features_off: ['nxo.b'],
        limits: { seats: 2 },
        record_types: ['contact'],
      },
    });
    const tenantId = await company(await version(PLAN, { nextFamily: next }));
    await sql(
      `insert into platform.tenant_overrides (tenant_id, features, limits)
       values ($1::uuid, '{"nxo.a":false,"nxo.c":true}', '{"records.count":80}')`,
      [tenantId],
    );
    expect(await api().tenant_next_offer(tenantId)).toEqual({
      id: next,
      planKey: NEXT_PLAN,
      title: { en: 'Small' },
      description: { en: 'Goes on' },
      days: null,
      recordTypes: ['contact'],
      featuresOff: ['nxo.b'],
      limits: { seats: 2 },
      features: ['core', 'nxo.b', 'nxo.c'],
      planLimits: { seats: 4, 'records.count': 80 },
    });
    await both(tenantId, next);
    // What was told is what the company has: the same features and limits, before the offer is laid over them.
    const runtime = await api().tenant_runtime(tenantId);
    expect(runtime?.features).toEqual(['core', 'nxo.b', 'nxo.c']);
    expect(runtime?.limits).toEqual({ seats: 4, 'records.count': 80 });
  });

  it.each([
    ['an offer that runs', {}, 10],
    ['the read-only time after one', {}, -1],
    ['an offer without an end', { days: null }, null],
  ])('can be taken from %s', async (_name, present, ends) => {
    for (const days of [null, 30]) {
      const next = await version(NEXT_PLAN, { days });
      await both(
        await company(await version(PLAN, { ...present, nextFamily: next }), { ends }),
        next,
      );
    }
  });

  it('is none while the company is in no such time', async () => {
    const next = await version(NEXT_PLAN, { days: null });
    const present = await version(PLAN, { nextFamily: next });
    const closed = await company(present);
    await sql(`update platform.tenants set status = 'closed', closed_at = now() where id = $1`, [
      closed,
    ]);
    await neither(closed, next, 'NOT_OPEN');
    await neither(await company(present, { ends: -400 }), next, 'NOT_OPEN');
    const owes = await company(present, { ends: -1 });
    await sql(
      `update platform.tenant_billing set past_due_since = now() - interval '1 day' where tenant_id = $1`,
      [owes],
    );
    await neither(owes, next, 'NOT_OPEN');
    await expect(api().tenant_next_offer(uuid())).rejects.toMatchObject({
      code: 'TENANT_NOT_FOUND',
    });
  });

  it.each([
    ['active', 'HAS_SUBSCRIPTION'],
    // Over, and no day is known: what its plan names is for after the end (migration 6190, offer-after-plan.test.ts).
    ['canceled', 'NOT_ENDED'],
    ['unpaid', 'NOT_ENDED'],
    ['incomplete', null],
    ['paused', null],
  ])('with a subscription that is %s: refused %s', async (status, refused) => {
    const next = await version(NEXT_PLAN, { days: null });
    const tenantId = await company(await version(PLAN, { nextFamily: next }));
    await sql(
      `insert into auth.organization (id, name, slug, created_at)
       values ($1::uuid, 'NXO', $1::text, now())`,
      [tenantId],
    );
    await sql(
      `insert into auth.subscription (id, plan, reference_id, status, stripe_subscription_id)
       values ($1::uuid, $2, $3::uuid, $4, $5)`,
      [uuid(), PLAN, tenantId, status, `sub_nxo_${uuid()}`],
    );
    if (refused) await neither(tenantId, next, refused);
    else await both(tenantId, next);
  });

  it('is none when none is named, or none that is given without a card', async () => {
    const next = await version(NEXT_PLAN, { days: null });
    await neither(await company(await version(PLAN)), next, 'NO_OFFER');
    const unnamed = await company(await version(PLAN, { nextFamily: next }));
    await sql('update platform.trial_uses set tenant_id = null where tenant_id = $1', [unnamed]);
    await neither(unnamed, next, 'NO_OFFER');
    const card = await version(NEXT_PLAN, { card: true });
    const beforeCard = await company(await version(PLAN, { nextFamily: card }));
    await neither(beforeCard, card, 'OFFER_NEEDS_CARD');
  });

  it('is none while the offer is not given to anybody', async () => {
    const draft = await version(NEXT_PLAN, { days: null, status: 'draft' });
    await neither(
      await company(await version(PLAN, { nextFamily: draft })),
      draft,
      'OFFER_CHANGED',
    );
    const next = await version(NEXT_PLAN, { days: null });
    const tenantId = await company(await version(PLAN, { nextFamily: next }));
    for (const [gone, back] of [
      [`status = 'ended'`, `status = 'active'`],
      [`valid_until = now() - interval '1 second'`, 'valid_until = null'],
      ['uses = 2, max_uses = 2', 'uses = 0, max_uses = null'],
    ]) {
      await sql(`update platform.trial_offers set ${gone} where id = $1`, [next]);
      await neither(tenantId, next, 'OFFER_CHANGED');
      await sql(`update platform.trial_offers set ${back} where id = $1`, [next]);
    }
    await sql(`update platform.plans set status = 'retired' where key = $1`, [NEXT_PLAN]);
    await neither(tenantId, next, 'OFFER_CHANGED');
    await sql(`update platform.plans set status = 'active' where key = $1`, [NEXT_PLAN]);
    await both(tenantId, next);
  });

  it('is none for a person who has as many of them as one may have', async () => {
    const next = await version(NEXT_PLAN, { days: null });
    const present = await version(PLAN, { nextFamily: next });
    const person = uuid();
    const other = await company(next, { person, ends: null });
    const tenantId = await company(present, { person });
    await neither(tenantId, next, 'ALREADY_USED');
    await sql(`update platform.tenants set status = 'closed', closed_at = now() where id = $1`, [
      other,
    ]);
    await both(tenantId, next);

    const withEnd = await version(NEXT_PLAN, { days: 30 });
    const again = uuid();
    await company(await version(PLAN, { scope: 'prospect' }), { person: again });
    const second = await company(await version(PLAN, { nextFamily: withEnd }), { person: again });
    await neither(second, withEnd, 'ALREADY_USED');
  });
});

describe('tenant_offer_change', () => {
  it('is null for the offer of the signup, then names both versions, the same each time', async () => {
    const third = await version(NEXT_PLAN, { days: null });
    const second = await version(NEXT_PLAN, { days: null, nextFamily: third });
    const first = await version(PLAN, { nextFamily: second });
    const tenantId = await company(first);
    expect(await api().tenant_offer_change(tenantId)).toBeNull();
    expect(await api().tenant_offer_change(uuid())).toBeNull();
    await both(tenantId, second);
    const change = await api().tenant_offer_change(tenantId);
    expect(change).toEqual({
      offerId: second,
      planKey: NEXT_PLAN,
      at: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
      beforeOfferId: first,
      beforePlanKey: PLAN,
    });
    await taking(tenantId, second);
    expect(await api().tenant_offer_change(tenantId)).toEqual(change);
    await both(tenantId, third);
    expect(await api().tenant_offer_change(tenantId)).toMatchObject({
      offerId: third,
      beforeOfferId: second,
    });
  });
});

describe('tenant_present_offer', () => {
  it('says what the offer in force is called, and null while none is', async () => {
    const title = { en: 'Here' };
    const running = await version(PLAN, { more: { title, record_types: ['task'] } });
    const tenantId = await company(running);
    expect(await api().tenant_present_offer(tenantId)).toEqual({
      title,
      description: null,
      days: 20,
      recordTypes: ['task'],
    });
    const endless = await version(PLAN, { days: null });
    expect(await api().tenant_present_offer(await company(endless, { ends: null }))).toEqual({
      title: null,
      description: null,
      days: null,
      recordTypes: null,
    });
    expect(await api().tenant_present_offer(await company(running, { ends: -1 }))).toBeNull();
    expect(await api().tenant_present_offer(await company(null, { ends: null }))).toBeNull();
  });
});
