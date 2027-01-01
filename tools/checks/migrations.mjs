// Runs squawk on every migration file under packages/db/migrations/{platform,tenant} and fails
// on a column type change, a new NOT NULL column without a default on an existing table, an
// index on an existing table created without CONCURRENTLY, and a dropped or renamed column or
// table. Indexes on a table created in the same file are allowed: the runner wraps each file in
// one transaction (a file whose first lines hold `-- erp:no-transaction` is the one exception,
// and squawk then assumes no transaction around it).
//
// It also fails on a new column of an existing table whose default is made on the spot (`now()`,
// `gen_random_uuid()`, a sequence, an identity): the primary and the standby each fill their rows
// by themselves, replication sends nothing of it, and the two keep different values unseen. The way
// that works adds the column without a default and sets the default afterwards; the rows that exist
// are filled in between by an `update` in the same file (platform and other tables), or later by an
// online step (tables of schema `tenant`; docs/HOWTO.md, "Add a migration").
// An `update` of the column later in the same file is copied, so the default passes with it; the
// check cannot see whether that update reaches every row. On a table of schema `tenant` it reaches
// none, without an error (forced row security hides the rows from the migrator), so there it does
// not count. Not seen: such an update of a tenant column that was added without a default, SQL
// inside a dollar-quoted body, a default that calls a function of our own, a string such as 'now'
// cast to a time, and a tenant table named without its schema.
//
// It also fails on a tenant migration that names `erp_admin` or `erp_ops` (track T12H, Q12.92),
// comments aside, unless it is in the fixed list `namedStaffRole`: which of the two holds the rights
// of the staff side differs by database, so a file that narrows only `erp_admin` does nothing after
// the revoke, and one that names `erp_ops` stops a database without the role. A new file grants to
// and takes from `staff_reach.staff_role()`. A file with `-- erp:no-transaction` may use neither the
// names nor the function. A file that another track had merged already cannot be changed: the session
// that merges `main`, nobody else, adds it to the list, with a line in docs/DECISIONS.md. Platform
// files are not concerned. Not seen: a role name put together from parts, or read from a catalog.
//
// It also fails on a tenant migration that makes `tenant_fn.rule_of_restore` again without asking
// `staff_reach.staff_role()` in the function (T12H repair 8): whoever adds a table to the rule copies the
// whole function, and a copy from a file before 4581 asks what `erp_admin` may write, or nothing, so
// every restore of a database in state B is refused, or takes too much. And on one in a file that
// stands before 4581: a new database runs it first and 4581 overwrites it, a migrated one keeps it. The
// files before this rule are listed. Not seen: a function put together from parts of strings.
//
// It also fails on `create index concurrently` without `if not exists`: a build that is cut off
// leaves an invalid index, and the migrator finds and drops it at the next run only for a file with
// these words (`concurrentIndex`, packages/db/src/migrate.ts); without them every later run fails.
// For the same reason the statement of every other no-transaction file says `if not exists` or `if
// exists`, or is one that can always run again: when the connection is cut between the statement
// and its record, the migrator runs it a second time.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { finish, lineOf, repoRoot } from './lib.mjs';

const root = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? repoRoot;
const squawk = join(repoRoot, 'node_modules', '.bin', 'squawk');

// squawk rule -> what it means for us. Every other squawk rule is advice, not a gate.
const banned = {
  'changing-column-type': 'changes the type of a column (rewrites the table)',
  'adding-required-field': 'adds a NOT NULL column without a default to an existing table',
  'require-concurrent-index-creation': 'creates an index on an existing table without CONCURRENTLY',
  'ban-drop-column': 'drops a column',
  'ban-drop-table': 'drops a table',
  'renaming-column': 'renames a column',
  'renaming-table': 'renames a table',
};

