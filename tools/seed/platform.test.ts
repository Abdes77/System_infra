// pnpm seed:platform: FEATURES in platform.features and the plan `standard` with core and builder,
// and the staff roles owner and support, the same after a second run.
import { describe, expect, it } from 'vitest';
import { STAFF_ROLES } from '../../packages/api-contract-admin/src/roles.ts';
import { FEATURES } from '../../packages/config/src/features.ts';
import { loadDbEnv } from '../../packages/db/src/env.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import { STANDARD_PLAN, seedPlatform } from './platform.mjs';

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
      const planFeatures = await sql.unsafe(
        'select feature_key from platform.plan_features where plan_key = $1 order by feature_key',
        [STANDARD_PLAN.key],
      );
      expect(planFeatures.map((r) => r.feature_key)).toEqual(['builder', 'core']);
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
});
