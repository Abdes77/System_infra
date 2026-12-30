// TADSS05d (Q41.1183): the closed list of alarms of `platform.ads_alarms` after platform migration 4177. Two
// lists live in one check: ours under the six platforms and `all`, that of prepaid money (TADY) under
// `stripe`. The database is asked through `ads_alarm_note` as erp_client; and because a later migration
// that writes the check anew from an older text would take codes away, the last text of the files is read
// too. The function itself: ads-pace.test.ts.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADS_ALARM_CODES, ADS_PLATFORM_KEYS, type AdsAlarmCode } from '../src/ads-lists.ts';
import type { AdsFundsAlarmCode } from '../src/contract.ts';
import { defaultMigrationsDir } from '../src/migrate.ts';
import { platformApi } from '../src/platform-api.ts';
import { createTestTenant, purgeTenant, withConn } from '../src/testing.ts';

const CHECK = '23514';
const FUNDS = {
  invoice_mismatch: true,
  paid_without_money: true,
  refund_failed: true,
  dispute: true,
  fee_missing: true,
  share_open: true,
} satisfies Record<AdsFundsAlarmCode, true>;
const FUNDS_CODES = Object.keys(FUNDS);
const OURS = [...ADS_PLATFORM_KEYS, 'all'];

/** Q41.1183 and the brief of TADSS05d, written out: the constant must not lose one unseen. */
const ASKED = `wrong_account our_mistake created_twice gave_up pause_failed breaker over_limit
  changed_outside ceiling exposure billing policy lost_access feature_off_running cap_failed too_large
  place_unclear rule_note rule_last_ad brief_incomplete plan_invalid plan_waiting budget_unreadable
  change_stuck scope_lost leads_unbound leads_waiting leads_behind leads_no_access leads_maybe_lost
  lead_missing lead_unreadable lead_foreign account_malformed booking_late refund_left fees_unread`;

const sorted = (all: readonly string[]) => [...all].sort();

let tenantId: string;
beforeAll(async () => {
  ({ tenantId } = await createTestTenant());
});
afterAll(() => purgeTenant(tenantId));

const note = (platform: string, code: string) =>
  platformApi().ads_alarm_note(platform as 'all', tenantId, code as AdsAlarmCode);
const refusal = (platform: string, code: string) =>
  note(platform, code).then(
    () => 'accepted',
    (error: { code?: unknown }) => String(error.code),
  );
const rows = () =>
  withConn('migrator', 'platform', (c) =>
    c.query<{ platform: string; code: string; count: number }>(
      'select platform, code, count from platform.ads_alarms where tenant_id = $1::uuid',
      [tenantId],
    ),
  );

