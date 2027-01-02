// For the tests of one platform migration on a database that exists: every file with a lower number and
// the higher ones the database had when the migration came, then the migration, then every later file,
// in their order. Leave out the one file only, and the next file that builds on it breaks the test.
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultMigrationsDir } from '../../src/migrate.ts';

/**
 * The platform files with a number above 4200 that databases had on 1 January 2027, when 4201 and 4220
 * came. History: no file is ever added here. One that came later may build on those two.
 */
export const HIGHER_ON_1_JANUARY: ReadonlySet<string> = new Set([
  '4300_experiments.sql',
  '4302_experiments_staff_permissions.sql',
  '4303_experiments_functions.sql',
  '4304_experiments_repairs.sql',
  '4310_experiment_totals.sql',
  '4312_revenue_entries.sql',
  '4313_experiment_units_count_idx.sql',
  '4314_deleted_signups.sql',
  '4400_automations.sql',
  '4401_automation_api.sql',
  '4530_payment_accounts.sql',
  '4534_tenant_settles.sql',
  '4578_door_marks.sql',
  '4579_door_count_all.sql',
  '4601_assistant_switch.sql',
  '4701_personal_switch.sql',
  '5980_billing_checkout_once.sql',
  '5981_billing_signup_once.sql',
  '5982_billing_alert_settled.sql',
  '5983_billing_event_order.sql',
  '5984_trial_limits_repair.sql',
  '5985_billing_fixed_dates_settled.sql',
  '5986_billing_plan_by_offer.sql',
  '5987_billing_unmatched.sql',
  '5988_billing_own_plan.sql',
  '5989_closed_workspace.sql',
]);

const platformDir = join(defaultMigrationsDir, 'platform');
/** Every platform file, in the order of `migrate`. */
export const platformFiles: readonly string[] = readdirSync(platformDir)
  .filter((f) => f.endsWith('.sql'))
  .sort();

/** A folder for `migrationsDir` with every tenant file and the platform files it is given. */
export function migrationsFolder() {
  const dir = mkdtempSync(join(tmpdir(), 'erp-upgrade-'));
  symlinkSync(join(defaultMigrationsDir, 'tenant'), join(dir, 'tenant'));
  mkdirSync(join(dir, 'platform'));
  return {
    dir,
    give: (files: readonly string[]) => {
      for (const f of files) copyFileSync(join(platformDir, f), join(dir, 'platform', f));
    },
    remove: () => rmSync(dir, { recursive: true, force: true }),
  };
}
export type MigrationsFolder = ReturnType<typeof migrationsFolder>;
