// The staff alarm `ads_wrong_account` (autobuild/SPEC.md Q41.409, TADHS13 and TPO1S02): what its rule
// opens and resolves from `platform.ads_alarms`. Everything is the file's own: two tenants, every
// evaluation restricted to them, days of a year no other file uses, its own alert address.
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { readFakeInboxSince } from '@erp/server/adapters';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ADS_WRONG_ACCOUNT_RULE } from '../../src/fleet/ads-rules.ts';
import { FLEET_RULES } from '../../src/fleet/alert-rules.ts';
import { evaluateRules } from '../../src/fleet/alerts.ts';
import { alertText } from '../../src/fleet/text.ts';

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const YEAR = 3000 + (Number.parseInt(SUFFIX.slice(0, 6), 16) % 700);
// Shortly after midnight: "today" and "yesterday" are days of UTC.
const NOW = new Date(`${YEAR}-03-10T00:05:00.000Z`);
const TODAY = `${YEAR}-03-10`;
const YESTERDAY = `${YEAR}-03-09`;
const TWO_DAYS_AGO = `${YEAR}-03-08`;
const MAIL = `ads-rules-${SUFFIX}@example.test`;

let one: string;
let two: string;

const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const plant = (tenantId: string, day: string, count: number, platform = 'google') =>
  sql(
    `insert into platform.ads_alarms (platform, tenant_id, day, code, count)
     values ($1, $2::uuid, $3::date, 'wrong_account', $4)`,
    [platform, tenantId, day, count],
  );
const conditions = (now = NOW) => ADS_WRONG_ACCOUNT_RULE.evaluate({ now, tenantIds: [one, two] });
const condition = (tenantId: string, platform: string, count: number) => ({
  key: `ads_wrong_account:${tenantId}:${platform}`,
  subjectId: tenantId,
  params: { tenantId, platform, count },
});

beforeAll(async () => {
  one = (await createTestTenant({ status: 'active' })).tenantId;
  two = (await createTestTenant({ status: 'active' })).tenantId;
  [one, two] = [one, two].sort() as [string, string];
}, 60_000);

beforeEach(async () => {
  await sql('delete from platform.ads_alarms where tenant_id = any($1::uuid[])', [[one, two]]);
});

afterAll(async () => {
  await sql('delete from platform.ads_alarms where tenant_id = any($1::uuid[])', [[one, two]]);
  await sql(`delete from platform.alerts where rule = $1 and subject_id = any($2::text[])`, [
    ADS_WRONG_ACCOUNT_RULE.code,
    [one, two],
  ]);
  for (const id of [one, two]) await purgeTenant(id);
}, 30_000);

