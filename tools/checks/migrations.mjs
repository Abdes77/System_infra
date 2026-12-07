// Runs squawk on every migration file under packages/db/migrations/{platform,tenant} and fails
// on a column type change, a new NOT NULL column without a default on an existing table, an
// index on an existing table created without CONCURRENTLY, and a dropped or renamed column or
// table. Indexes on a table created in the same file are allowed: the runner wraps each file in
// one transaction (a file whose first lines hold `-- erp:no-transaction` is the one exception,
// and squawk then assumes no transaction around it).
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { finish, repoRoot } from './lib.mjs';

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
  const noTransaction = /^\s*-- erp:no-transaction\s*$/m.test(
    text.split('\n').slice(0, 5).join('\n'),
  );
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
