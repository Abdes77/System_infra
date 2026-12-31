// A trial on an offer the staff API saved before TUI08S06's repair, with its limits as one JSON string:
// the offer's defaults against abuse of a trial (outside mail, AI tokens, storage, calls by key) hold
// in it, as every reader of the server takes them, before migration 5984 (the reader mends the
// string and logs it) and after it (nothing is logged). The rows hold what
// that code left (a string; packages/db/src/json-types.ts), and `billing_state` reads them.
import { readFileSync } from 'node:fs';
import { fairUseOf } from '@erp/config';
import { authDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { emailLimit } from '../../src/email/limits.ts';
import { quotaLimit } from '../../src/limits/quota.ts';
import { tenantAllowance } from '../../src/middleware/allowance.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';

type Limits = Readonly<Record<string, number>>;

/** What the server makes of each default: without a trial, and in one. */
const DEFAULTS: [string, (limits: Limits) => number | null, number | null, number][] = [
  ['email.external', (l) => emailLimit(l, 'email.external'), Number.POSITIVE_INFINITY, 0],
  ['ai.tokens_month', (l) => quotaLimit(l, 'ai.tokens_month'), null, 200_000],
  ['storage.bytes', (l) => quotaLimit(l, 'storage.bytes'), null, 1_073_741_824],
  ['rate.key', (l) => fairUseOf(l).rateKey, 300, 60],
];
/** What staff had typed: nothing at all, or a limit that is no default. */
const TYPED: Record<string, number>[] = [{}, { 'records.count': 7 }];

const REPAIR = readFileSync(
  new URL('../../../db/migrations/platform/5984_trial_limits_repair.sql', import.meta.url),
  'utf8',
)
  .replace(/^--.*$/gm, '')
  .split(';')
  .find((text) => text.includes('update platform.trial_offers'));

const sql = (text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

describe.each(TYPED)('a trial on an offer of the old code with the limits %j', (typed) => {
  const offer = newId();
  let tenantId = '';
  let faults = 0;

  /** The limits as mail and jobs read them and as the request path does, which must agree. */
  async function limitsNow(): Promise<Limits> {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const runtime = await platformApi().tenant_runtime(tenantId);
      if (!runtime) throw new Error('no such tenant');
      const { limits } = await tenantAllowance(tenantId, runtime);
      const request = (await runtimeReader().get(tenantId))?.limits ?? {};
      for (const [key, read] of DEFAULTS) expect(read(request), key).toBe(read(limits));
      faults = log.mock.calls.filter((c) => String(c[0]).startsWith('platform.not_a_map')).length;
      return limits;
    } finally {
      log.mockRestore();
    }
  }
  const taken = (limits: Limits) => DEFAULTS.map(([key, read]) => [key, read(limits)]);
  const inTrial = DEFAULTS.map(([key, , , trial]) => [key, trial]);

  beforeAll(async () => {
    ({ tenantId } = await createTestTenant());
    // What `trials.offers.save` left before the repair: the JSON as one string.
    await authDb('admin').query(
      `insert into platform.trial_offers (id, scope, code, plan_key, days, card_required, created_by,
         limits)
       values ($1::uuid, 'campaign', $2, 'standard', 14, false, $1::uuid, to_jsonb($3::text))`,
      [offer, `old-${offer.slice(-12)}`, JSON.stringify(typed)],
    );
  });
  afterAll(async () => {
    await sql(
      `update platform.tenant_billing set trial_ends_at = null, trial_offer_id = null
        where trial_offer_id = $1::uuid`,
      [offer],
    );
    await sql('delete from platform.trial_offers where id = $1::uuid', [offer]);
  });

  it('holds each default, before migration 5984 and after it', async () => {
    // Without the trial none of them is there: what a trial lost with the string.
    expect(taken(await limitsNow())).toEqual(DEFAULTS.map(([key, , without]) => [key, without]));
    await sql(
      `insert into platform.tenant_billing (tenant_id, trial_ends_at, trial_offer_id, updated_at)
       values ($1::uuid, now() + interval '10 days', $2::uuid, now())
       on conflict (tenant_id) do update
         set trial_ends_at = excluded.trial_ends_at, trial_offer_id = excluded.trial_offer_id`,
      [tenantId, offer],
    );
    const stored = async () => (await platformApi().billing_state(tenantId)).trialLimits;

    expect(await stored()).toBe(JSON.stringify(typed));
    const before = await limitsNow();
    expect(taken(before)).toEqual(inTrial);
    expect(before).toMatchObject(typed);
    expect(faults).toBeGreaterThan(0);

    // The migration's statement for the offers, on this row only: other files use the table too.
    await sql(`${REPAIR} and id = $1::uuid`, [offer]);
    expect(await stored()).toEqual({
      'email.external': 0,
      'ai.tokens_month': 200_000,
      'storage.bytes': 1_073_741_824,
      'rate.key': 60,
      ...typed,
    });
    const after = await limitsNow();
    expect(taken(after)).toEqual(inTrial);
    expect(after).toEqual(before);
    expect(faults).toBe(0);
  });
});
