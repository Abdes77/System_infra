// The hourly pass of the results job (track TSI1, docs/design/part-44.md sections 5.5 and 10): the
// fleet tick queues `automations.results` for the tenants whose totals say that a counted unit of a
// trial is due. The daily schedule of the job does the others. At most 200 tenants a minute, in
// order of their ids; a pass begins an hour after the one before began. A tenant whose account is not
// open is left out, as the job would only be dropped (`account: 'drops'`), and takes no place of
// the 200. Its totals stay due, so the first pass after it opens again finds it.
//
// The cursor `<prefix>.automations.results` holds the pass, the last tenant queued, and when the
// last page was claimed. A page is claimed before it is sent and the position moves after it, so a
// process that dies in between leaves its page to the next minute: a tenant may be queued twice
// then (a second run finds nothing), never missed.
//
// The job is queued as an event of the tenant (`jobEvent`), written by the reach of its database (T12H;
// the tick's scope, `withTickReach`): this code runs
// inside the staff project's scheduled call too, and only a worker's lane or a drain opens the queue
// with its login (docs/contracts/tenancy.md 5.5, TS6BS14c). The worker of the tenant's own region
// dispatches it, and the write touches a dedicated database that sleeps, as every write does. A
// tenant whose last such event still waits gets no second one, so a worker that is away finds one a
// tenant, not one an hour; after a day a new one is written all the same. The tenants of a database that
// this process does not reach are passed over and the database is named (`leftOut`): a pass of a host
// that reaches it queues them, and the job's daily schedule in any case.
import {
  type Actor,
  type AuthDb,
  authDb,
  type BillingStageName,
  commitChange,
  getTenantDb,
  OUTBOX_TABLES,
  TenantReachOffError,
} from '@erp/db';
import { accountOpen, jobEvent } from '@erp/jobs';
import { AUTOMATIONS_RESULTS_JOB } from '@erp/server';
import { answerOf, fleetErrorCode } from '../fleet/budget.ts';
import { type CursorDbOption, updateCursor } from '../fleet/cursors.ts';
import type { FleetContext } from '../fleet/tick.ts';

export const RESULTS_PAGE = 200;
const MINUTE_MS = 60_000;
const PASS_EVERY_MS = 3_600_000;

export interface QueueResultsDeps extends CursorDbOption {
  /** Queues the job of a tenant; false when one waits already. Default: `queueJob`. */
  queue?: (tenantId: string) => Promise<boolean>;
}

