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
  public: true,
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
 * The plan of the demo workspace `basic` (tools/seed/index.mjs): exactly these three features, so a
 * browser test finds a workspace without the others and with `org.units`. Not public: no visitor
 * and no workspace is offered it. Only `pnpm seed` makes it, never `pnpm seed:platform`, which
 * also runs on a hosted database.
 */
export const BASIC_PLAN = {
  key: 'basic',
  name: 'Basic',
  public: false,
  features: ['builder', 'core', 'org.units'],
};

/**
 * The display names migration `platform/1200` gives the two seeded roles. A role the seed inserts
 * (after 1200 that is only a `support` that staff removed) gets the same name, never an empty one.
 */
export const STAFF_ROLE_NAMES = { owner: 'Owner', support: 'Support' };

/**
 * Inserts the roles that are missing from `staff.roles` (`roles` maps a key to its permissions) and
 * touches no row that exists: an edit made by staff is never undone. An inserted role is named
 * from `names`, or by its key when `names` does not hold it. `tx` is a postgres.js transaction or
 * client.
 */
export async function seedStaffRoles(tx, roles = STAFF_ROLES, names = STAFF_ROLE_NAMES) {
  for (const [key, permissions] of Object.entries(roles)) {
    const name = Object.hasOwn(names, key) ? names[key] : key;
    await tx.unsafe(
      `insert into staff.roles (key, name, permissions) values ($1, $2, $3)
       on conflict (key) do nothing`,
      [key, name, permissions],
    );
  }
}

/**
 * Inserts `plan` when its key is new and the features it lacks. An existing plan keeps its name, its
 * public flag and every feature it has. The features must exist (`seedPlatform`). `tx` is a
 * postgres.js transaction or client.
 */
export async function seedPlan(tx, plan) {
  await tx.unsafe(
    `insert into platform.plans (key, name, public) values ($1, $2, $3)
     on conflict (key) do nothing`,
    [plan.key, plan.name, plan.public === true],
  );
  for (const feature of plan.features) {
    await tx.unsafe(
      `insert into platform.plan_features (plan_key, feature_key) values ($1, $2)
       on conflict do nothing`,
      [plan.key, feature],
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
    await seedPlan(tx, plan);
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
