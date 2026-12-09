// The online steps in the upgrade rehearsal (docs/design/part-04.md 9, K4): what
// `pnpm db:online --target rehearsal` left in `meta.online_steps` of the rehearsal database, read
// as plain lines, and whether the steps of this release (the two of the configuration storage
// and the default legal entity of part 14) ran to their end with no tenant failed or skipped.
// The rehearsal stops without a `K4_RESULT` line when they did not.
import { psql } from '../db/lib.mjs';

/**
 * The steps the rehearsal requires: rows per object (0400), overrides as patches (0401), every
 * tenant's default legal entity (1415).
 */
export const REQUIRED_STEPS = [
  '0400_config_object_rows',
  '0401_config_overrides',
  '1415_money_default_entity',
];

/**
 * The steps of earlier releases: the ids, in file order, that come before the first of
 * `required`. The rehearsal runs them to their end before the load starts, as the release before
 * left them (tools/rehearse/online-earlier.ts), so that only the steps of this release run under
 * load and the load is not kept going by their waits (0101 waits 60 seconds by its rule).
 */
export function earlierSteps(ids, required = REQUIRED_STEPS) {
  const first = [...required].sort()[0];
  return [...ids].sort().filter((id) => first === undefined || id < first);
}

/**
 * The rows of `meta.online_steps` from the lines `id|status|state` psql prints (`-At`); `state`
 * is JSON text or `null`.
 */
export function parseOnlineSteps(text) {
  return text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => {
      const [id, status, ...rest] = line.split('|');
      const raw = rest.join('|');
      return { id, status, state: raw === '' || raw === 'null' ? null : JSON.parse(raw) };
    });
}

/** What is wrong with the steps' rows: a step missing or not done, a tenant failed or skipped. */
export function onlineProblems(rows, required = REQUIRED_STEPS) {
  const problems = [];
  for (const id of required) {
    const row = rows.find((r) => r.id === id);
    if (!row) {
      problems.push(`${id} did not run`);
      continue;
    }
    if (row.status !== 'done') problems.push(`${id} is ${row.status}, not done`);
    for (const key of ['failed', 'skipped']) {
      const list = Array.isArray(row.state?.[key]) ? row.state[key] : [];
      for (const t of list) problems.push(`${id}: tenant ${t.tenantId} ${key}: ${t.reason}`);
    }
  }
  return problems;
}

/** The rows of `meta.online_steps` in a database (as the local superuser, like the rehearsal). */
export function readOnlineSteps(database) {
  return parseOnlineSteps(
    psql(`select id, status, coalesce(state::text, 'null') from meta.online_steps order by id`, {
      db: database,
    }),
  );
}