interface PassState extends Record<string, unknown> {
  /** When the pass began. */
  start: string;
  /** The last tenant that was queued. */
  after: string | null;
  done: boolean;
  /** When the last page was claimed; it also names the claim. */
  at: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isTime = (value: unknown): value is string =>
  typeof value === 'string' && Number.isFinite(Date.parse(value));

function stateOf(old: Record<string, unknown> | null): PassState | null {
  if (!old) return null;
  const { start, after, done, at } = old;
  if (!isTime(start) || !isTime(at) || typeof done !== 'boolean') return null;
  if (after !== null && !(typeof after === 'string' && UUID.test(after))) return null;
  return { start, after, done, at };
}

const minuteOf = (ms: number) => Math.floor(ms / MINUTE_MS);

/**
 * The claim of a page at `now`, or null when none is due. A page per minute of the clock, not 60
 * seconds after the last one: ticks that come a little early would miss every second minute.
 */
function nextPage(old: PassState | null, now: Date): PassState | null {
  const at = now.toISOString();
  if (old && minuteOf(now.getTime()) <= minuteOf(Date.parse(old.at))) return null;
  if (old && !old.done) return { ...old, at };
  if (old && now.getTime() < Date.parse(old.start) + PASS_EVERY_MS) return null;
  return { start: at, after: null, done: false, at };
}

interface DueTenant extends Record<string, unknown> {
  id: string;
  database_id: string;
  status: 'active';
  stage: BillingStageName;
}
/** The next tenants with a due unit after `after`, whatever the state of their accounts. */
const dueTenants = (
  db: Pick<AuthDb, 'query'>,
  { now, tenantIds }: Pick<FleetContext, 'now' | 'tenantIds'>,
  after: string | null,
) =>
  db.query<DueTenant>(
    `select n.id::text as id, n.database_id, n.status, b.stage
       from (select n.id, n.database_id, n.status
               from platform.tenants n
              where n.status = 'active' and ($2::uuid is null or n.id > $2::uuid)
                and ($3::uuid[] is null or n.id = any($3::uuid[]))
                and n.id in (select t.tenant_id from platform.automation_totals t
                              where t.due_at < $1::text::timestamptz and t.counted > 0
                                and t.trial_id <> '00000000-0000-0000-0000-000000000000')
              order by n.id limit $4::int) n
      cross join lateral platform_api.billing_state(n.id) b
      order by n.id`,
    [now.toISOString(), after, tenantIds ? [...tenantIds] : null, RESULTS_PAGE],
  );

const SYSTEM: Actor = { userId: null, staffId: null, requestId: 'automations.results' };
const TOPIC = `job.${AUTOMATIONS_RESULTS_JOB}`;
/** Whether an event of the job, due within the last day, still waits in the tenant's outbox. */
const WAITS = `select ${OUTBOX_TABLES.map(
  (table) => `exists (select 1 from ${table} o
     where o.tenant_id = $1::uuid and o.topic = $2 and o.processed_at is null
       and o.available_at > now() - interval '1 day')`,
).join(' or ')} as waits`;

async function queueJob(tenantId: string): Promise<boolean> {
  const db = getTenantDb(tenantId);
  const [row] = await db.read((tx) => tx.query<{ waits: boolean }>(WAITS, [tx.tenantId, TOPIC]));
  if (row?.waits) return false;
  await commitChange(db, {
    actor: SYSTEM,
    action: 'automations.results.queue',
    object: { kind: 'tenant', id: tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => {},
    audit: () => ({}),
    events: () => [jobEvent(AUTOMATIONS_RESULTS_JOB, {})],
  });
  return true;
}

/**
 * Queues the next page when one is due, as long as `left` says that there is time. A tenant whose
 * database cannot be reached, or does not answer in 5 seconds (`answerOf`: the tick has other parts),
 * is counted and passed over: it has the next pass and the daily run.
 */
export async function queueResults(
  ctx: Pick<FleetContext, 'now' | 'cursorPrefix' | 'tenantIds' | 'leftOut'>,
  left: () => number,
  deps: QueueResultsDeps = {},
): Promise<{ queued: number; failed: number }> {
  const counts = { queued: 0, failed: 0 };
  if (left() <= 0) return counts;
  const name = `${ctx.cursorPrefix}.automations.results`;
  const claim = await updateCursor(name, (old) => nextPage(stateOf(old), ctx.now), deps);
  if (!claim) return counts;
  const { value: page } = claim;
  const db = deps.db ?? authDb('admin');
  const queue = deps.queue ?? queueJob;
  const unreachable = new Set<string>();
  const send = async (tenantId: string, databaseId: string): Promise<void> => {
    if (unreachable.has(databaseId)) {
      counts.failed += 1;
      return;
    }
    try {
      if (await answerOf(queue(tenantId))) counts.queued += 1;
    } catch (error) {
      if (error instanceof TenantReachOffError) ctx.leftOut?.(error.databaseId);
      const code = fleetErrorCode(error);
      counts.failed += 1;
      // One tenant that is gone or being moved says nothing about the others of its database.
      if (!code.startsWith('TENANT_')) unreachable.add(databaseId);
      console.error(`automations.results: not queued ${code}`);
    }
  };
  let { after } = page;
  let sent = 0;
  let done = false;
  // The first tenant is always done, so that every claim gets on.
  let first = true;
  const goesOn = () => first || (sent < RESULTS_PAGE && left() > 0);
  while (!done && goesOn()) {
    const tenants = await dueTenants(db, ctx, after);
    let passed = 0;
    for (const tenant of tenants) {
      if (!goesOn()) break;
      first = false;
      passed += 1;
      after = tenant.id;
      // The rule of the job runner and of the schedules.
      if (!accountOpen(tenant)) continue;
      sent += 1;
      await send(tenant.id, tenant.database_id);
    }
    done = passed === tenants.length && tenants.length < RESULTS_PAGE;
  }
  // Another process may have claimed the page again when this one took more than a minute.
  await updateCursor<PassState>(
    name,
    (old) => (stateOf(old)?.at === page.at ? { ...page, after, done } : null),
    deps,
  );
  return counts;
}
