// The row of a case unit in `tenant.automation_units` (track TSI1, docs/design/part-44.md sections
// 5.2 and 6, autobuild/archive/TSI1/steps/TSI1-contract.md C): what a run of a version did, written inside the
// automation's own transaction. A write that fails is undone up to a savepoint and logged, and the
// automation's change goes on.
import type { Change, Json, TenantWriteTx } from '@erp/db';
import type { PickedVersion, UnitOutcome } from './contract.ts';
import { AutomationFault, logFault } from './memory.ts';
import { automationByKey } from './registry.ts';

export const NO_TRIAL = '00000000-0000-0000-0000-000000000000';

/** The row a run writes to. */
export interface UnitTarget {
  key: string;
  unit: string;
  number: number;
  trialId: string;
  arm: 'new' | 'old' | null;
  stage: number;
}

/** What a run adds to its row, beside the run itself. */
export interface UnitCounts {
  failures: number;
  touches: number;
  mosts: number;
  tokens: number;
}

const VALUES = 'erp.automation_note';
/** The longest the write may hold up the transaction it is in; another run may hold the row. */
const STATEMENT_MS = 2_000;

/**
 * A block that runs one statement in a savepoint of its own (what `exception` is in PL/pgSQL). The
 * savepoint is not one of this process because the driver ends a transaction in which any statement
 * failed, also after a rollback to a savepoint. The statement is a constant of this file: it takes
 * its values from `v` and leaves its answer in `r`.
 */
const block = (statement: string): string => `do $note$
declare
  v pg_catalog.jsonb;
  r pg_catalog.text;
begin
  v := current_setting('${VALUES}')::pg_catalog.jsonb;
  ${statement};
  perform set_config('${VALUES}', 'ok ' || coalesce(r, ''), true);
exception when query_canceled or others then
  perform set_config('${VALUES}', 'failed ' || sqlstate, true);
end
$note$`;

/**
 * Runs a block with its values and answers what the statement left. Rejects with an
 * `AutomationFault` when the statement failed: it is undone then, and the transaction goes on as if
 * nothing had been tried. Any other rejection says that the transaction itself is over.
 */
async function runBlock(tx: TenantWriteTx, text: string, values: Json): Promise<string> {
  // The subquery is read before the outer select sets the new limit.
  const [limit] = await tx.query<{ before: string }>(
    `select s.before, set_config('statement_timeout', $1, true) as set,
            set_config('${VALUES}', $2, true) as given
       from (select current_setting('statement_timeout') as before offset 0) s`,
    [`${STATEMENT_MS}ms`, JSON.stringify(values)],
  );
  await tx.query(text);
  const [answer] = await tx.query<{ answer: string }>(
    `select current_setting('${VALUES}') as answer, set_config('statement_timeout', $1, true) as set`,
    [limit?.before ?? '0'],
  );
  const [, state, rest = ''] = /^(ok|failed) (.*)$/.exec(answer?.answer ?? '') ?? [];
  if (state !== 'ok') throw new AutomationFault(rest || 'error');
  return rest;
}

const UPSERT = block(`
  insert into tenant.automation_units as u
    (tenant_id, key, unit, number, trial_id, arm, stage, runs, failures, touches, mosts, tokens,
     last_run, updated_at)
  select x.tenant, x.key, x.unit, x.number, x.trial, x.arm, x.stage, x.runs, x.failures, x.touches,
         x.mosts, x.tokens, x.run, now()
    from jsonb_to_record(v) as x(tenant uuid, key text, unit text, number int, trial uuid, arm text,
           stage int, runs int, failures int, touches int, mosts int, tokens bigint, run uuid)
  on conflict (tenant_id, key, unit, number, trial_id) do update set
    runs = u.runs + excluded.runs,
    failures = u.failures + excluded.failures,
    touches = u.touches + excluded.touches,
    mosts = u.mosts + excluded.mosts,
    tokens = u.tokens + excluded.tokens,
    last_run = excluded.last_run,
    updated_at = excluded.updated_at
  returning to_char(u.began_at at time zone 'UTC', 'YYYY-MM-DD') into r`);

