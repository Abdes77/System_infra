// Verifies the owner's documents: CLAUDE.md passes claude-md and names docs/HOWTO.md, docs/HOWTO.md
// has a section for each topic, and docs/RUNBOOK.md passes runbook. A folder can be the first argument.

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { finish, read, repoRoot } from './lib.mjs';

const root = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? repoRoot;
const here = dirname(fileURLToPath(import.meta.url));
const errors = [];

for (const name of ['claude-md', 'runbook']) {
  const r = spawnSync(process.execPath, [join(here, `${name}.mjs`), root], { encoding: 'utf8' });
  if (r.status !== 0) {
    errors.push(`${name} fails: ${(r.stdout + r.stderr).trim().split('\n').join(' | ')}`);
  }
}

if (existsSync(join(root, 'CLAUDE.md')) && !read(root, 'CLAUDE.md').includes('docs/HOWTO.md')) {
  errors.push('CLAUDE.md does not name docs/HOWTO.md');
}

const topics = [
  ['add a block', /block/i],
  ['add a record type to the CRM template', /record type/i],
  ['add a feature key', /feature key/i],
  ['add a migration', /migration/i],
  ['add an online step', /online step/i],
  ['add a check', /check/i],
  ['the commands', /command/i],
];
if (!existsSync(join(root, 'docs/HOWTO.md'))) {
  errors.push('docs/HOWTO.md is missing');
} else {
  const sections = read(root, 'docs/HOWTO.md')
    .split(/^## /m)
    .slice(1)
    .map((s) => ({ title: s.slice(0, s.indexOf('\n')), body: s.slice(s.indexOf('\n')) }));
  for (const [topic, re] of topics) {
    const s = sections.find((x) => re.test(x.title));
    if (!s) errors.push(`docs/HOWTO.md has no section for: ${topic}`);
    else if (s.body.trim().length < 80) errors.push(`HOWTO section "${s.title}" is too short`);
  }
}

finish('owner-docs', errors, 'CLAUDE.md, docs/HOWTO.md and docs/RUNBOOK.md are complete');
