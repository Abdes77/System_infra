// The walk over the tenants that lost the feature `experiments.core`, or are closed or gone, for the
// steps `closing` and `upkeep` of the tick (tick.ts); for `mend-index` over those that have it too.
// Which tenants have a test says the index on the platform side; what the tests are, only the tenant
// itself. No statement names both. A page also says who has the feature, so that those are passed by
// without a question each; whoever is visited is asked for again right before.
//
// Each tenant database has a walk of its own (T12HS04c), on the cursor `<step>:<database id>`, by a host
// that reaches it: one that does not leaves the position to a host that does. The tenants that are gone
// have no database; what is left of them is on the platform, and their walk, on the cursor `<step>`,
// runs on any host.
import { authDb, platformApi, TenantReachOffError } from '@erp/db';
import { reportableError, throttledReport } from '@erp/jobs';
import { reportError } from '@erp/server';
import { FLEET_STOP_MARGIN_MS, fleetErrorCode, STOPPED_FOR_BUDGET } from '../fleet/budget.ts';
import {
  databaseCursor,
  duePass,
  type PageState,
  readCursors,
  updateCursor,
} from '../fleet/cursors.ts';
import { type ReachOf, unreachedOf } from '../fleet/unreached.ts';
import { leftOf, paced } from './pace.ts';
import type { PlatformTickStep } from './tick.ts';

type StepContext = Parameters<PlatformTickStep['run']>[0];

const FEATURE = 'experiments.core';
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