// In main before this check and before any standby existed: a pair is migrated first and then
// filled by the copy, so these two do no harm. Never add a new file here.
const exempt = new Set([
  'packages/db/migrations/platform/0104_launch_domain_safety.sql requested_at',
  'packages/db/migrations/platform/1200_staff_roles_data.sql updated_at',
]);

// Applied on the hosted databases before this check, so their text cannot change. Never add a file.
const withoutIfNotExists = new Set([
  'packages/db/migrations/platform/1100_fleet_tenants_created_idx.sql',
  'packages/db/migrations/platform/1101_fleet_tenants_name_idx.sql',
]);
const runsAgain = /\bif\s+(?:not\s+)?exists\b|^\s*(?:vacuum|analyze|reindex)\b/;
const concurrentIndex =
  /\bcreate\s+(?:unique\s+)?index\s+concurrently\b(?!\s+if\s+not\s+exists\b)/g;

// Comments, strings and dollar-quoted bodies; a quoted name is matched first and kept as one word.
const unread =
  /"[^"]*"|--[^\n]*|\/\*[\s\S]*?\*\/|(\$(?:[a-z_]\w*)?\$)[\s\S]*?\1|\be'(?:\\[\s\S]|[^'\\])*'|'[^']*'/gi;
const perSide =
  /\b(?:(?:now|(?:clock|statement|transaction)_timestamp|timeofday|random|random_normal|gen_random_(?:uuid|bytes)|uuid_generate_v(?:1|1mc|4|7)|uuidv[47]|nextval|txid_current|pg_current_xact_id)\s*\(|(?:current_(?:timestamp|date|time)|localtime|localtimestamp)\b)/;
const ownSequence =
  /^(?:big|small)?serial[248]?\b|\bgenerated\s+(?:always|by\s+default)\s+as\s+identity\b/;
const newColumn =
  /^[\s*]*(?:add\s+(?:column\s+|(?!(?:constraint|primary|unique|foreign|check|exclude)\b))(?:if\s+not\s+exists\s+)?|alter\s+(?:column\s+)?(?=[\w$]+\s+add\s+generated\b))([\w$]+)\s+([\s\S]*)/;
// Where the next constraint of the column starts, its default has ended.
const nextConstraint = /\b(?:constraint|check|references|unique|primary|generated|not\s+null)\b/;

// The tenant migrations that name a staff role and existed when this rule came (T12HS05). A new file
// is never added: it asks `staff_reach.staff_role()`. The one exception is a file that another track
// had merged already, whose text cannot change: the session that merges `main`, nobody else, adds
// it here, with a line in docs/DECISIONS.md.
const namedStaffRole = new Set([
  '0000_staff_reach.sql',
  '0001_schemas_and_protect.sql',
  '0002_base_tables.sql',
  '0003_purge_tenant.sql',
  '0005_config.sql',
  '0060_design_settings.sql',
  '0090_functions_search_path_pg_temp.sql',
  '0110_launch_staff_access.sql',
  '0111_launch_record_index.sql',
  '0201_jobs_tables.sql',
  '0250_records_storage_state.sql',
  '0252_record_index_v2.sql',
  '0300_record_versions.sql',
  '0305_file_objects.sql',
  '0400_config_objects.sql',
  '0500_signin_policy.sql',
  '0600_change_feed.sql',
  '0721_activity.sql',
  '1000_print_outputs.sql',
  '1120_lifecycle_schema.sql',
  '1121_audit_log_v2.sql',
  '1123_dated_parts.sql',
  '1135_purge_batch.sql',
  '1136_deletion_mark.sql',
  '1215_network_policy.sql',
  '1300_device_settings.sql',
  '1320_ai_conversations.sql',
  '1330_ai_proposals.sql',
  '1410_money_legal_entities.sql',
  '1420_money_country_packs.sql',
  '1502_tax_vat_checks.sql',
  '2100_offline.sql',
  '3001_hosting.sql',
  '3200_totals_rollups.sql',
  '3810_restore_stage.sql',
  '4301_tenant_experiments.sql',
  '4305_tenant_experiments_repairs.sql',
  // 3810, 4301 and 4305 above take rights from erp_admin by name as the six below do;
  // 4582_experiments_and_stage_narrowed.sql takes them in state B.
  // These six take a right from erp_admin by name. That is right in state A, where every hosted
  // database is. In a database in state B when they arrive, erp_ops kept the right from the default
  // privileges of schema `tenant`; 4535_staff_rights_narrowed.sql takes it there.
  // tenant.period_locks: delete
  '1511_period_locks.sql',
  // tenant.rt_invoice, rt_invoice_line, rt_invoice_tax: delete
  '1512_invoicing_tables.sql',
  // tenant.document_renders: update, delete
  '1513_document_renders.sql',
  // tenant.payments: delete
  '4531_payments.sql',
  // tenant.payment_events: update, delete
  '4532_payment_events.sql',
  // tenant.payment_refunds: delete
  '4533_payment_refunds.sql',
  // The same, merged later (track TADY); 4580_ads_funds_narrowed.sql takes it in state B.
  // tenant.ads_funds: update, delete
  '4105_ads_funds.sql',
  // The same (track T15I); 4585_invoicing_payments_narrowed.sql takes it in state B.
  // tenant.invoicing_payments: delete
  '1520_invoicing_payments.sql',
  // The figures of the queue (track TS6B): it grants six functions to erp_admin, which state B hands on,
  // and its policy compares the login of a session, in a list that lacks erp_ops.
  // 4584_queue_figures_ops.sql makes that list anew with it; a policy names logins, and it gives no right.
  '3011_queue_figures.sql',
  '4584_queue_figures_ops.sql',
  // The rule of the restore functions (order 259) asks what erp_admin may write; 3811 also grants the
  // two functions to it, which state B hands on. 4581_restore_rule_staff_role.sql asks for the role
  // of the staff side instead, and 4583_restore_rule_payments.sql does after 3816 (track T15I).
  '3811_restore_rule.sql',
  '3812_restore_rule_placements.sql',
  '3813_restore_rule_country_packs.sql',
  '3814_restore_rule_sites.sql',
  '3815_restore_rule_documents.sql',
  '3816_restore_rule_payments.sql',
  // The proof of a deletion (chain F): it grants three functions to erp_admin, which state B hands on.
  // Who may pass its look by is a member of the owner, which erp_ops is not either.
  '3002_deletion_proof.sql',
  // tenant.experiment_applies: delete (track TAB3); 4587_experiment_applies_narrowed.sql takes it in state B.
  // The three verbs it grants state B hands on.
  '4322_tenant_experiment_applies.sql',
  // Two guards of the websites (track TWS1) compare the role that writes with erp_admin.
  // 4586_site_guards_staff_side.sql makes both anew for either role of the staff side.
  '4502_sites.sql',
  '4504_site_approvals.sql',
  // tenant.assistant_turns: everything (track TAS1); 4699_assistant_turns_narrowed.sql takes it in state B.
  '4610_assistant_turns.sql',
]);
// The tenant files that made `tenant_fn.rule_of_restore` before 4581 asked the staff role of the database.
// Never add a file: a new one makes the function from its newest file, behind it.
const ruleBeforeStaffRole = new Set([
  '3811_restore_rule.sql',
  '3812_restore_rule_placements.sql',
  '3813_restore_rule_country_packs.sql',
  '3814_restore_rule_sites.sql',
  '3815_restore_rule_documents.sql',
  '3816_restore_rule_payments.sql',
  // The proof of a deletion (chain F): it grants three functions to erp_admin, which state B hands on.
  // Who may pass its look by is a member of the owner, which erp_ops is not either.
  '3002_deletion_proof.sql',
  // tenant.experiment_applies: delete (track TAB3); 4587_experiment_applies_narrowed.sql takes it in state B.
  // The three verbs it grants state B hands on.
  '4322_tenant_experiment_applies.sql',
  // Two guards of the websites (track TWS1) compare the role that writes with erp_admin.
  // 4586_site_guards_staff_side.sql makes both anew for either role of the staff side.
  '4502_sites.sql',
  '4504_site_approvals.sql',
  // tenant.assistant_turns: everything (track TAS1); 4699_assistant_turns_narrowed.sql takes it in state B.
  '4610_assistant_turns.sql',
]);
const RULE_ASKS_SINCE = '4581_restore_rule_staff_role.sql';
const makesRule =
  /\bcreate\s+(?:or\s+replace\s+)?function\s+(?:"?tenant_fn"?\s*\.\s*)?"?rule_of_restore"?\s*\(/gi;
const dollarQuoted = /(\$(?:[a-z_]\w*)?\$)([\s\S]*?)\1/i;
const asksStaffRole = /\bstaff_reach\s*\.\s*staff_role\s*\(\s*\)/i;

const staffRole = /\berp_(?:admin|ops)\b/i;
const askedRole = /\bstaff_role\b/i;

/** The text without its comments, those inside a dollar-quoted body too; strings stay. */
const withoutComments = (text) =>
  text.replace(unread, (m, tag) => {
    if (m.startsWith('--') || m.startsWith('/*')) return m.replace(/[^\n]/g, ' ');
    return tag ? tag + withoutComments(m.slice(tag.length, -tag.length)) + tag : m;
  });

// A table whose rows row security hides from an `update` in a migration.
const ofTenant = (table) => table.startsWith('tenant.');

/** The statements alone, in lower case, every one at its line. */
const statementsOf = (text) =>
  text
    .replace(unread, (m) =>
      m[0] === '"' ? m.slice(1, -1).replace(/[^\w$]/g, '_') : m.replace(/[^\n]/g, ' '),
    )
    .toLowerCase();

// The columns a file adds to an existing table that each side of a standby pair fills by itself.
function columnsPerSide(sql) {
  const found = [];
  const alters = /\balter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?([\w$.]+)([^;]*)/g;
  for (const { 0: statement, 1: table, 2: actions, index } of sql.matchAll(alters)) {
    const end = index + statement.length;
    const named = `${table.replace(/[$.]/g, '\\$&')}(?![\\w$.])`;
    const created = `\\bcreate\\s+(?:\\w+\\s+){0,2}table\\s+(?:if\\s+not\\s+exists\\s+)?${named}`;
    if (new RegExp(created).test(sql.slice(0, index))) continue;
    let at = end - actions.length;
    for (const action of actions.split(/,(?=\s*(?:add|alter|drop)\b)/)) {
      const [, column, rest] = newColumn.exec(action) ?? [];
      const line = lineOf(sql, at + action.search(/[^\s*]/));
      at += action.length + 1;
      if (!column) continue;
      const value = /\bdefault\b([\s\S]*)/.exec(rest)?.[1].split(nextConstraint)[0] ?? '';
      if (!ownSequence.test(rest) && !perSide.test(value)) continue;
      const c = column.replaceAll('$', '\\$');
      const updated = `\\bupdate\\s+(?:only\\s+)?${named}(?:[\\s*]+\\w+){0,2}[\\s*]+set\\b(?:[^;]*?,)?\\s*(?:${c}|\\((?:[^()]*,)?\\s*${c}\\s*(?:,[^()]*)?\\))\\s*=(?!>)`;
      if (ofTenant(table) || !new RegExp(updated).test(sql.slice(end))) {
        found.push({ line, table, column });
      }
    }
  }
  return found;
}

const errors = [];
const files = [];
for (const kind of ['platform', 'tenant']) {
  const dir = join(root, 'packages', 'db', 'migrations', kind);
  if (!existsSync(dir)) continue;
  for (const name of readdirSync(dir).sort()) {
    if (name.endsWith('.sql')) files.push(join('packages/db/migrations', kind, name));
  }
}

for (const rel of files) {
  const text = readFileSync(join(root, rel), 'utf8');
  const sql = statementsOf(text);
  if (!withoutIfNotExists.has(rel)) {
    for (const { index } of sql.matchAll(concurrentIndex)) {
      errors.push(
        `${rel}:${lineOf(sql, index)}: an index is built concurrently without "if not exists": the migrator cannot clear what a cut-off build leaves`,
      );
    }
  }
  for (const { line, table, column } of columnsPerSide(sql)) {
    if (exempt.has(`${rel} ${column}`)) continue;
    const cure = ofTenant(table)
      ? 'add it without a default, then set the default, and fill the existing rows with an online step (an update in a migration reaches no row of a tenant table; docs/HOWTO.md, "Add a migration")'
      : 'add it without a default, update every row, then set the default';
    errors.push(
      `${rel}:${line}: column ${column} of ${table} fills itself differently on the primary and the standby: ${cure}`,
    );
  }
  const noTransaction = /^\s*-- erp:no-transaction\s*$/m.test(
    text.split('\n').slice(0, 5).join('\n'),
  );
  if (noTransaction && !withoutIfNotExists.has(rel) && !runsAgain.test(sql)) {
    errors.push(
      `${rel}: the statement of a no-transaction file cannot run twice: write it with "if not exists" or "if exists" (the migrator runs it again when the connection is cut before the file is recorded)`,
    );
  }
  if (rel.startsWith('packages/db/migrations/tenant/')) {
    const code = withoutComments(text);
    const listed = namedStaffRole.has(basename(rel));
    if (!ruleBeforeStaffRole.has(basename(rel))) {
      for (const { index } of code.matchAll(makesRule)) {
        const at = `${rel}:${lineOf(code, index)}: tenant_fn.rule_of_restore is made again`;
        if (!asksStaffRole.test(dollarQuoted.exec(code.slice(index))?.[2] ?? '')) {
          errors.push(
            `${at} without asking staff_reach.staff_role(): copy the whole function from its newest migration, which asks it for the role that holds the staff side's rights in the database (docs/HOWTO.md, "Add a tenant table")`,
          );
        }
        if (basename(rel) < RULE_ASKS_SINCE) {
          errors.push(
            `${at} in a file before 4581, which overwrites it on a new database and not on a migrated one: give the file a later number (docs/HOWTO.md, "Add a tenant table")`,
          );
        }
      }
    }
    const named = staffRole.exec(code);
    if (noTransaction && ((named && !listed) || askedRole.test(code))) {
      errors.push(
        `${rel}: a no-transaction file may name neither staff role nor staff_role(): its rights would change outside the transaction that keeps their list; give or take them in a file with a transaction (docs/HOWTO.md, "Add a migration")`,
      );
    } else if (named && !listed) {
      errors.push(
        `${rel}:${lineOf(code, named.index)}: name neither role: use format('… %I', staff_reach.staff_role()) (docs/HOWTO.md, "Add a migration"). A file another track has merged already cannot change: the session that merges main, nobody else, adds it to the list of tools/checks/migrations.mjs, with a line in docs/DECISIONS.md`,
      );
    }
  }
  const r = spawnSync(
    squawk,
    [
      noTransaction ? '--no-assume-in-transaction' : '--assume-in-transaction',
      '--reporter',
      'json',
      rel,
    ],
    { cwd: root, encoding: 'utf8' },
  );
  let findings;
  try {
    findings = JSON.parse(r.stdout || '[]');
  } catch {
    errors.push(
      `${rel}: squawk did not answer: ${(r.stderr || r.stdout || r.error?.message || '').trim()}`,
    );
    continue;
  }
  for (const f of findings) {
    if (f.rule_name in banned) {
      errors.push(`${rel}:${f.line + 1}: ${banned[f.rule_name]} (squawk ${f.rule_name})`);
    }
  }
}

finish('migrations', errors, `${files.length} migration files`);
