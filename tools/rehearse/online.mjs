// The online steps in the upgrade rehearsal (docs/design/part-04.md 9, K4): what
// `pnpm db:online --target rehearsal` left in `meta.online_steps` of the rehearsal database, read
// as plain lines, and whether the steps of this release (the move to the split record tables of
// track T02B, the two of track T03, the two of the configuration storage, the switch of the audit log of track T11A and the default legal entity of part 14) ran to their end with no tenant failed or skipped. The rehearsal stops without a `K4_RESULT` line when they did not.
import { psql } from '../db/lib.mjs';

/**
 * The steps of this release the rehearsal requires: the move to the split record tables (0250,
 * track T02B), the history and the links of existing records (0300, 0301, track T03), rows per
 * object (0400), overrides as patches (0401), the switch of the audit log to the dated tables
 * (1150, track T11A), every tenant's default legal entity (1415, track T14E).
 */
export const REQUIRED_STEPS = [
  '0250_records_split',
  '0300_record_versions',
  '0301_record_links',
  '0400_config_object_rows',
  '0401_config_overrides',
  '1150_logs_switch',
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

/**
 * The default entities of step 1415 (track T14E), from two separate reads, never one joining the
 * platform and tenant schemas: `active` (the active tenants' ids) and `withDefault` (the tenant
 * ids of the default rows of `tenant.legal_entities`). Before the step runs under load every
 * active tenant must lack its default entity, so the step does real work for each (the release
 * before either has no `tenant.legal_entities`, or the rehearsal deleted the seeded rows); after
 * it every active tenant must have one. Returns the problems, none when the stage holds.
 */
export function defaultEntityProblems(stage, active, withDefault) {
  if (active.length === 0) return ['there is no active tenant'];
  const has = new Set(withDefault);
  if (stage === 'before') {
    const already = active.filter((id) => has.has(id));
    return already.length === 0
      ? []
      : [`active tenants with a default entity before step 1415: ${already.join(', ')}`];
  }
  if (stage === 'after') {
    const missing = active.filter((id) => !has.has(id));
    return missing.length === 0
      ? []
      : [`active tenants without a default entity: ${missing.join(', ')}`];
  }
  throw new Error(`unknown stage "${stage}"`);
}
