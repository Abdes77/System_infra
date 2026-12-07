// Verifies the CI workflow: .github/workflows/ci.yml or docs/ci/ci.yml (used while the workflow
// folder is not writable) must run the install, database setup, migrate and verify commands.
// Fixtures pass a folder holding the workflow as the first argument.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { finish, repoRoot } from './lib.mjs';

const root = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? repoRoot;

const candidates = ['.github/workflows/ci.yml', 'docs/ci/ci.yml'];
const required = [
  'pnpm install --frozen-lockfile',
  'pnpm db:setup',
  'pnpm db:migrate',
  'pnpm verify',
];

const errors = [];
const found = candidates.find((c) => existsSync(join(root, c)));
if (!found) {
  errors.push(`no workflow at ${candidates.join(' or ')}`);
} else {
  // A command counts when a non-comment line ends with it, so `run: pnpm verify` matches but
  // `pnpm verify:all` does not.
  const runLines = readFileSync(join(root, found), 'utf8')
    .split('\n')
    .filter((l) => !l.trim().startsWith('#'));
  for (const command of required) {
    const escaped = command.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(^|[\\s:|-])${escaped}\\s*$`);
    if (!runLines.some((l) => re.test(l))) errors.push(`${found} does not run "${command}"`);
  }
}

finish('ci-workflow', errors, `${found ?? 'no workflow'} runs ${required.length} commands`);
