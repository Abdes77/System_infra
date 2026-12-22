// Fails when a tenant migration that re-creates `connector_calls_source_check` (the allowed
// values of `tenant.connector_calls.source`) leaves out a value another track uses. The migrator
// applies every file not yet applied in file order, so a later-applied file with a shorter list
// would silently drop another track's source (docs/DECISIONS.md, "TSCH (plan, review round 1)":
// `tenant.connector_calls.source` gains `schedule`). Every migration under
// packages/db/migrations/tenant/ other than 0801_connector_calls.sql (which created the check with
// the first two values) that names the constraint must hold every value of SOURCES in its last
// `check (source in (...))`. A track that adds a source adds it here and in its migration.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { finish, read, rootFromArgs } from './lib.mjs';

/** The full union of the call sources of the planned tracks. */
export const SOURCES = [
  'test',
  'workflow',
  'datasource',
  'import',
  'script',
  'inbox',
  'integrations',
  'schedule',
];
const NAME = 'connector_calls_source_check';
const FIRST = '0801_connector_calls.sql';
const CHECK = /check\s*\(\s*source\s+in\s*\(([^)]*)\)/gi;

/** The text of a migration without its `--` comments. */
const code = (text) =>
  text
    .split('\n')
    .map((l) => l.replace(/--.*$/, ''))
    .join('\n');

/** The problems of the migrations under `root`, and how many re-create the check. */
export function problemsOf(root) {
  const dir = join(root, 'packages', 'db', 'migrations', 'tenant');
  const errors = [];
  let files = 0;
  if (!existsSync(dir)) return { errors, files };
  for (const name of readdirSync(dir).sort()) {
    if (!name.endsWith('.sql') || name === FIRST) continue;
    const rel = `packages/db/migrations/tenant/${name}`;
    const text = code(read(root, rel));
    if (!text.includes(NAME)) continue;
    files++;
    const lists = [...text.matchAll(CHECK)];
    const last = lists.at(-1);
    if (last === undefined) {
      errors.push(`${rel}: names ${NAME} but has no "check (source in (...))"`);
      continue;
    }
    const values = new Set([...last[1].matchAll(/'([^']*)'/g)].map((m) => m[1]));
    const missing = SOURCES.filter((s) => !values.has(s));
    if (missing.length > 0) {
      errors.push(
        `${rel}: ${NAME} lacks ${missing.map((m) => `'${m}'`).join(', ')}; every re-creation must hold ${SOURCES.join(', ')}`,
      );
    }
  }
  return { errors, files };
}

const { errors, files } = problemsOf(rootFromArgs());
finish(
  'connector-call-sources',
  errors,
  `${files} migration(s) re-create ${NAME} with all ${SOURCES.length} sources`,
);
