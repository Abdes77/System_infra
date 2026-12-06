// pnpm seed:platform: copies FEATURES (packages/config/src/features.ts) into platform.features,
// creates the plan `standard` with the features `core` and `builder`, and writes the staff roles
// `owner` and `support` with their permissions (ARCHITECTURE §13). Safe to run again: a known
// feature gets the current description, an existing plan keeps its name, limits and price, only
// missing plan features are added, and a staff role is set to the current list. Runs as erp_admin
// on the platform database.
import { fileURLToPath } from 'node:url';
import { STAFF_ROLES } from '../../packages/api-contract-admin/src/roles.ts';
import { FEATURES } from '../../packages/config/src/features.ts';
import { commandEnv, loadDbEnv } from '../../packages/db/src/env.ts';
import { connect } from '../../packages/db/src/migrate.ts';

export const STANDARD_PLAN = { key: 'standard', name: 'Standard', features: ['core', 'builder'] };

/** Seeds features and the standard plan in one transaction on `sql` (a postgres.js client). */
export async function seedPlatform(sql) {
  return sql.begin(async (tx) => {
    for (const f of FEATURES) {
      await tx.unsafe(
        `insert into platform.features (key, description) values ($1, $2)
         on conflict (key) do update set description = excluded.description`,
        [f.key, f.description],
      );
    }
    await tx.unsafe(
      `insert into platform.plans (key, name) values ($1, $2) on conflict (key) do nothing`,
      [STANDARD_PLAN.key, STANDARD_PLAN.name],
    );
    for (const feature of STANDARD_PLAN.features) {
      await tx.unsafe(
        `insert into platform.plan_features (plan_key, feature_key) values ($1, $2)
         on conflict do nothing`,
        [STANDARD_PLAN.key, feature],
      );
    }
    for (const [key, permissions] of Object.entries(STAFF_ROLES)) {
      await tx.unsafe(
        `insert into staff.roles (key, permissions) values ($1, $2)
         on conflict (key) do update set permissions = excluded.permissions`,
        [key, permissions],
      );
    }
    return {
      features: FEATURES.length,
      plan: STANDARD_PLAN.key,
      roles: Object.keys(STAFF_ROLES).length,
    };
  });
}

async function main() {
  const { platformUrl } = loadDbEnv('admin', commandEnv(undefined));
  const sql = connect(platformUrl);
  try {
    const r = await seedPlatform(sql);
    console.log(`seed:platform ${r.features} features, plan ${r.plan}, ${r.roles} staff roles`);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
