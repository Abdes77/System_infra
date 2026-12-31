// The walk over the tenants that lost the feature `experiments.core`, or are closed or gone, for the
// steps `closing` and `upkeep` of the tick (tick.ts); for `mend-index` over those that have it too.
// Which tenants have a test says the index on the platform side; what the tests are, only the tenant
// itself. No statement names both. A page also says who has the feature, so that those are passed by
// without a question each; whoever is visited is asked for again right before.
import { authDb, platformApi } from '@erp/db';
import { reportableError, throttledReport } from '@erp/jobs';
import { reportError } from '@erp/server';
import { ExperimentError, testKind } from '@erp/server/experiments';
import { FLEET_STOP_MARGIN_MS, fleetErrorCode, STOPPED_FOR_BUDGET } from '../fleet/budget.ts';
import { duePass, type PageState, readCursor } from '../fleet/cursors.ts';
import { leftOf, paced } from './pace.ts';
import type { PlatformTickStep } from './tick.ts';

type StepContext = Parameters<PlatformTickStep['run']>[0];

export const FEATURE = 'experiments.core';
/** Tenants a page holds, when each of them is visited. */
const PAGE_SIZE = 100;
/** Tenants a page holds that also says who has the feature: most of them are only passed by. */
const LOOK_SIZE = 500;
/** So many tenants are visited at most before the position is written. */
const SAVE_EVERY = 100;
const DAY_SECONDS = 86_400;
/** What a walk of a day has in each tick, however full it is. */
const DAILY_LEAST_MS = 50;
/** A tenant's database that gave no answer after this long does not answer. */
const ANSWER_MS = 5_000;

/**
 * The kinds whose tests of the platform a step looks at; null: all. All test files share one
 * database, so a run for some tenants that names no kinds is a software test and looks at none.
 */
export const kindsOf = ({
  kinds,
  tenantIds,
}: Pick<StepContext, 'kinds' | 'tenantIds'>): readonly string[] | null =>
  kinds ?? (tenantIds ? [] : null);

/** The code of what `answerOf` waited for in vain. */
export const NO_ANSWER = 'no_answer';
/** Something, most of all the database of a tenant, did not answer in time. */
class NoAnswer extends Error {
  readonly code = NO_ANSWER;
}

