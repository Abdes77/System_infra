// pnpm seed:platform: copies FEATURES (packages/config/src/features.ts) into platform.features,
// creates the plan `standard` with `core`, `builder` and the six extras (`editor.visual`,
// `records.csv`, `ai.chat`, `domains.custom`, `records.pdf`, `records.search`), and writes the
// missing staff roles `owner` and `support` with their permissions (ARCHITECTURE §13). The tenant key
// `staff` and the staff key `admin.core` are in no plan. Safe to run again: a known feature gets
// the current description, an existing plan keeps its name, limits and price, only missing plan
// features are added (never removed), and a staff role that exists is never touched, so an edit
// made by staff stays. Runs as erp_admin on the platform database.
//
// With `--start-values` it also adds the plan and the start offers of ./start-values.mjs that are
// missing, in the same transaction as the rest. It needs a staff owner (`pnpm staff:owner`), in whose name they
// are made; without one it writes nothing at all and ends with exit code 1. No other option is known.
import { fileURLToPath } from 'node:url';
import { STAFF_ROLES } from '../../packages/api-contract-admin/src/roles.ts';
import { FEATURES } from '../../packages/config/src/features.ts';
import { commandEnv, loadDbEnv } from '../../packages/db/src/env.ts';
import { newId } from '../../packages/db/src/id.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import { START_OFFERS, START_PLANS, seedStartOffers, seedStartPlans } from './start-values.mjs';

const OPTIONS = ['--start-values'];

/** The options of the command line, or `{ unknown }` with the first argument that is none. */
export function parseOptions(argv) {
  const args = argv.filter((a) => a !== '--');
  const unknown = args.find((a) => !OPTIONS.includes(a));
  if (unknown !== undefined) return { unknown };
  return { startValues: args.includes('--start-values') };
}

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

const NO_OWNER =
  'seed:platform: a staff owner is needed first, nothing was written: make one with `pnpm staff:owner -- --email <e> --name <n>` (on a new database after one run of `pnpm seed:platform` without the option).';

/** The command's words for what happened to a start offer; one that is there may be no draft any more. */
const offerLine = (offer, outcome) =>
  `${offer.code === null ? 'trial' : `offer ${offer.code}`} of plan ${offer.planKey} ${outcome}${
    outcome === 'added' && offer.status === 'draft' ? ' as a draft' : ''
  }`;

/** The ordinary seed and the start values in one transaction; null, and nothing written, without an owner. */
async function seedWithStartValues(sql) {
  const noOwner = new Error('no staff owner');
  try {
    return await sql.begin(async (tx) => {
      // `seedPlatform` asks its client for a transaction only: here it gets this one.
      const seeded = await seedPlatform({ begin: (work) => work(tx) });
      const plans = await seedStartPlans(tx, START_PLANS);
      const offers = await seedStartOffers(tx, START_OFFERS, newId);
      if (offers.noOwner) throw noOwner;
      const startValues = [
        ...plans.map((outcome, i) => `plan ${START_PLANS[i].key} ${outcome}`),
        ...offers.map((outcome, i) => offerLine(START_OFFERS[i], outcome)),
      ];
      return { seeded, startValues };
    });
  } catch (e) {
    if (e === noOwner) return null;
    throw e;
  }
}

async function main(argv) {
  const options = parseOptions(argv);
  if (options.unknown !== undefined) {
    console.error(
      `seed:platform: unknown option ${options.unknown}; known options: ${OPTIONS.join(', ')}`,
    );
    return 1;
  }
  const { platformUrl } = loadDbEnv('admin', commandEnv(undefined));
  const sql = connect(platformUrl);
  try {
    const done = options.startValues
      ? await seedWithStartValues(sql)
      : { seeded: await seedPlatform(sql), startValues: [] };
    if (done === null) {
      console.error(NO_OWNER);
      return 1;
    }
    const r = done.seeded;
    console.log(`seed:platform ${r.features} features, plan ${r.plan}, ${r.roles} staff roles`);
    for (const line of done.startValues) console.log(`seed:platform start values: ${line}`);
    return 0;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (e) => {
      console.error(e);
      process.exit(1);
    },
  );
}
