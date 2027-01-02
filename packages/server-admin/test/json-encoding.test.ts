// The staff side of the one JSON encoding (packages/db/src/json-types.ts): what the staff store's
// connection stores, what `plans.save` and `trials.offers.save` store now, and that a row as
// servers before it left it (the document as a JSON string) is still read by staff and by the
// client's platform functions. Both forms stand in a hosted database until the rows are repaired
// (migration 5984 of track TUI08).
import { TRIAL_DEFAULTS } from '@erp/config';
import { authDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cellsOf, createJsonTable, expectedCells } from '../../db/test/json-table.ts';
import {
  createScratch,
  dropScratch,
  envFor,
  SCRATCH_TIMEOUT_MS,
} from '../../db/test/registry/scratch.ts';
import { applyTrial } from '../../server/src/middleware/allowance.ts';
import { storeConn } from '../src/config/store-conn.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../src/testing.ts';
import { removeTestRows } from './plans/support.ts';
import { newTenant, removeOffers, sql, testKey } from './trials/support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

describe('the staff store’s connection', () => {
  let db = '';
  beforeAll(async () => {
    db = await createScratch('erp_ts6a_jsonstaff_');
    await createJsonTable(db);
    for (const [key, value] of Object.entries(envFor(db))) {
      if (key.endsWith('URL')) vi.stubEnv(key, value);
    }
  }, SCRATCH_TIMEOUT_MS);
  afterAll(() => {
    vi.unstubAllEnvs();
    dropScratch(db);
  }, SCRATCH_TIMEOUT_MS);

  it('stores what every connection stores; its jsonb cast travels as text', async () => {
    const cells = await cellsOf((fn) => authDb('admin').transaction((tx) => fn(storeConn(tx))));
    expect(cells).toEqual(expectedCells(['$n::jsonb', '$n::text::jsonb']));
  });
});