/**
 * Adds one run to the row of the unit, which it writes when there is none, and answers the UTC day
 * on which the unit began. In a row with an arm (a trial) the run, its failure, touches and mosts
 * are added only when the version was `counted`, that is, the one of the unit's arm; the tokens
 * and `last_run` always. Every run it adds raises `runs`, and with it the `seq` of the totals.
 * Rejects as `runBlock` does.
 */
export function writeUnit(
  tx: TenantWriteTx,
  unit: UnitTarget,
  run: { id: string; counted: boolean },
  counts: UnitCounts,
): Promise<string> {
  const adds = unit.arm === null || run.counted;
  return runBlock(tx, UPSERT, {
    tenant: tx.tenantId,
    key: unit.key,
    unit: unit.unit,
    number: unit.number,
    trial: unit.trialId,
    arm: unit.arm,
    stage: unit.stage,
    runs: adds ? 1 : 0,
    failures: adds ? counts.failures : 0,
    touches: adds ? counts.touches : 0,
    mosts: adds ? counts.mosts : 0,
    tokens: counts.tokens,
    run: run.id,
  });
}

/** `write`, whose fault is one log line and null; the transaction goes on. */
export async function orLogged(
  tx: TenantWriteTx,
  key: string,
  write: Promise<string>,
): Promise<string | null> {
  try {
    return await write;
  } catch (error) {
    if (!(error instanceof AutomationFault)) throw error;
    logFault('note_failed', { key, tenantId: tx.tenantId }, error);
    return null;
  }
}

/** The change, whose `apply` ends with the row of the unit (`noteRun`). */
export function noted<T>(
  change: Change<T>,
  v: PickedVersion,
  outcome: UnitOutcome | ((result: T) => UnitOutcome),
): Change<T> {
  return Object.create(change, {
    apply: {
      configurable: true,
      enumerable: true,
      writable: true,
      value: async (tx: TenantWriteTx): Promise<T> => {
        const result = await change.apply(tx);
        await v.noteRun(tx, typeof outcome === 'function' ? outcome(result) : outcome);
        return result;
      },
    },
  }) as Change<T>;
}

const QUIET = block(`
  update tenant.automation_units u
     set quiet = array_append(u.quiet, v ->> 'reason'), updated_at = now()
    from (select number, trial_id from tenant.automation_units
           where tenant_id = (v ->> 'tenant')::uuid and key = v ->> 'key' and unit = v ->> 'unit'
           order by began_at desc, number desc, trial_id desc limit 1) newest
   where u.tenant_id = (v ->> 'tenant')::uuid and u.key = v ->> 'key' and u.unit = v ->> 'unit'
     and u.number = newest.number and u.trial_id = newest.trial_id
     and not (v ->> 'reason') = any(u.quiet)
     and now() < u.began_at + (v ->> 'hours')::float8 * interval '1 hour'`);

/**
 * A quiet ending (a stop, a take-over), called in the transaction that stores it, in a run or
 * between two: once per unit and reason, in the unit's newest row. Nothing when the unit has not
 * begun or its early figure is finished (the last one, when it has several).
 */
export async function noteQuiet(
  tx: TenantWriteTx,
  key: string,
  unit: string,
  reason: string,
): Promise<void> {
  const def = automationByKey(key)?.def;
  if (!def?.quietEnds?.includes(reason)) {
    throw new TypeError(`noteQuiet "${key}": the automation has no such quiet ending`);
  }
  const hours = Math.max(...def.figures.filter((f) => f.early).map((f) => f.after));
  await orLogged(tx, key, runBlock(tx, QUIET, { tenant: tx.tenantId, key, unit, reason, hours }));
}
