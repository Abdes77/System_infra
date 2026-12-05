// Verifies CLAUDE.md: at most 60 lines, the five headings, and one key phrase per project rule.
// Fixtures pass a folder holding a CLAUDE.md as the first argument.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { finish, repoRoot } from './lib.mjs';

const root = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? repoRoot;
const maxLines = 60;

const headings = ['Commands', 'Data', 'Code', 'Text and layout', 'Licences'];

// One short key phrase per rule of the project rules (ARCHITECTURE and SPEC), in CLAUDE.md order.
const rules = [
  ['run pnpm verify', 'pnpm verify'],
  ['start the database', 'pg_ctlcluster 16 main start'],
  ['tenant data through getTenantDb', 'getTenantDb'],
  ['writes through commitChange', 'commitChange'],
  ['record data through the record store', 'record store'],
  ['copies re-checked by the store', 're-checked'],
  ['no SQL joining schemas', 'SQL joining'],
  ['tenant_id key and tenant_fn.protect', 'tenant_fn.protect'],
  ['ids from newId()', 'newId()'],
  ['money in minor units', 'minor units'],
  ['times in UTC', 'UTC'],
  ['filters are JSON, never code', 'never code'],
  ['no eval', 'eval'],
  ['blocks get data through @erp/blocks', '@erp/blocks'],
  ['feature keys', 'feature key'],
  ['staff-only code in the staff packages', 'staff-only'],
  ['built-in text from catalogs', 'catalog'],
  ['start/end, never left/right', 'start/end'],
  ['migrations run with pnpm db:migrate', 'pnpm db:migrate'],
  ['no CRM code outside templates/crm', 'templates/crm'],
  ['licence rule and the SPEC section 4 list', 'SPEC section 4'],
  ['copied code recorded in THIRD_PARTY.md', 'THIRD_PARTY.md'],
  ['never weaken a test or a check', 'never weaken'],
];

const errors = [];
const file = join(root, 'CLAUDE.md');
if (!existsSync(file)) {
  errors.push('CLAUDE.md is missing');
} else {
  const text = readFileSync(file, 'utf8');
  const lines = text.replace(/\n$/, '').split('\n').length;
  if (lines > maxLines) errors.push(`CLAUDE.md has ${lines} lines; the limit is ${maxLines}`);
  for (const h of headings) {
    if (!new RegExp(`^## ${h}$`, 'm').test(text))
      errors.push(`CLAUDE.md lacks the heading "## ${h}"`);
  }
  for (const [rule, phrase] of rules) {
    if (!text.includes(phrase))
      errors.push(`CLAUDE.md lacks the rule "${rule}" (phrase "${phrase}")`);
  }
}

finish(
  'claude-md',
  errors,
  `${rules.length} rules, ${headings.length} headings, at most ${maxLines} lines`,
);
