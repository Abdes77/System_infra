// The walk over the tenants that lost the feature `experiments.core`, or are closed or gone, for the
// steps `closing` and `upkeep` of the tick (tick.ts); for `mend-index` over those that have it too.
// Which tenants have a test says the index on the platform side; what the tests are, only the tenant
// itself. No statement names both.
import { authDb, platformApi } from '@erp/db';
import { reportableError, throttledReport } from '@erp/jobs';
import { reportError } from '@erp/server';
import { ExperimentError, testKind } from '@erp/server/experiments';
import { FLEET_STOP_MARGIN_MS, fleetErrorCode, STOPPED_FOR_BUDGET } from '../fleet/budget.ts';
import { duePass, type PageState, readCursor, updateCursor } from '../fleet/cursors.ts';
import type { PlatformTickStep } from './tick.ts';

type StepContext = Parameters<PlatformTickStep['run']>[0];

const FEATURE = 'experiments.core';
/** Tenants a page holds. */
const PAGE_SIZE = 100;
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

async function pageAfter(
  after: string | null,
  openOnly: boolean,
  only: readonly string[] | undefined,
): Promise<string[]> {
  const rows = await authDb('admin').query<{ id: string }>(
    `select distinct i.tenant_id::text as id, i.tenant_id from platform.experiment_index i
      where ($1::uuid is null or i.tenant_id > $1::uuid)
        and ($2::boolean is false or i.state <> 'ended')
        and ($3::uuid[] is null or i.tenant_id = any($3::uuid[]))
      order by i.tenant_id limit $4`,
    [after, openOnly, only ? [...only] : null, PAGE_SIZE],
  );
  return rows.map((row) => row.id);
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
 * work: when the budget ends the next tick goes on with the first tenant that was not done, and a
 * process that is killed leaves its page to be walked again, which does no harm. A tenant that fails
 * is reported and passed by until the next pass, and so are the others of a database that does not
 * answer: waiting for each would use up the budget of every step.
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
    updateCursor<PageState>(cursor, () => ({ start: pass.start, after, done }));
  const enough = () => ctx.left() >= FLEET_STOP_MARGIN_MS;
  const silent = new Set<string>();
  let units = 0;

  /** False when the budget ended before the tenant was done. */
  const done = async (tenantId: string): Promise<boolean> => {
    if (!enough()) return false;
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

  while (enough()) {
    const page = await pageAfter(after, openOnly, ctx.tenantIds);
    if (page.length === 0) {
      await save(true);
      return { units };
    }
    for (const tenantId of page) {
      if (!(await done(tenantId))) {
        await save(false);
        return { units, stopped: STOPPED_FOR_BUDGET };
      }
      after = tenantId;
    }
    await save(false);
  }
  return { units, stopped: STOPPED_FOR_BUDGET };
}
