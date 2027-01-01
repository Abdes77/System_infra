// The staff alarm `ads_pace_near` (autobuild/SPEC.md Q41.2213, step TADRS12a): what its rule opens
// and resolves from `platform.ads_pace`. Everything is the file's own: windows and evaluations in a
// year no other file uses, its own rule code for the alerts it stores (so that another file's run of
// the fleet's rules resolves none of them), its own alert address.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { ADS_APP_RATE } from '@erp/server';
import { readFakeInboxSince } from '@erp/server/adapters';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { ADS_PACE_NEAR_RULE, ADS_PACE_USED_SQL } from '../../src/fleet/ads-capacity-rules.ts';
import { ADS_WRONG_ACCOUNT_RULE } from '../../src/fleet/ads-rules.ts';
import { FLEET_RULES } from '../../src/fleet/alert-rules.ts';
import { type AlertRule, evaluateRules } from '../../src/fleet/alerts.ts';
import { alertText } from '../../src/fleet/text.ts';

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const YEAR = 5000 + (Number.parseInt(SUFFIX.slice(0, 6), 16) % 700);
const NOW = new Date(`${YEAR}-03-10T12:30:42.500Z`);
// The 50 full minutes before the minute of NOW: from 11:40:00 up to, and without, 12:30:00.
const FIRST = `${YEAR}-03-10T11:40:00Z`;
const LAST = `${YEAR}-03-10T12:29:59Z`;
const BEFORE = `${YEAR}-03-10T11:39:59Z`;
const PRESENT = `${YEAR}-03-10T12:30:00Z`;
const INSIDE = `${YEAR}-03-10T12:00:00Z`;
const MAIL = `ads-capacity-${SUFFIX}@example.test`;
const CODE = `ads_pace_near_${SUFFIX}`;

type Platform = keyof typeof ADS_APP_RATE;

const THRESHOLDS: readonly [Platform, number][] = [
  ['google', 15_360],
  ['tiktok', 15_360],
  ['meta', 38_400],
  ['microsoft', 9_600],
  ['linkedin', 9_600],
];

const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const plant = (platform: Platform, at: string, used: number, bucket = 'app') =>
  sql(
    `insert into platform.ads_pace (platform, bucket, window_start, used)
     values ($1, $2, $3::timestamptz, $4)
     on conflict (platform, bucket, window_start) do update set used = excluded.used`,
    [platform, bucket, at, used],
  );
const clearPace = () =>
  sql(
    `delete from platform.ads_pace
      where window_start >= $1::timestamptz and window_start < $2::timestamptz`,
    [`${YEAR}-01-01T00:00:00Z`, `${YEAR + 1}-01-01T00:00:00Z`],
  );
const conditions = () => ADS_PACE_NEAR_RULE.evaluate({ now: NOW });
const condition = (platform: Platform, percent: number, tenantRequests: number) => ({
  key: `ads_pace_near:${platform}`,
  subjectId: null,
  params: { platform, percent, tenantRequests },
});

beforeEach(async () => {
  await clearPace();
});

afterAll(async () => {
  await clearPace();
  await sql('delete from platform.alerts where rule = $1', [CODE]);
});

