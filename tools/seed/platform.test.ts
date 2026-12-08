// pnpm seed:platform: FEATURES in platform.features; the plan `standard` with core, builder and the
// six extras (and never `staff`); a plan that exists already keeps its name and gets the missing
// features; the staff roles owner and support; the same after a second run.
import { describe, expect, it } from 'vitest';
import { STAFF_ROLES } from '../../packages/api-contract-admin/src/roles.ts';
import { FEATURES } from '../../packages/config/src/features.ts';
import { loadDbEnv } from '../../packages/db/src/env.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import { withConn } from '../../packages/db/src/testing.ts';
import { STANDARD_PLAN, seedPlatform } from './platform.mjs';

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
      const roles = await sql.unsafe('select key, permissions from staff.roles order by key');
      expect(roles.map((r) => ({ key: r.key, permissions: [...r.permissions].sort() }))).toEqual(
        Object.entries(STAFF_ROLES)
          .map(([key, permissions]) => ({ key, permissions: [...permissions].sort() }))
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
});