/** What `read` answers, or `NoAnswer`: a database that hangs must not hold up the whole tick. */
export async function answerOf<T>(read: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new NoAnswer('no answer')), ANSWER_MS);
  });
  try {
    return await Promise.race([read, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** By cursor: the databases that did not answer in the pass that begins at `start`. */
const silences = new Map<string, { start: string; databases: Set<string> }>();

/**
 * Kept from tick to tick, in the process only: a pass of many ticks would else wait for the same database
 * in each of them. Whoever is passed by because of it is visited in the next pass.
 */
function silentIn(cursor: string, start: string): Set<string> {
  const kept = silences.get(cursor);
  if (kept?.start === start) return kept.databases;
  const databases = new Set<string>();
  silences.set(cursor, { start, databases });
  return databases;
}

/**
 * A part of a `with` whose statement must read from it: the commit of that statement does not wait until the disk
 * has it. That wait is a third of a millisecond, and was up to 321 ms on a disk that was busy. Only for a note
 * whose loss does no harm: when the server of the database dies, the last ones before that may be gone, and the
 * work they were about is done again. Whoever reads sees such a note at once, like any other.
 */
export const UNFLUSHED = `unflushed as materialized (
       select set_config('synchronous_commit', 'off', true))`;

/** Writes where a step of the tick stands. The caller holds the lease of the part: the last one to write wins. */
export async function notePosition(
  cursor: string,
  position: Readonly<Record<string, unknown>>,
): Promise<void> {
  await authDb('admin').query(
    `with ${UNFLUSHED}
     insert into platform.job_cursors (name, cursor) select $1, $2 from unflushed
     on conflict (name) do update set cursor = excluded.cursor, updated_at = now()`,
    [cursor, JSON.stringify(position)],
  );
}

/** Reports a failure by a code and `where`, which names ids only; answers the code. */
export function reportFailure(error: unknown, step: string, where = ''): string {
  const code = fleetErrorCode(error);
  const message = `experiments tick: ${step} failed${where} (${code})`;
  console.error(message);
  throttledReport(
    reportError,
    `experiments.tick:${step}:${code}`,
    reportableError(error, message),
    { requestId: 'experiments.tick' },
  );
  return code;
}

/** Nobody here can move or check a test whose kind this process does not know; each kind is said once. */
export function reportUnknownKinds(step: string, tests: readonly { kind: string }[]): void {
  for (const kind of new Set(tests.map((test) => test.kind))) {
    if (testKind(kind)) continue;
    reportFailure(new ExperimentError('unknown_kind'), step, ` for the kind ${kind}`);
  }
}

interface PageRow {
  id: string;
  /** The tenant has the feature and is not closed, by the function that decides it everywhere. */
  has: boolean;
}

/** The next tenants with an index row. With `look` also who has the feature; else nobody is said to. */
async function pageAfter(
  after: string | null,
  openOnly: boolean,
  only: readonly string[] | undefined,
  look: boolean,
): Promise<PageRow[]> {
  return authDb('admin').query<{ id: string; has: boolean }>(
    `select p.tenant_id::text as id,
            $5::text is not null and exists (
              select 1 from platform_api.tenant_runtime(p.tenant_id) r
               where r.status <> 'closed' and r.features ? $5::text) as has
       from (select distinct i.tenant_id from platform.experiment_index i
              where ($1::uuid is null or i.tenant_id > $1::uuid)
                and ($2::boolean is false or i.state <> 'ended')
                and ($3::uuid[] is null or i.tenant_id = any($3::uuid[]))
              order by i.tenant_id limit $4) p
      order by p.tenant_id`,
    [after, openOnly, only ? [...only] : null, look ? LOOK_SIZE : PAGE_SIZE, look ? FEATURE : null],
  );
}

export interface Walk {
  /** The name of the step, of its cursor and in its reports. */
  name: string;
  everySeconds: number;
  /** Only tenants with an index row that is not `ended`, or all with an index row. */
  openOnly: boolean;
  /** Also the tenants that have the feature. */
  withFeature?: boolean;
  /** `left`: the budget ran out before all of the tenant was done, so the next tick begins with it. */
  visit(tenantId: string, ctx: StepContext): Promise<{ units: number; left?: boolean }>;
}

/**
 * One tick of the walk. The caller holds the lease of the part, so the position is written after the
 * work: when the time ends the next tick goes on with the first tenant that was not done, and a
 * process that is killed leaves at most `SAVE_EVERY` visits to be made again, which does no harm. A
 * tenant that fails is reported and passed by until the next pass, and so are the others of a database
 * that does not answer: waiting for each would use up the budget of every step.
 *
 * What a page says of the feature only passes a tenant by; it never leads to a visit without the
 * answer of `tenant_runtime` right before. A walk of a day can wait and goes on at a later tick; a
 * shorter one closes the tests of who lost the feature, and goes on until the budget ends.
 */
export async function walkTenants(
  ctx: StepContext,
  { name, everySeconds, openOnly, withFeature = false, visit }: Walk,
): Promise<{ units: number; stopped?: 'budget' }> {
  const cursor = `${ctx.cursorPrefix}.experiments.${name}`;
  const pass = duePass(await readCursor(cursor), ctx.now, everySeconds);
  if (pass === null) return { units: 0 };
  let { after } = pass;
  const save = (done: boolean) =>
    notePosition(cursor, { start: pass.start, after, done } satisfies PageState);
  const inBudget = () => leftOf(ctx) >= FLEET_STOP_MARGIN_MS;
  const goesOn =
    everySeconds >= DAY_SECONDS ? paced(ctx, DAILY_LEAST_MS, { givesWay: true }) : inBudget;
  const silent = silentIn(cursor, pass.start);
  let units = 0;

  /** False when the budget ended before the tenant was done. */
  const done = async (tenantId: string): Promise<boolean> => {
    const runtime = await platformApi('admin').tenant_runtime(tenantId);
    const has = runtime?.status !== 'closed' && runtime?.features.includes(FEATURE);
    if (has && !withFeature) return true;
    if (runtime && silent.has(runtime.databaseId)) return true;
    try {
      const visited = await visit(tenantId, ctx);
      units += visited.units;
      return !visited.left;
    } catch (error) {
      if (runtime && error instanceof NoAnswer) silent.add(runtime.databaseId);
      reportFailure(error, name, ` for the tenant ${tenantId}`);
      return true;
    }
  };

  // The first page asks the budget alone: a walk whose share began before it could spend all of it on
  // the page and visit nobody, tick after tick.
  for (let more = inBudget(); more; more = goesOn()) {
    const page = await pageAfter(after, openOnly, ctx.tenantIds, !withFeature);
    if (page.length === 0) {
      await save(true);
      return { units };
    }
    let unsaved = 0;
    for (const { id, has } of page) {
      if (!has) {
        if (unsaved === SAVE_EVERY) {
          await save(false);
          unsaved = 0;
        }
        if (!goesOn() || !(await done(id))) {
          await save(false);
          return { units, stopped: STOPPED_FOR_BUDGET };
        }
        unsaved += 1;
      }
      after = id;
    }
    await save(false);
  }
  return { units, stopped: STOPPED_FOR_BUDGET };
}