describe('plans and trial offers, saved now and saved before', () => {
  const staff = staffApp();
  const plans: string[] = [];
  const offers: string[] = [];
  let owner: StaffTestSession;
  beforeAll(async () => {
    owner = await signInStaff('owner');
  });
  afterAll(async () => {
    await removeOffers(offers);
    await removeTestRows(plans, []);
  });

  const call = async <T>(name: string, input: unknown): Promise<T> => {
    const res = await staff.call(name, input, owner.cookie);
    expect(res.status, `${name} ${JSON.stringify(res.data)}`).toBe(200);
    return res.data as T;
  };
  const DESCRIPTION = { en: 'Words, "quoted"', sv: 'Ord på svenska' };
  const savePlan = async (key = testKey('json')) => {
    plans.push(key);
    await call('plans.save', {
      key,
      name: 'JSON plan',
      description: DESCRIPTION,
      status: 'active',
      public: true,
      sort: 900,
      seatMin: 1,
      seatMax: null,
      billingPolicy: null,
    });
    return key;
  };
  const planType = async (key: string) =>
    (
      await sql('select jsonb_typeof(description) as t from platform.plans where key = $1', [key])
    )[0]?.t;
  const offerType = async (id: string) =>
    (
      await sql('select jsonb_typeof(limits) as t from platform.trial_offers where id = $1::uuid', [
        id,
      ])
    )[0]?.t;
  /** What staff and the client's `billing.plans` read of the plan's description. */
  const readPlan = async (key: string) => {
    const one = await call<{ description: unknown }>('plans.get', { key });
    const { plans: all } = await call<{ plans: { key: string; description: unknown }[] }>(
      'plans.list',
      {},
    );
    const shown = await platformApi('client').plans_public();
    return [
      one.description,
      all.find((p) => p.key === key)?.description,
      shown.find((p) => p.key === key)?.description,
    ];
  };

  it('plans.save stores an object; an old row reads the same and a save turns it into an object', async () => {
    const key = await savePlan();
    expect(await planType(key)).toBe('object');
    expect(await readPlan(key)).toEqual([DESCRIPTION, DESCRIPTION, DESCRIPTION]);

    // As a server before the change stored it.
    await sql('update platform.plans set description = to_jsonb($2::text) where key = $1', [
      key,
      JSON.stringify(DESCRIPTION),
    ]);
    expect(await planType(key)).toBe('string');
    expect(await readPlan(key)).toEqual([DESCRIPTION, DESCRIPTION, DESCRIPTION]);

    await savePlan(key);
    expect(await planType(key)).toBe('object');
  });

  it('trials.offers.save stores an object, made and changed; an old row holds its limits in a trial', async () => {
    const planKey = await savePlan();
    const LIMITS = { 'email.external': 5, 'rate.key': 9 };
    // Every offer holds the defaults against abuse that staff did not set (track TUI08).
    const HELD = { ...TRIAL_DEFAULTS.limits, ...LIMITS };
    const input = {
      scope: 'campaign',
      code: testKey('json'),
      planKey,
      days: 14,
      cardRequired: false,
      limits: { 'rate.key': 1 },
    };
    const { id } = await call<{ id: string }>('trials.offers.save', input);
    offers.push(id);
    expect(await offerType(id)).toBe('object');
    const changed = await call<{ id: string }>('trials.offers.save', {
      ...input,
      id,
      limits: LIMITS,
    });
    expect(await offerType(changed.id)).toBe('object');

    const tenantId = await newTenant('js');
    const putOn = (offerId: string) =>
      sql(
        `insert into platform.tenant_billing (tenant_id, trial_ends_at, trial_offer_id)
         values ($1::uuid, now() + interval '9 days', $2::uuid)
         on conflict (tenant_id) do update
            set trial_ends_at = excluded.trial_ends_at, trial_offer_id = excluded.trial_offer_id`,
        [tenantId, offerId],
      );
    const read = async (offerId: string) => {
      const { offers: all } = await call<{ offers: { id: string; limits: unknown }[] }>(
        'trials.offers.list',
        { planKey },
      );
      const state = await platformApi('client').billing_state(tenantId);
      // What the trial holds: `applyTrial` mends an old row's string and adds the missing defaults.
      const held = applyTrial({ features: [], limits: {} }, state).limits;
      return [all.find((o) => o.id === offerId)?.limits, state.state, held];
    };
    try {
      await putOn(changed.id);
      expect(await read(changed.id)).toEqual([HELD, 'trialing', HELD]);
      // As a server before the change stored it: no row of today is made so (4202).
      const [old, code] = [newId(), testKey('json')];
      offers.push(old);
      await sql(
        `insert into platform.trial_offers
           (id, scope, code, plan_key, days, card_required, limits, created_by)
         values ($1::uuid, 'campaign', $2, $3, 14, false, to_jsonb($4::text), $1::uuid)`,
        [old, code, planKey, JSON.stringify(LIMITS)],
      );
      await putOn(old);
      expect(await offerType(old)).toBe('string');
      expect(await read(old)).toEqual([HELD, 'trialing', HELD]);
      // An edit that leaves the limits out keeps the row's own form, and a version made of it has
      // the same limits as an object.
      const { limits: _, ...rest } = { ...input, code };
      expect(await call('trials.offers.save', { ...rest, id: old })).toMatchObject({ id: old });
      expect(await offerType(old)).toBe('string');
      const next = await call<{ id: string }>('trials.offers.save', { ...rest, id: old, days: 15 });
      expect(await offerType(next.id)).toBe('object');
      expect(await read(next.id)).toEqual([HELD, 'trialing', HELD]);
      expect(await read(old)).toEqual([HELD, 'trialing', HELD]);
    } finally {
      await sql(
        'update platform.tenant_billing set trial_offer_id = null where tenant_id = $1::uuid',
        [tenantId],
      );
    }
  });

  it('the form `$n::text::jsonb` (track TUI08) stores the same object in both columns', async () => {
    const [key, id] = [testKey('json'), newId()];
    plans.push(key);
    offers.push(id);
    await authDb('admin').transaction(async (tx) => {
      await tx.query(
        'insert into platform.plans (key, name, description) values ($1, $1, $2::text::jsonb)',
        [key, JSON.stringify(DESCRIPTION)],
      );
      await tx.query(
        `insert into platform.trial_offers
                (id, scope, code, plan_key, days, card_required, limits, created_by)
         values ($1::uuid, 'campaign', $2, $2, 14, false, $3::text::jsonb, $1::uuid)`,
        [id, key, JSON.stringify({ seats: 3 })],
      );
    });
    expect([await planType(key), await offerType(id)]).toEqual(['object', 'object']);
  });
});
