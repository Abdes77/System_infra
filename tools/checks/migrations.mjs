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
// It also fails on `create index concurrently` without `if not exists`: a build that is cut off
// leaves an invalid index, and the migrator finds and drops it at the next run only for a file with
// these words (`concurrentIndex`, packages/db/src/migrate.ts); without them every later run fails.
// For the same reason the statement of every other no-transaction file says `if not exists` or `if
// exists`, or is one that can always run again: when the connection is cut between the statement
// and its record, the migrator runs it a second time.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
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
