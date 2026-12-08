// pnpm seed:platform: copies FEATURES (packages/config/src/features.ts) into platform.features,
// creates the plan `standard` with `core`, `builder` and the six extras (`editor.visual`,
// `records.csv`, `ai.chat`, `domains.custom`, `records.pdf`, `records.search`), and writes the
// missing staff roles `owner` and `support` with their permissions (ARCHITECTURE §13). The tenant key
// `staff` and the staff key `admin.core` are in no plan. Safe to run again: a known feature gets
// the current description, an existing plan keeps its name, limits and price, only missing plan
// features are added (never removed), and a staff role that exists is never touched, so an edit
// made by staff stays. Runs as erp_admin on the platform database.
import { fileURLToPath } from 'node:url';
import { STAFF_ROLES } from '../../packages/api-contract-admin/src/roles.ts';
import { FEATURES } from '../../packages/config/src/features.ts';
import { commandEnv, loadDbEnv } from '../../packages/db/src/env.ts';
import { connect } from '../../packages/db/src/migrate.ts';

export const STANDARD_PLAN = {
  key: 'standard',
  name: 'Standard',
  features: [
    'core',
    'builder',
    'editor.visual',
    'records.csv',
    'ai.chat',
    'domains.custom',
    'records.pdf',
    'records.search',
  ],
};

/**
 * Inserts the roles that are missing from `staff.roles` (`roles` maps a key to its permissions) and
 * touches no row that exists: an edit made by staff is never undone. `tx` is a postgres.js
 * transaction or client.
 */
export async function seedStaffRoles(tx, roles = STAFF_ROLES) {
  for (const [key, permissions] of Object.entries(roles)) {
    await tx.unsafe(
      `insert into staff.roles (key, permissions) values ($1, $2) on conflict (key) do nothing`,
      [key, permissions],
    );
  }
}

/**
 * Seeds features and a plan (by default the standard plan) in one transaction on `sql` (a
 * postgres.js client). An existing plan keeps its name; only missing plan features are added.
 */
export async function seedPlatform(sql, plan = STANDARD_PLAN) {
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
      [plan.key, plan.name],
    );
    for (const feature of plan.features) {
      await tx.unsafe(
        `insert into platform.plan_features (plan_key, feature_key) values ($1, $2)
         on conflict do nothing`,
        [plan.key, feature],
      );
    }
    await seedStaffRoles(tx);
    return {
      features: FEATURES.length,
      plan: plan.key,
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
