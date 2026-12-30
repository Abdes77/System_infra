// The staff alarms of prepaid advertising money (review of the TADY merge, finding 3): what the two
// rules open and resolve from `platform.ads_alarms`. The tenants and the days are the file's own;
// the rows of no tenant stand under the nil id on days of a year no other file uses.
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { readFakeInboxSince } from '@erp/server/adapters';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FLEET_RULES } from '../../src/fleet/alert-rules.ts';
import { evaluateRules } from '../../src/fleet/alerts.ts';
import { ADS_FUNDS_ALARM_RULE, ADS_FUNDS_STRANGER_RULE } from '../../src/fleet/funds-rules.ts';
import { alertText } from '../../src/fleet/text.ts';

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const YEAR = 3000 + (Number.parseInt(SUFFIX.slice(0, 6), 16) % 700);
const NOW = new Date(`${YEAR}-05-10T00:05:00.000Z`);
const DAY = 24 * 60 * 60_000;
const TODAY = `${YEAR}-05-10`;
const YESTERDAY = `${YEAR}-05-09`;
const MAIL = `funds-rules-${SUFFIX}@example.test`;
const NOBODY = '00000000-0000-0000-0000-000000000000';
const CODES = [
  'invoice_mismatch',
  'paid_without_money',
  'refund_failed',
  'dispute',
  'fee_missing',
  'share_open',
] as const;

let one: string;
let two: string;

const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const plant = (tenantId: string, day: string, code: string, count = 1, platform = 'stripe') =>
  sql(
    `insert into platform.ads_alarms (platform, tenant_id, day, code, count)
     values ($1, $2::uuid, $3::date, $4, $5)`,
    [platform, tenantId, day, code, count],
  );
const clean = async () => {
  await sql('delete from platform.ads_alarms where tenant_id = any($1::uuid[])', [[one, two]]);
  await sql(
    `delete from platform.ads_alarms where tenant_id = $1::uuid
        and day between $2::date - 5 and $2::date + 5`,
    [NOBODY, TODAY],
  );
};
const ofTenants = (now = NOW) => ADS_FUNDS_ALARM_RULE.evaluate({ now, tenantIds: [one, two] });
const condition = (tenantId: string, code: string, count: number) => ({
  key: `ads_funds_alarm:${tenantId}:${code}`,
  subjectId: tenantId,
  params: { tenantId, code, count },
});

beforeAll(async () => {
  one = (await createTestTenant({ status: 'active' })).tenantId;
  two = (await createTestTenant({ status: 'closed' })).tenantId;
  [one, two] = [one, two].sort() as [string, string];
}, 60_000);
beforeEach(clean);
afterAll(async () => {
  await clean();
  await sql('delete from platform.alerts where rule = $1 and subject_id = any($2::text[])', [
    ADS_FUNDS_ALARM_RULE.code,
    [one, two],
  ]);
  for (const id of [one, two]) await purgeTenant(id);
}, 30_000);

describe('ads_funds_alarm', () => {
  it('is evaluated by the fleet, critical, every 300 seconds, for every code', () => {
    expect(FLEET_RULES).toContain(ADS_FUNDS_ALARM_RULE);
    expect(FLEET_RULES).toContain(ADS_FUNDS_STRANGER_RULE);
    expect(ADS_FUNDS_ALARM_RULE).toMatchObject({ severity: 'critical', everySeconds: 300 });
    expect(ADS_FUNDS_ALARM_RULE.params.code).toEqual([...CODES]);
  });

  it('counts what the money code writes, for each code; a closed workspace too', async () => {
    for (const code of CODES) await platformApi().ads_alarm_note('stripe', two, code);
    await platformApi().ads_alarm_note('stripe', two, 'dispute');
    expect(await ofTenants(new Date())).toEqual(
      [...CODES].sort().map((code) => condition(two, code, code === 'dispute' ? 2 : 1)),
    );
  });

  it('leaves the alarm of a foreign account to its own rule', async () => {
    await plant(one, TODAY, 'wrong_account', 3, 'google');
    expect(await ofTenants()).toEqual([]);
  });

  it('opens one alert and one mail for a tenant and a cause, and resolves it when it is old', async () => {
    await plant(one, YESTERDAY, 'refund_failed');
    const since = Date.now();
    const run = (now: Date) =>
      evaluateRules({
        rules: [ADS_FUNDS_ALARM_RULE],
        now,
        tenantIds: [one, two],
        deps: { env: { ALERT_EMAILS: MAIL } },
      });
    expect(await run(NOW)).toEqual({ opened: 1, updated: 0, resolved: 0, emailed: 1 });
    // Again on the next day: the same alert, no second mail.
    await plant(one, TODAY, 'refund_failed', 2);
    expect(await run(NOW)).toEqual({ opened: 0, updated: 1, resolved: 0, emailed: 0 });
    expect(await run(new Date(NOW.getTime() + DAY))).toMatchObject({ updated: 1, emailed: 0 });
    // Another cause is another alert.
    await plant(one, TODAY, 'dispute');
    expect(await run(NOW)).toMatchObject({ opened: 1, updated: 1, emailed: 1 });
    expect(await readFakeInboxSince(MAIL, since)).toHaveLength(2);
    expect(await run(new Date(NOW.getTime() + 2 * DAY))).toMatchObject({ opened: 0, resolved: 2 });
  });

  it('says what each code means and where to look', () => {
    for (const code of CODES) {
      const { title, body } = alertText('ads_funds_alarm', { tenantId: one, code, count: 2 });
      expect(`${title} ${body}`).not.toMatch(/\{\{/);
      expect(title).toContain(code);
      for (const part of [one, `code ${code}`, `${code}: `, 'docs/RUNBOOK.md']) {
        expect(body).toContain(part);
      }
    }
  });
});

describe('ads_funds_stranger', () => {
  it('tells of invoices that lead to no tenant, as one alert of the platform', async () => {
    const of = (now = NOW) => ADS_FUNDS_STRANGER_RULE.evaluate({ now });
    expect(await of()).toEqual([]);
    await plant(NOBODY, YESTERDAY, 'invoice_mismatch', 2);
    await plant(NOBODY, TODAY, 'invoice_mismatch');
    expect(await of()).toEqual([
      { key: 'ads_funds_stranger', subjectId: null, params: { count: 3 } },
    ]);
    const all = await ADS_FUNDS_ALARM_RULE.evaluate({ now: NOW });
    expect(all.filter(({ subjectId }) => subjectId === NOBODY)).toEqual([]);
    expect(await of(new Date(NOW.getTime() + 2 * DAY))).toEqual([]);
    expect(alertText('ads_funds_stranger', { count: 3 }).body).not.toMatch(/\{\{/);
  });
});
