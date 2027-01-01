// The staff alarm `site_entries_stuck` (autobuild/SPEC.md Q45.806, TWS8S04n): what its rule opens and
// resolves from the figures the job `sites.entries.tell` writes into `platform.usage_daily`, and that
// job with the rule behind it. Tenants of this file, every evaluation restricted to them, days of a year no other file uses, its
// own alert address.
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { registerServerJobs } from '@erp/server';
import { readFakeInboxSince } from '@erp/server/adapters';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  bind,
  entryOf,
  leadSide,
  send,
  work,
} from '../../../server/test/sites/entries/lead-support.ts';
import { FLEET_RULES } from '../../src/fleet/alert-rules.ts';
import { evaluateRules } from '../../src/fleet/alerts.ts';
import { SITE_ENTRIES_STUCK_RULE } from '../../src/fleet/site-rules.ts';
import { alertText } from '../../src/fleet/text.ts';

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const YEAR = 3000 + (Number.parseInt(SUFFIX.slice(0, 6), 16) % 700);
const NOW = new Date(`${YEAR}-05-10T00:05:00.000Z`);
const day = (d: number) => `${YEAR}-05-${String(d).padStart(2, '0')}`;
const MAIL = `site-rules-${SUFFIX}@example.test`;

let one: string;
let two: string;
const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const write = (tenantId: string, on: string, value: number, metric = 'site_entries_stuck') =>
  platformApi().usage_add([{ tenantId, day: on, metric, value, set: true }]);
const conditions = (now = NOW) => SITE_ENTRIES_STUCK_RULE.evaluate({ now, tenantIds: [one, two] });
const condition = (tenantId: string, count: number) => ({
  key: `site_entries_stuck:${tenantId}`,
  subjectId: tenantId,
  params: { tenantId, count },
});

beforeAll(async () => {
  one = (await createTestTenant({ status: 'active' })).tenantId;
  two = (await createTestTenant({ status: 'active' })).tenantId;
  [one, two] = [one, two].sort() as [string, string];
}, 60_000);
beforeEach(async () => {
  await sql('delete from platform.usage_daily where tenant_id = any($1::uuid[])', [[one, two]]);
});
afterAll(async () => {
  await sql(`delete from platform.alerts where rule = $1 and subject_id = any($2::text[])`, [
    SITE_ENTRIES_STUCK_RULE.code,
    [one, two],
  ]);
  for (const id of [one, two]) await purgeTenant(id);
}, 30_000);

describe('site_entries_stuck', () => {
  it('is an hourly rule about a tenant that only informs', () => {
    expect(SITE_ENTRIES_STUCK_RULE).toMatchObject({
      severity: 'info',
      subjectKind: 'tenant',
      everySeconds: 3600,
    });
    expect(FLEET_RULES).toContain(SITE_ENTRIES_STUCK_RULE);
  });

  it('takes the newer figure of today and yesterday, not their sum, and no older one', async () => {
    expect(await conditions()).toEqual([]);
    await write(one, day(8), 9);
    expect(await conditions()).toEqual([]);
    await write(one, day(9), 4);
    await write(two, day(9), 2);
    expect(await conditions()).toEqual([condition(one, 4), condition(two, 2)]);
    await write(one, day(10), 3);
    await write(two, day(10), 0);
    expect(await conditions()).toEqual([condition(one, 3)]);
    expect(await SITE_ENTRIES_STUCK_RULE.evaluate({ now: NOW, tenantIds: [two] })).toEqual([]);
    expect(await SITE_ENTRIES_STUCK_RULE.evaluate({ now: NOW, tenantIds: [] })).toEqual([]);
  });

  it('entries that only wait for a yes are no error', async () => {
    await write(one, day(10), 7, 'site_entries_waiting');
    expect(await conditions()).toEqual([]);
  });

  it('opens one alert for its tenant alone and closes it with the figure of none', async () => {
    await write(one, day(10), 2);
    const since = Date.now();
    const run = (now: Date) =>
      evaluateRules({
        rules: [SITE_ENTRIES_STUCK_RULE],
        now,
        tenantIds: [one, two],
        deps: { env: { ALERT_EMAILS: MAIL } },
      });
    const open = () =>
      sql(
        `select key, severity, params from platform.alerts
          where rule = 'site_entries_stuck' and resolved_at is null
            and subject_id = any($1::text[])`,
        [[one, two]],
      );
    expect(await run(NOW)).toMatchObject({ opened: 1, resolved: 0 });
    expect(await open()).toEqual([
      { key: `site_entries_stuck:${one}`, severity: 'info', params: { tenantId: one, count: 2 } },
    ]);
    // What only informs is read in the staff app and mailed to nobody.
    expect(await readFakeInboxSince(MAIL, since)).toEqual([]);
    const { title, body } = alertText('site_entries_stuck', { tenantId: one, count: 2 });
    expect(`${title} ${body}`).not.toMatch(/\{\{/);
    expect(body).toContain(one);

    await write(one, day(10), 0);
    expect(await run(new Date(NOW.getTime() + 2 * 3_600_000))).toMatchObject({ resolved: 1 });
    expect(await open()).toEqual([]);
  });

  it('opens for an enquiry no record type takes, and ends when one is chosen and it was worked off', async () => {
    resetJobs();
    registerServerJobs();
    const [side, other] = [await leadSide({ bound: false }), await leadSide()];
    try {
      const now = () =>
        SITE_ENTRIES_STUCK_RULE.evaluate({
          now: new Date(),
          tenantIds: [side.t.tenantId, other.t.tenantId],
        });
      const figures = async (tenantId: string) =>
        Object.fromEntries(
          (
            await sql(
              `select metric, value::int as value from platform.usage_daily
                where tenant_id = $1::uuid and metric like 'site_entries%' order by metric`,
              [tenantId],
            )
          ).map((row) => [row.metric, row.value]),
        );
      const entryId = await send(side);
      await work(side);
      await send(other);
      await work(other);
      expect(await figures(side.t.tenantId)).toEqual({
        site_entries_stuck: 1,
        site_entries_waiting: 1,
      });
      expect(await now()).toEqual([condition(side.t.tenantId, 1)]);

      await bind(side, side.ids);
      await work(side);
      expect(await entryOf(side, entryId)).toMatchObject({ state: 'done', error_code: null });
      expect(await figures(side.t.tenantId)).toEqual({
        site_entries_stuck: 0,
        site_entries_waiting: 0,
      });
      expect(await now()).toEqual([]);
      expect(await figures(other.t.tenantId)).toEqual({});
    } finally {
      resetJobs();
      await closeJobsHarness();
      for (const { t } of [side, other]) await purgeTenant(t.tenantId);
    }
  }, 60_000);
});
