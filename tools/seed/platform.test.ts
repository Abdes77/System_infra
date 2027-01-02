// pnpm seed:platform: FEATURES in platform.features; the plan `standard` with core, builder and the
// six extras (and never `staff`); a plan that exists already keeps its name and gets the missing
// features; the staff roles owner and support are inserted when missing and never reset; the same
// after a second run. The plan `basic` of the demo workspace holds exactly its three features and is
// offered to nobody.
import { describe, expect, it } from 'vitest';
import { STAFF_ROLES } from '../../packages/api-contract-admin/src/roles.ts';
import { FEATURES } from '../../packages/config/src/features.ts';
import { loadDbEnv } from '../../packages/db/src/env.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import { withConn } from '../../packages/db/src/testing.ts';
import {
  BASIC_PLAN,
  parseOptions,
  STAFF_ROLE_NAMES,
  STANDARD_PLAN,
  seedPlan,
  seedPlatform,
  seedStaffRoles,
} from './platform.mjs';

/**
 * The names `owner` holds by definition only, never written into its row (`recordTypeMoves.*`:
 * track TS10S).
 */
const OWNER_BY_DEFINITION: readonly string[] = [
  'tenants.restore',
  'design.manage',
  'recordTypeMoves.read',
  'recordTypeMoves.manage',
  'totals.manage',
  'experiments.read',
  'experiments.manage',
  'experiments.limits',
  'advertising.money',
  'databases.read',
  'databases.manage',
  'intake.profiles',
  'payments.refunds',
  'automations.read',
  'automations.manage',
  'sites.read',
  'sites.manage',
  'sites.switch',
  'sites.mainDomain',
];

const EIGHT = [
  'core',
  'builder',
  'editor.visual',
  'records.csv',
  'ai.chat',
  'domains.custom',
  'records.pdf',
  'records.search',
];

