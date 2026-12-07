// Verifies docs/RUNBOOK.md: one section (a `## ` heading) for each topic the owner needs, and a
// migration section that says to use the "direct" URL and that `pnpm db:migrate` refuses a "pooler".
// A folder holding docs/RUNBOOK.md can be given as the first argument.
import { existsSync } from 'node:fs';
import { finish, read, repoRoot } from './lib.mjs';

const root = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? repoRoot;
const FILE = 'docs/RUNBOOK.md';

const topics = [
  ['restore a backup or a point in time', /restore/i, /(backup|point in time)/i],
  ['export one tenant', /export/i, /tenant/i],
  ['delete one tenant', /delete/i, /tenant/i],
  ['migrations and online steps', /migrat/i, /online/i],
  ['release a new build and require refresh', /release/i, /refresh/i],
  ['extend a tenant grace period', /grace/i, /extend/i],
  ['scheduled job stops', /scheduled job/i, /stop/i],
  ['where the error reports are', /error report/i, /where/i],
];

const errors = [];
if (!existsSync(`${root}/${FILE}`)) {
  errors.push(`${FILE} is missing`);
} else {
  const text = read(root, FILE);
  const sections = text
    .split(/^## /m)
    .slice(1)
    .map((s) => ({ title: s.slice(0, s.indexOf('\n')), body: s.slice(s.indexOf('\n')) }));
  for (const [topic, a, b] of topics) {
    const section = sections.find((s) => a.test(s.title) && b.test(s.title));
    if (!section) errors.push(`${FILE} has no section for: ${topic}`);
    else if (section.body.trim().length < 80) errors.push(`section "${section.title}" is empty`);
  }
  const migration = sections.find((s) => /migrat/i.test(s.title));
  if (migration) {
    for (const word of ['direct', 'pooler']) {
      if (!new RegExp(`\\b${word}\\b`, 'i').test(migration.body)) {
        errors.push(`the migration section does not contain the word "${word}"`);
      }
    }
  }
}

finish('runbook', errors, `${FILE} has ${topics.length} sections`);