/** The database of a tenant did not answer in time. */
class NoAnswer extends Error {
  readonly code = 'no_answer';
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

interface PageRow {
  id: string;
  /** The tenant has the feature and is not closed, by the function that decides it everywhere. */
  has: boolean;
}

/** What one walk is about: the tenants of a database, or, with null, those that are gone. */
type Scope = string | null;

/** The scopes in which a tenant has an index row (`openOnly`: one that is not `ended`). */
async function scopesWithRows(
  openOnly: boolean,
  only: readonly string[] | undefined,
): Promise<Set<Scope>> {
  const rows = await authDb('admin').query<{ id: string | null }>(
    `select distinct t.database_id as id
       from (select distinct i.tenant_id from platform.experiment_index i
              where ($1::boolean is false or i.state <> 'ended')
                and ($2::uuid[] is null or i.tenant_id = any($2::uuid[]))) x
       left join platform.tenants t on t.id = x.tenant_id`,
    [openOnly, only ? [...only] : null],
  );
  return new Set(rows.map((row) => row.id));
}

/**
 * The next tenants of `scope` with an index row, and whether there are more after them. With `look`
 * also who has the feature; else nobody is said to.
 */
async function pageAfter(
  scope: Scope,
  after: string | null,
  openOnly: boolean,
  only: readonly string[] | undefined,
  look: boolean,
): Promise<{ rows: PageRow[]; more: boolean }> {
  const size = look ? LOOK_SIZE : PAGE_SIZE;
  const rows = await authDb('admin').query<{ id: string; has: boolean }>(
    `select p.tenant_id::text as id,
            $5::text is not null and exists (
              select 1 from platform_api.tenant_runtime(p.tenant_id) r
               where r.status <> 'closed' and r.features ? $5::text) as has
       from (select distinct i.tenant_id from platform.experiment_index i
               left join platform.tenants t on t.id = i.tenant_id
              where ($1::uuid is null or i.tenant_id > $1::uuid)
                and ($2::boolean is false or i.state <> 'ended')
                and ($3::uuid[] is null or i.tenant_id = any($3::uuid[]))
                and t.database_id is not distinct from $6::text
              order by i.tenant_id limit $4) p
      order by p.tenant_id`,
    [after, openOnly, only ? [...only] : null, size + 1, look ? FEATURE : null, scope],
  );
  return { rows: rows.slice(0, size), more: rows.length > size };
}

export interface Walk {
  /** The name of the step, of its cursor and in its reports. */
  name: string;
  everySeconds: number;
  /** Only tenants with an index row that is not `ended`, or all with an index row. */
  openOnly: boolean;
  /** Also the tenants that have the feature. */
  withFeature?: boolean;
  /** As which role this process opens a tenant database; default `tenantReach`. */
  reachOf?: ReachOf;
  /** `left`: the budget ran out before all of the tenant was done, so the next tick begins with it. */
  visit(tenantId: string, ctx: StepContext): Promise<{ units: number; left?: boolean }>;
}

/** The scopes with a pass to begin or to go on with: who is gone, then the one waiting longest first. */
async function passesOf(
  cursorOf: (scope: Scope) => string,
  now: Date,
  everySeconds: number,
): Promise<{ scope: Scope; pass: PageState }[]> {
  const databases = await authDb('admin').query<{ id: string }>(
    'select id from platform.databases order by id',
  );
  const scopes: Scope[] = [null, ...databases.map((d) => d.id)];
  const held = await readCursors(scopes.map(cursorOf));
  const began = (scope: Scope): string => {
    const start = held.get(cursorOf(scope))?.start;
    return scope !== null && typeof start === 'string' ? start : '';
  };
  return scopes
    .flatMap((scope) => {
      const pass = duePass(held.get(cursorOf(scope)) ?? null, now, everySeconds);
      return pass ? [{ scope, pass }] : [];
    })
    .sort((x, y) =>
      began(x.scope) < began(y.scope) ? -1 : began(x.scope) > began(y.scope) ? 1 : 0,
    );
}

const saveAt = (cursor: string, state: PageState) => updateCursor<PageState>(cursor, () => state);

/**
 * One tick of the walk: the scopes that are due and reached from here, one after the other. The caller
 * holds the lease of the part, so the position is written after the
 * work: when the time ends the next tick goes on with the first tenant that was not done, and a
 * process that is killed leaves at most `SAVE_EVERY` visits to be made again, which does no harm. A
 * tenant that fails is reported and passed by until the next pass, and so are the others of a database
 * that does not answer: waiting for each would use up the budget of every step. A database this process
 * does not reach is named (`ctx.leftOut`) and its position stays, for a host that reaches it.
 *
 * What a page says of the feature only passes a tenant by; it never leads to a visit without the
 * answer of `tenant_runtime` right before. A walk of a day can wait and goes on at a later tick; a
 * shorter one closes the tests of who lost the feature, and goes on until the budget ends.
 */
export async function walkTenants(
  ctx: StepContext,
  walk: Walk,
): Promise<{ units: number; stopped?: 'budget' }> {
  const { name, everySeconds, openOnly } = walk;
  const base = `${ctx.cursorPrefix}.experiments.${name}`;
  const cursorOf = (scope: Scope) => (scope === null ? base : databaseCursor(base, scope));
  const due = await passesOf(cursorOf, ctx.now, everySeconds);
  if (due.length === 0) return { units: 0 };
  const inBudget = () => leftOf(ctx) >= FLEET_STOP_MARGIN_MS;
  const goesOn = everySeconds >= DAY_SECONDS ? paced(ctx, DAILY_LEAST_MS) : inBudget;
  // The first page asks the budget alone: a walk whose share began before it could spend all of it on
  // the page and visit nobody, tick after tick.
  if (!inBudget()) return { units: 0, stopped: STOPPED_FOR_BUDGET };

  const withRows = await scopesWithRows(openOnly, ctx.tenantIds);
  // Where nobody has a row the pass is over, and no database is asked for its reach.
  for (const { scope, pass } of due) {
    if (!withRows.has(scope)) await saveAt(cursorOf(scope), { ...pass, done: true });
  }
  const full = due.filter(({ scope }) => withRows.has(scope));
  const off = await unreachedOf(
    full.flatMap(({ scope }) => scope ?? []),
    walk.reachOf,
  );
  for (const databaseId of off) ctx.leftOut?.(databaseId);
  let units = 0;
  let first = true;
  for (const { scope, pass } of full) {
    if (scope !== null && off.includes(scope.toLowerCase())) continue;
    if (!first && !goesOn()) return { units, stopped: STOPPED_FOR_BUDGET };
    first = false;
    const done = await walkScope(ctx, walk, scope, cursorOf(scope), pass, goesOn);
    units += done.units;
    if (done.stopped) return { units, stopped: STOPPED_FOR_BUDGET };
  }
  return { units };
}

/** The walk through one scope, from where `pass` stands. */
async function walkScope(
  ctx: StepContext,
  { name, openOnly, withFeature = false, visit }: Walk,
  scope: Scope,
  cursor: string,
  pass: PageState,
  goesOn: () => boolean,
): Promise<{ units: number; stopped?: true }> {
  let { after } = pass;
  const save = (done: boolean) => saveAt(cursor, { start: pass.start, after, done });
  const silent = silentIn(cursor, pass.start);
  let units = 0;

  /** `later`: the budget ended before the tenant was done; `off`: its database is not reached any more. */
  const done = async (tenantId: string): Promise<'done' | 'later' | 'off'> => {
    const runtime = await platformApi('admin').tenant_runtime(tenantId);
    const has = runtime?.status !== 'closed' && runtime?.features.includes(FEATURE);
    if (has && !withFeature) return 'done';
    if (runtime && silent.has(runtime.databaseId)) return 'done';
    try {
      const visited = await visit(tenantId, ctx);
      units += visited.units;
      return visited.left ? 'later' : 'done';
    } catch (error) {
      if (error instanceof TenantReachOffError) {
        ctx.leftOut?.(error.databaseId);
        // One that moved since the page was read is passed by; the others of this database wait.
        return error.databaseId.toLowerCase() === scope?.toLowerCase() ? 'off' : 'done';
      }
      if (runtime && error instanceof NoAnswer) silent.add(runtime.databaseId);
      reportFailure(error, name, ` for the tenant ${tenantId}`);
      return 'done';
    }
  };

  for (;;) {
    const page = await pageAfter(scope, after, openOnly, ctx.tenantIds, !withFeature);
    let unsaved = 0;
    for (const { id, has } of page.rows) {
      if (!has) {
        if (unsaved === SAVE_EVERY) {
          await save(false);
          unsaved = 0;
        }
        const how = goesOn() ? await done(id) : 'later';
        if (how !== 'done') {
          await save(false);
          return how === 'off' ? { units } : { units, stopped: true };
        }
        unsaved += 1;
      }
      after = id;
    }
    if (page.rows.length === 0) {
      await save(true);
      return { units };
    }
    if (!goesOn()) {
      await save(false);
      return { units, stopped: true };
    }
    if (!page.more) {
      await save(true);
      return { units };
    }
    await save(false);
  }
}