const planKey = (prefix: string) =>
  `${prefix}${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;

async function featuresOfPlan(sql: ReturnType<typeof connect>, key: string): Promise<string[]> {
  const rows = await sql.unsafe(
    'select feature_key from platform.plan_features where plan_key = $1 order by feature_key',
    [key],
  );
  return rows.map((r) => r.feature_key as string);
}

async function dropPlan(key: string): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    await c.query('delete from platform.plan_features where plan_key = $1', [key]);
    await c.query('delete from platform.plans where key = $1', [key]);
  });
}

describe('seed:platform', () => {
  it('inserts a plan with the public flag it carries, so a fresh database gets standard public', async () => {
    expect(STANDARD_PLAN.public).toBe(true);
    const sql = connect(loadDbEnv('admin', process.env).platformUrl);
    const keys = [planKey('pub'), planKey('prv')];
    try {
      await seedPlatform(sql, { key: keys[0] as string, name: 'Pub', public: true, features: [] });
      await seedPlatform(sql, { key: keys[1] as string, name: 'Prv', features: [] });
      const rows = await sql.unsafe(
        'select key, public from platform.plans where key = any($1) order by key',
        [keys],
      );
      expect(Object.fromEntries(rows.map((r) => [r.key, r.public]))).toEqual({
        [keys[0] as string]: true,
        [keys[1] as string]: false,
      });
    } finally {
      await sql.end({ timeout: 5 });
      for (const key of keys) await dropPlan(key);
    }
  });

  it('copies FEATURES and creates the standard plan, idempotently', async () => {
    const sql = connect(loadDbEnv('admin', process.env).platformUrl);
    try {
      await seedPlatform(sql);
      await seedPlatform(sql);
      const keys = FEATURES.map((f) => f.key);
      const features = await sql.unsafe(
        'select key, description from platform.features where key = any($1) order by key',
        [keys],
      );
      expect(features.map((r) => ({ ...r }))).toEqual(
        [...FEATURES]
          .sort((a, b) => (a.key < b.key ? -1 : 1))
          .map((f) => ({ key: f.key, description: f.description })),
      );
      const plan = await sql.unsafe('select name from platform.plans where key = $1', [
        STANDARD_PLAN.key,
      ]);
      expect(plan).toHaveLength(1);
      expect(await featuresOfPlan(sql, STANDARD_PLAN.key)).toEqual([...EIGHT].sort());
      const roles = await sql.unsafe(
        'select key, permissions from staff.roles where key = any($1) order by key',
        [Object.keys(STAFF_ROLES)],
      );
      // `owner` holds the names added after the roles became rows by definition only, never in
      // its row (`tenants.restore`, docs/HOWTO.md "Add a staff permission", docs/DECISIONS.md).
      const inRow = (key: string, permissions: readonly string[]) =>
        key === 'owner' ? permissions.filter((p) => !OWNER_BY_DEFINITION.includes(p)) : permissions;
      expect(roles.map((r) => ({ key: r.key, permissions: [...r.permissions].sort() }))).toEqual(
        Object.entries(STAFF_ROLES)
          .map(([key, permissions]) => ({ key, permissions: [...inRow(key, permissions)].sort() }))
          .sort((a, b) => (a.key < b.key ? -1 : 1)),
      );
    } finally {
      await sql.end({ timeout: 5 });
    }
  });

  it('STANDARD_PLAN is plan standard with the eight features in order, none of them staff', () => {
    expect(STANDARD_PLAN.key).toBe('standard');
    expect(STANDARD_PLAN.features).toEqual(EIGHT);
    expect(STANDARD_PLAN.features).not.toContain('staff');
  });

  it('gives a plan that does not exist exactly the eight features', async () => {
    const sql = connect(loadDbEnv('admin', process.env).platformUrl);
    const key = planKey('fresh');
    try {
      await seedPlatform(sql, { key, name: 'Fresh', features: STANDARD_PLAN.features });
      expect(await featuresOfPlan(sql, key)).toEqual([...EIGHT].sort());
      const [row] = await sql.unsafe('select name from platform.plans where key = $1', [key]);
      expect(row?.name).toBe('Fresh');
    } finally {
      await sql.end({ timeout: 5 });
      await dropPlan(key);
    }
  });

  it('adds the missing features to a plan seeded before and keeps its name; a second run changes nothing', async () => {
    const sql = connect(loadDbEnv('admin', process.env).platformUrl);
    const key = planKey('before');
    try {
      await sql.unsafe('insert into platform.plans (key, name) values ($1, $2)', [key, 'Old name']);
      for (const f of ['core', 'builder']) {
        await sql.unsafe(
          'insert into platform.plan_features (plan_key, feature_key) values ($1, $2)',
          [key, f],
        );
      }
      const plan = { key, name: 'New name', features: STANDARD_PLAN.features };
      await seedPlatform(sql, plan);
      expect(await featuresOfPlan(sql, key)).toEqual([...EIGHT].sort());
      const [row] = await sql.unsafe('select name from platform.plans where key = $1', [key]);
      expect(row?.name).toBe('Old name');
      await seedPlatform(sql, plan);
      expect(await featuresOfPlan(sql, key)).toEqual([...EIGHT].sort());
      const [again] = await sql.unsafe('select name from platform.plans where key = $1', [key]);
      expect(again?.name).toBe('Old name');
    } finally {
      await sql.end({ timeout: 5 });
      await dropPlan(key);
    }
  });

  it('leaves plan standard with exactly the eight after the default call, and no plan has staff', async () => {
    const sql = connect(loadDbEnv('admin', process.env).platformUrl);
    const key = planKey('nostaff');
    try {
      await seedPlatform(sql);
      expect(await featuresOfPlan(sql, STANDARD_PLAN.key)).toEqual([...EIGHT].sort());
      await seedPlatform(sql, { key, name: 'No staff', features: STANDARD_PLAN.features });
      for (const k of [STANDARD_PLAN.key, key]) {
        expect(await featuresOfPlan(sql, k)).not.toContain('staff');
      }
    } finally {
      await sql.end({ timeout: 5 });
      await dropPlan(key);
    }
  });

  // The start offers are behind `--start-values` alone (./start-values.test.ts runs the command).
  it('without the option no offer is written, and only the known option is taken', async () => {
    expect(parseOptions([])).toEqual({ startValues: false });
    expect(parseOptions(['--', '--start-values'])).toEqual({ startValues: true });
    expect(parseOptions(['--start-values', '--target=e2e'])).toEqual({ unknown: '--target=e2e' });
    const sql = connect(loadDbEnv('admin', process.env).platformUrl);
    const key = planKey('nooffer');
    try {
      await seedPlatform(sql, { key, name: 'No offer', features: STANDARD_PLAN.features });
      const offers = await sql.unsafe('select 1 from platform.trial_offers where plan_key = $1', [
        key,
      ]);
      expect(offers).toHaveLength(0);
    } finally {
      await sql.end({ timeout: 5 });
      await dropPlan(key);
    }
  });

  // The browser tests that need a workspace without a feature stand on this list (e2e/README.md).
  it('BASIC_PLAN is plan basic with exactly builder, core and org.units, and not public', () => {
    expect(BASIC_PLAN).toEqual({
      key: 'basic',
      name: 'Basic',
      public: false,
      features: ['builder', 'core', 'org.units'],
    });
  });

  it('seedPlan makes the basic plan once, with its three features, and nobody is offered it', async () => {
    const sql = connect(loadDbEnv('admin', process.env).platformUrl);
    const basic = planKey('basic');
    const shown = planKey('shown');
    try {
      await seedPlatform(sql, { key: shown, name: 'Shown', public: true, features: [] });
      await seedPlan(sql, { ...BASIC_PLAN, key: basic });
      await seedPlan(sql, { ...BASIC_PLAN, key: basic, name: 'Other name' });
      expect(await featuresOfPlan(sql, basic)).toEqual(['builder', 'core', 'org.units']);
      const rows = await sql.unsafe('select name, public from platform.plans where key = $1', [
        basic,
      ]);
      expect(rows.map((r) => ({ ...r }))).toEqual([{ name: 'Basic', public: false }]);
      const offered = await sql.unsafe('select key from platform_api.plans_public()');
      const keys = offered.map((r) => r.key as string);
      expect(keys).toContain(shown);
      expect(keys).not.toContain(basic);
    } finally {
      await sql.end({ timeout: 5 });
      await dropPlan(basic);
      await dropPlan(shown);
    }
  });

  it('seedStaffRoles inserts a missing role once and never resets an edit', async () => {
    const sql = connect(loadDbEnv('admin', process.env).platformUrl);
    const key = `seedtest_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const stop = new Error('rollback');
    try {
      // An edit of `support` survives the seed (rolled back at the end).
      await sql
        .begin(async (tx) => {
          await tx.unsafe(`set local lock_timeout = '5s'`);
          await tx.unsafe(
            `update staff.roles set permissions = '{usage.read}' where key = 'support'`,
          );
          await seedStaffRoles(tx);
          const [row] = await tx.unsafe(
            `select permissions from staff.roles where key = 'support'`,
          );
          expect(row?.permissions).toEqual(['usage.read']);
          throw stop;
        })
        .catch((e) => {
          if (e !== stop) throw e;
        });

      // A role of its own key is inserted once and not reset by a second call after an edit.
      const mine = { [key]: ['tenants.read'] };
      await seedStaffRoles(sql, mine);
      await sql.unsafe(`update staff.roles set permissions = '{audit.read}' where key = $1`, [key]);
      await seedStaffRoles(sql, mine);
      const rows = await sql.unsafe('select permissions from staff.roles where key = $1', [key]);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.permissions).toEqual(['audit.read']);
    } finally {
      await sql.unsafe('delete from staff.roles where key = $1', [key]);
      await sql.end({ timeout: 5 });
    }
  });

  // After migration 1200 the seed only ever inserts a role that staff removed (`support`; `owner`
  // cannot be removed). Such a row must not come back without a name: the role procedures refuse
  // an empty name, and the users of `staff.roles` show it.
  it('seedStaffRoles names the role it inserts: the seeded name, else the key, and never renames', async () => {
    const sql = connect(loadDbEnv('admin', process.env).platformUrl);
    const named = `seedtest_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const plain = `seedtest_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
    try {
      // The names the seed gives are the ones migration 1200 gave the committed rows.
      expect(Object.keys(STAFF_ROLE_NAMES).sort()).toEqual(Object.keys(STAFF_ROLES).sort());
      const seeded = await sql.unsafe(
        'select key, name from staff.roles where key = any($1) order by key',
        [Object.keys(STAFF_ROLES)],
      );
      expect(Object.fromEntries(seeded.map((r) => [r.key, r.name]))).toEqual(STAFF_ROLE_NAMES);

      const roles = { [named]: ['tenants.read'], [plain]: ['usage.read'] };
      await seedStaffRoles(sql, roles, { [named]: 'Seed test' });
      const nameOf = async (key: string) =>
        (await sql.unsafe('select name from staff.roles where key = $1', [key]))[0]?.name;
      expect(await nameOf(named)).toBe('Seed test');
      expect(await nameOf(plain)).toBe(plain);

      // A second call with another name changes nothing: the row exists.
      await sql.unsafe(`update staff.roles set name = 'Renamed by staff' where key = $1`, [named]);
      await seedStaffRoles(sql, roles, { [named]: 'Seed test', [plain]: 'Late name' });
      expect(await nameOf(named)).toBe('Renamed by staff');
      expect(await nameOf(plain)).toBe(plain);
    } finally {
      await sql.unsafe('delete from staff.roles where key = any($1)', [[named, plain]]);
      await sql.end({ timeout: 5 });
    }
  });
});