describe('the list in the database', () => {
  it('is ADS_ALARM_CODES, which holds every code that was asked for and none twice', () => {
    expect(sorted(ADS_ALARM_CODES)).toEqual(sorted(ASKED.split(/\s+/)));
    expect(ADS_ALARM_CODES.filter((code) => FUNDS_CODES.includes(code))).toEqual([]);
  });

  it('takes each code under its own platforms and counts a second one of the day', async () => {
    const pairs = [
      ...ADS_ALARM_CODES.map((code, n) => [OURS[n % OURS.length] as string, code] as const),
      ...ADS_ALARM_CODES.map((code) => ['all', code] as const),
      ...FUNDS_CODES.map((code) => ['stripe', code] as const),
    ];
    // Each platform has a code of ours, so each is taken.
    expect(new Set(pairs.map(([platform]) => platform))).toEqual(new Set([...OURS, 'stripe']));
    const expected = new Map<string, number>();
    for (const [platform, code] of pairs) {
      await note(platform, code);
      const key = `${platform} ${code}`;
      expected.set(key, (expected.get(key) ?? 0) + 1);
    }
    await note('meta', 'pause_failed');
    await note('meta', 'pause_failed');
    expected.set('meta pause_failed', (expected.get('meta pause_failed') ?? 0) + 2);
    const found = new Map((await rows()).map((r) => [`${r.platform} ${r.code}`, Number(r.count)]));
    expect(found).toEqual(expected);
    expect(found.get('meta pause_failed')).toBeGreaterThanOrEqual(2);
  });

  it('refuses each code under the platforms of the other list, and what is on neither', async () => {
    const before = await rows();
    expect(await refusal('meta', 'refund_failed')).toBe(CHECK);
    expect(await refusal('stripe', 'pause_failed')).toBe(CHECK);
    for (const code of ADS_ALARM_CODES) expect(await refusal('stripe', code), code).toBe(CHECK);
    for (const code of FUNDS_CODES) expect(await refusal('all', code), code).toBe(CHECK);
    for (const code of ['other', '', 'WRONG_ACCOUNT']) {
      for (const platform of ['google', 'all', 'stripe']) {
        expect(await refusal(platform, code)).toBe(CHECK);
      }
    }
    for (const platform of ['pinterest', '', '*']) {
      expect(await refusal(platform, 'gave_up')).toBe(CHECK);
    }
    expect(await rows()).toEqual(before);
  });

  it('has both checks under their names, validated, and no other on platform or code', async () => {
    const found = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select conname as name, convalidated as validated from pg_constraint
          where conrelid = 'platform.ads_alarms'::regclass and contype = 'c' order by conname`,
      ),
    );
    expect(found).toEqual(
      ['ads_alarms_code_check', 'ads_alarms_count_check', 'ads_alarms_platform_check'].map(
        (name) => ({ name, validated: true }),
      ),
    );
  });
});

// ---------- the last text of the files ----------

interface Migration {
  name: string;
  text: string;
}
const DIR = join(defaultMigrationsDir, 'platform');
/** In the order in which `migrate` applies them. */
const files = (): Migration[] =>
  readdirSync(DIR)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => ({ name, text: readFileSync(join(DIR, name), 'utf8') }));

const ADDS = /^\s*alter\s+table\s+(?:only\s+)?platform\.ads_alarms\s+[^;]*\bcheck\s*\(/i;
const namesIn = (text: string) =>
  [...text.matchAll(/'([^']*)'/g)].map(([, name]) => name as string);

/** What the last `alter table … check` on the platform and on the code allows. */
function lastChecks(migrations: readonly Migration[]) {
  let platforms: string[] = [];
  let funds: string[] = [];
  let ours: string[] = [];
  for (const { text } of migrations) {
    const statements = text.replace(/--.*$/gm, '').split(';');
    for (const statement of statements.filter((one) => ADDS.test(one))) {
      const check = statement.slice(statement.search(/\bcheck\s*\(/i));
      if (/\bcode\b/i.test(check)) {
        // Without the two branches every name counts as ours, and `stripe` with nothing of its own.
        const [first = '', second] = check.split(/\belse\b/i);
        funds = second === undefined ? [] : namesIn(first).filter((name) => name !== 'stripe');
        ours = namesIn(second ?? first);
      } else if (/\bplatform\b/i.test(check)) platforms = namesIn(check);
    }
  }
  return { platforms: sorted(platforms), funds: sorted(funds), ours: sorted(ours) };
}

describe('the last text of the migrations', () => {
  const BOTH = {
    platforms: sorted([...OURS, 'stripe']),
    funds: sorted(FUNDS_CODES),
    ours: sorted(ADS_ALARM_CODES),
  };

  it('holds both lists', () => {
    expect(lastChecks(files())).toEqual(BOTH);
  });

  it('a later file that starts from an older text is found', () => {
    const all = files();
    const old = all.find(({ name }) => name.startsWith('4173_')) as Migration;
    const planted = lastChecks([...all, { ...old, name: '9999_planted.sql' }]);
    expect(planted).toEqual({
      platforms: sorted([...ADS_PLATFORM_KEYS, 'stripe']),
      funds: BOTH.funds,
      ours: ['wrong_account'],
    });
    // One that forgets the codes of the money, in one line.
    const text = `alter table platform.ads_alarms add constraint x check (code in ('wrong_account'));`;
    expect(lastChecks([...all, { name: '9999_planted.sql', text }])).toEqual({
      ...BOTH,
      funds: [],
      ours: ['wrong_account'],
    });
  });
});