describe('ads_pace_near', () => {
  it('is a warning of the platform every 300 seconds, directly before ads_wrong_account', () => {
    expect(ADS_PACE_NEAR_RULE).toMatchObject({
      code: 'ads_pace_near',
      severity: 'warning',
      subjectKind: 'platform',
      everySeconds: 300,
    });
    expect(FLEET_RULES.indexOf(ADS_PACE_NEAR_RULE)).toBe(
      FLEET_RULES.indexOf(ADS_WRONG_ACCOUNT_RULE) - 1,
    );
    expect(THRESHOLDS.map(([p]) => p).sort()).toEqual(Object.keys(ADS_APP_RATE).sort());
  });

  it.each(THRESHOLDS)('%s: nothing below %i requests, an alert from there on', async (p, at) => {
    await plant(p, INSIDE, at - 1);
    expect(await conditions()).toEqual([]);
    await plant(p, INSIDE, at);
    expect(await conditions()).toEqual([condition(p, 64, at)]);
    await plant(p, INSIDE, at + 1);
    expect(await conditions()).toEqual([condition(p, 64, at + 1)]);
    // The percent is of our whole rate, rounded down.
    const whole = ADS_APP_RATE[p] * 3_000;
    await plant(p, INSIDE, whole - 1);
    expect(await conditions()).toEqual([condition(p, 99, whole - 1)]);
  });

  it('counts the 50 full minutes before the present one, and nothing outside them', async () => {
    await plant('google', BEFORE, 20_000);
    await plant('google', PRESENT, 20_000);
    expect(await conditions()).toEqual([]);
    await plant('google', FIRST, 15_000);
    await plant('google', LAST, 359);
    expect(await conditions()).toEqual([]);
    await plant('google', LAST, 360);
    expect(await conditions()).toEqual([condition('google', 64, 15_360)]);
  });

  it('counts the bucket app only, not another bucket and not a prefixed one', async () => {
    await plant('meta', INSIDE, 50_000, 'object:1');
    await plant('meta', INSIDE, 50_000, `${SUFFIX}:app`);
    expect(await conditions()).toEqual([]);
    await plant('meta', INSIDE, 38_400);
    expect(await conditions()).toEqual([condition('meta', 64, 38_400)]);
  });

  it('opens one alert for each platform with one mail each, and resolves them', async () => {
    // The rule under the file's own code, which its keys start with.
    const rule: AlertRule = {
      ...ADS_PACE_NEAR_RULE,
      code: CODE,
      evaluate: async (ctx) =>
        (await ADS_PACE_NEAR_RULE.evaluate(ctx)).map((found) => ({
          ...found,
          key: found.key.replace(ADS_PACE_NEAR_RULE.code, CODE),
        })),
    };
    const run = (now: Date) =>
      evaluateRules({ rules: [rule], now, deps: { env: { ALERT_EMAILS: MAIL } } });
    const open = () =>
      sql(
        `select key, severity, subject_id, params from platform.alerts
          where rule = $1 and resolved_at is null order by key`,
        [CODE],
      );
    await plant('linkedin', INSIDE, 9_600);
    const since = Date.now();

    expect(await run(NOW)).toEqual({ opened: 1, updated: 0, resolved: 0, emailed: 1 });
    expect(await readFakeInboxSince(MAIL, since)).toHaveLength(1);
    // Still true at the next look: no second mail.
    expect(await run(NOW)).toMatchObject({ updated: 1, emailed: 0 });
    expect(await readFakeInboxSince(MAIL, since)).toHaveLength(1);

    await plant('microsoft', INSIDE, 12_000);
    expect(await run(NOW)).toMatchObject({ opened: 1, updated: 1, emailed: 1 });
    expect(await open()).toEqual([
      {
        key: `${CODE}:linkedin`,
        severity: 'warning',
        subject_id: null,
        params: { platform: 'linkedin', percent: 64, tenantRequests: 9_600 },
      },
      {
        key: `${CODE}:microsoft`,
        severity: 'warning',
        subject_id: null,
        params: { platform: 'microsoft', percent: 80, tenantRequests: 12_000 },
      },
    ]);

    // An hour later the windows lie behind the 50 minutes.
    expect(await run(new Date(NOW.getTime() + 60 * 60_000))).toMatchObject({ resolved: 2 });
    expect(await open()).toEqual([]);
  });

  it('has a text with every placeholder filled that says whose limit it is', () => {
    const { title, body } = alertText('ads_pace_near', {
      platform: 'meta',
      percent: 71,
      tenantRequests: 42_600,
    });
    expect(`${title} ${body}`).not.toMatch(/\{\{/);
    for (const part of ['meta', '71 %', '42600', '64 %', 'our own', 'ADS_APP_RATE', 'commit']) {
      expect(`${title} ${body}`).toContain(part);
    }
    // Not 80 % of what is left beside the reserve: at 8 requests a second the reserve is 1, not 1.6.
    expect(body).not.toContain('80 %');
  });

  it('reads by the primary key', async () => {
    await withConn('admin', 'platform', async (c) => {
      await c.query('begin');
      try {
        // The table is small here, so that a scan of all of it would look cheaper.
        await c.query('set local enable_seqscan = off');
        const plan = JSON.stringify(
          await c.query(`explain (format json) ${ADS_PACE_USED_SQL}`, [
            Object.keys(ADS_APP_RATE),
            FIRST,
            PRESENT,
          ]),
        );
        expect(plan).toContain('ads_pace_pkey');
        expect(plan).not.toContain('ads_pace_window_idx');
        expect(plan).not.toContain('Seq Scan');
        // The three columns of the key bound the scan, none of them is only filtered.
        expect(plan).toMatch(/"Index Cond":"[^"]*platform[^"]*bucket[^"]*window_start/);
      } finally {
        await c.query('rollback');
      }
    });
  });
});
