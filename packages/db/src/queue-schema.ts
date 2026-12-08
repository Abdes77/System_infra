// The SQL of the job queue's schema (decision 016, docs/design/part-02.md section 2.1), taken from
// the pinned pg-boss package. Only the migration `migrations/tenant/0200_jobs_queue.sql` uses it:
// no process runs pg-boss's own migration or any other DDL at run time. This file is not exported
// from the package entry, so an API process never loads pg-boss.
import { getConstructionPlans } from 'pg-boss';

/** The version of pg-boss the migration file comes from (the catalog pin). */
export const QUEUE_SCHEMA_SOURCE_VERSION = '12.41.0';

const header = `-- Source: npm package pg-boss ${QUEUE_SCHEMA_SOURCE_VERSION} (MIT), getConstructionPlans('pgboss', { createSchema: true }).
-- Generated, never edited by hand. The plan's own BEGIN and COMMIT are removed: the migrator runs
-- this file in one transaction and records it in that transaction.
-- To regenerate, after changing the pinned version:
--   pnpm exec tsx -e "import { writeFileSync } from 'node:fs'; import { queueSchemaSql } from './packages/db/src/queue-schema.ts'; writeFileSync('packages/db/migrations/tenant/0200_jobs_queue.sql', queueSchemaSql())"
-- A new pg-boss schema version is a new migration (additive), never an edit of this file.
`;

/** The text of migration 0200: a header comment, then the plan without `BEGIN;` and `COMMIT;`. */
export function queueSchemaSql(): string {
  const plan = getConstructionPlans('pgboss', { createSchema: true }).trim();
  if (!plan.startsWith('BEGIN;') || !plan.endsWith('COMMIT;')) {
    throw new Error(
      'pg-boss getConstructionPlans no longer starts with BEGIN; and ends with COMMIT;',
    );
  }
  const body = plan.slice('BEGIN;'.length, plan.length - 'COMMIT;'.length).trim();
  return `${header}\n${body}\n`;
}
