// Migration 0646 (repairs 7 of chain F, J-2): a 0 stored under a key that read it as "not set" is
// taken out of plans, trial offers and overrides, so the release changes nothing for a tenant; a
// key whose 0 meant zero, and every other value, stays. Runs in a transaction that is rolled back, on
// temporary copies of the three tables: the file reads every row, and `offer-get.test.ts` stores limits that
// are no map at the same time.
import { readFileSync } from 'node:fs';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { expect, it } from 'vitest';
import {
  CONFIG_LIMIT_KEYS,
  FAIR_USE,
  PORTAL_LINK_MAX_DAYS_KEY,
  PORTAL_ROLES_PER_USER_KEY,
  VOICE_USER_DAY_SECONDS,
} from '../../../config/src/index.ts';
import { ROLES_PER_USER_KEY } from '../../../permissions/src/index.ts';
import { beginBefore4202 } from './before-4202.ts';

const TABLES = ['plans', 'trial_offers', 'tenant_overrides'];
const onCopies = (text: string) => text.replaceAll('platform.', 'pg_temp.');
const SQL = onCopies(
  readFileSync(
    new URL('../../migrations/platform/0646_limits_zero.sql', import.meta.url),
    'utf8',
  ).replace(/^--.*$/gm, ''),
);
/**
 * Keys newer than the migration: their 0 always meant "none", so it stays. The limits of the public
 * links (T20D) and of the assistant's day (TAS1).
 */
const NEWER: readonly string[] = [
  'rate.links',
  'rate.linksTenant',
  'rate.perLink',
  FAIR_USE.assistantUserDay.key,
  FAIR_USE.assistantTenantDay.key,
];
/** Switches: their 0 means off and always did (`limits.enforce_quotas` is newer than the migration). */
const SWITCHES = ['limits.enforce', 'limits.enforce_quotas', 'ai.overage'];
/** Every key a reader of this repository took a 0 of for "not set". */
const KEYS = [
  ...Object.values(FAIR_USE)
    .map((limit) => limit.key as string)
    .filter((key) => !SWITCHES.includes(key) && !NEWER.includes(key)),
  ...Object.values(CONFIG_LIMIT_KEYS),
  ROLES_PER_USER_KEY,
  PORTAL_ROLES_PER_USER_KEY,
  'workflows.runsPerMonth',
  'workflows.callsPerMonth',
  'workflows.emailsPerDay',
  'workflows.active',
  VOICE_USER_DAY_SECONDS.key,
  'voice.seconds_month',
];
const STAYS = {
  ...Object.fromEntries(NEWER.map((key) => [key, 0])),
  seats: 0,
  aiRequests: 0,
  'money.entities': 0,
  'org.unitsMax': 0,
  'email.external': 0,
  'webhooks.endpoints': 0,
  ...Object.fromEntries(SWITCHES.map((key) => [key, 0])),
  [PORTAL_LINK_MAX_DAYS_KEY]: 0,
};

it('takes out the zeros that meant "not set" and nothing else', async () => {
  const plan = `zero${newId().replaceAll('-', '').slice(-10)}`;
  const offer = newId();
  const zeros = { ...Object.fromEntries(KEYS.map((key) => [key, 0])), ...STAYS };
  const kept = { 'records.count': 5, 'rate.user': 700, ...STAYS };
  await withConn('migrator', 'platform', async (c) => {
    await beginBefore4202(c);
    try {
      for (const table of TABLES) {
        await c.query(`create temp table ${table} (like platform.${table} including defaults)`);
      }
      await c.query(
        onCopies('insert into platform.plans (key, name, limits) values ($1, $1, $2::jsonb)'),
        [plan, JSON.stringify(zeros)],
      );
      await c.query(
        onCopies(`insert into platform.trial_offers (id, scope, plan_key, days, card_required, limits,
           created_by) values ($1::uuid, 'plan', $2, 14, false, $3::jsonb, $1::uuid)`),
        [offer, plan, JSON.stringify(kept)],
      );
      await c.query(SQL);
      const [row] = await c.query(onCopies('select limits from platform.plans where key = $1'), [
        plan,
      ]);
      expect(row?.limits).toEqual(STAYS);
      const [other] = await c.query(
        onCopies('select limits from platform.trial_offers where id = $1::uuid'),
        [offer],
      );
      expect(other?.limits).toEqual(kept);
    } finally {
      await c.query('rollback');
    }
  });
});