describe('ads_wrong_account', () => {
  it('is a critical tenant rule of every 300 seconds, the last of the fleet’s rules', () => {
    expect(ADS_WRONG_ACCOUNT_RULE).toMatchObject({
      code: 'ads_wrong_account',
      severity: 'critical',
      subjectKind: 'tenant',
      everySeconds: 300,
    });
    expect(FLEET_RULES.at(-1)).toBe(ADS_WRONG_ACCOUNT_RULE);
  });

  it('has nothing without a count, and one condition from a count of 1', async () => {
    expect(await conditions()).toEqual([]);
    await plant(one, TODAY, 1);
    expect(await conditions()).toEqual([condition(one, 'google', 1)]);
    expect(await ADS_WRONG_ACCOUNT_RULE.evaluate({ now: NOW, tenantIds: [] })).toEqual([]);
    expect(await ADS_WRONG_ACCOUNT_RULE.evaluate({ now: NOW, tenantIds: [two] })).toEqual([]);
  });

  it('adds up today and yesterday per tenant and platform, and forgets the day before', async () => {
    await plant(one, TWO_DAYS_AGO, 40);
    expect(await conditions()).toEqual([]);
    await plant(one, YESTERDAY, 2);
    expect(await conditions()).toEqual([condition(one, 'google', 2)]);
    await plant(one, TODAY, 3);
    await plant(one, TODAY, 1, 'meta');
    await plant(two, YESTERDAY, 7, 'tiktok');
    expect(await conditions()).toEqual([
      condition(one, 'google', 5),
      condition(one, 'meta', 1),
      condition(two, 'tiktok', 7),
    ]);
  });

  it('counts what ads_alarm_note writes', async () => {
    await platformApi().ads_alarm_note('linkedin', two, 'wrong_account');
    await platformApi().ads_alarm_note('linkedin', two, 'wrong_account');
    expect(await conditions(new Date())).toEqual([condition(two, 'linkedin', 2)]);
  });

  it('a posting channel and advertising each get their alert, beside a key the rule does not know', async () => {
    const now = new Date();
    const run = () =>
      evaluateRules({
        rules: [ADS_WRONG_ACCOUNT_RULE],
        now,
        tenantIds: [one, two],
        deps: { env: {} },
      });
    const open = async () =>
      (
        await sql(
          `select key from platform.alerts
            where rule = 'ads_wrong_account' and resolved_at is null
              and subject_id = any($1::text[])`,
          [[one, two]],
        )
      )
        .map((row) => row.key)
        .sort();
    const both = [`ads_wrong_account:${one}:meta`, `ads_wrong_account:${two}:google_business`];
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const unknownLines = () =>
      log.mock.calls.map((c) => String(c[0])).filter((l) => l.includes('ads_wrong_account'));
    try {
      await platformApi().ads_alarm_note('meta', one, 'wrong_account');
      await platformApi().ads_alarm_note('google_business', two, 'wrong_account');
      expect(await run()).toMatchObject({ opened: 2, updated: 0, resolved: 0 });
      expect(await open()).toEqual(both);
      expect(unknownLines()).toEqual([]);

      // Two rows of a key of nobody, which the table takes: one line, and it names no tenant.
      for (const id of [one, two])
        await platformApi().ads_alarm_note('nobodys_key' as 'x', id, 'wrong_account');
      await sql('delete from platform.alerts where key = any($1::text[])', [both]);
      expect(await run()).toMatchObject({ opened: 2, updated: 0, resolved: 0 });
      expect(await open()).toEqual(both);
      expect(unknownLines()).toEqual([
        'fleet: alert.unknown_platform rule ads_wrong_account: nobodys_key',
      ]);
    } finally {
      log.mockRestore();
      await sql('delete from platform.alerts where key = any($1::text[])', [both]);
    }
  });

  it('has a condition for every key it declares', async () => {
    const keys = ADS_WRONG_ACCOUNT_RULE.params.platform as readonly string[];
    for (const key of keys) await plant(one, TODAY, 1, key);
    const found = await conditions();
    expect(found.map((c) => c.params.platform).sort()).toEqual([...keys].sort());
  });

  it('its text sends staff to the row of the channel and to the log lines of posting', () => {
    const { title, body } = alertText('ads_wrong_account', {
      tenantId: two,
      platform: 'google_business',
      count: 3,
    });
    expect(title).not.toContain('advertising');
    for (const part of [
      two,
      'google_business',
      '3 requests',
      'the row of the channel in post_channels',
      'posts.wrong_account',
    ])
      expect(body).toContain(part);
  });

  it('opens one alert with its mail and text, and resolves it when the count is old', async () => {
    await plant(one, TODAY, 2, 'microsoft');
    const since = Date.now();
    const run = (now: Date) =>
      evaluateRules({
        rules: [ADS_WRONG_ACCOUNT_RULE],
        now,
        tenantIds: [one, two],
        deps: { env: { ALERT_EMAILS: MAIL } },
      });
    const open = () =>
      sql(
        `select key, severity, params from platform.alerts
          where rule = 'ads_wrong_account' and resolved_at is null
            and subject_id = any($1::text[])`,
        [[one, two]],
      );

    expect(await run(NOW)).toEqual({ opened: 1, updated: 0, resolved: 0, emailed: 1 });
    expect(await open()).toEqual([
      {
        key: `ads_wrong_account:${one}:microsoft`,
        severity: 'critical',
        params: { tenantId: one, platform: 'microsoft', count: 2 },
      },
    ]);
    expect(await readFakeInboxSince(MAIL, since)).toHaveLength(1);

    const { title, body } = alertText('ads_wrong_account', {
      tenantId: one,
      platform: 'microsoft',
      count: 2,
    });
    expect(`${title} ${body}`).not.toMatch(/\{\{/);
    for (const part of [one, 'microsoft', '2 requests', 'row', 'ads.wrong_account']) {
      expect(body).toContain(part);
    }

    // The next day the count still stands, the day after it does not.
    const day = 24 * 60 * 60_000;
    expect(await run(new Date(NOW.getTime() + day))).toMatchObject({ updated: 1, resolved: 0 });
    expect(await run(new Date(NOW.getTime() + 2 * day))).toMatchObject({ opened: 0, resolved: 1 });
    expect(await open()).toEqual([]);
  });
});
