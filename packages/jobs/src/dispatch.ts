// One dispatch pass (docs/design/part-02.md sections 2.2 to 2.5 and 4, "One dispatch pass"):
// due pointers of `jobs.due` become queue jobs. The dispatcher reads no tenant table. Every queue
// job it sends carries the tenant and the outbox id of the pointer it came from, so one tenant's
// pointer never becomes another tenant's job; the runner reads the event inside that tenant. A
// pointer is deleted only after its jobs are sent. A pointer is a hint; the durable row decides.
//
// Two builds alive (T08ES16b): during a deploy the old and the new build dispatch at once, and
// their subscribers of a topic may differ. While more than one build is alive, a pointer of an
// event topic (not `job.<name>`) is sent to this build's subscribers and kept: it comes back after
// 60 seconds and every live build's dispatcher sends it to its own subscribers in turn. The runner
// (`run.ts`) closes no such event meanwhile; once one build is left, its dispatcher sends the
// pointer to its subscribers and deletes it, and those runs close the event (`tenant.jobs_done`
// keeps each job to one effect).
//
// A gated job (`gated`, registry.ts; T15US05a) is left out for a tenant known to lack its feature
// (`gate.ts`: the platform's `tenant_runtime`, still no tenant table), and the event's other jobs
// carry its name in `without`, so that their runs do not wait for it. Nothing is left out:
//   - while another build is or may be alive: a build from before `without` refuses such data;
//   - for a pointer claimed before: an earlier pass may have queued the job already.
// Sent is always the oldest pointer whose tenant is decided (not asked, or answered): a tenant
// without an answer keeps back no job of another, and the order stays that of the events. Tenant
// after tenant would be wrong: a claim of several jobs looks at the oldest ones only and then keeps
// the tenant limit, so a block of one tenant's jobs lets the others wait behind it.
//
// A job sent to queue `staff` is another worker's, whose lane of a dedicated database may sleep
// (TS6CS09b): the pointer it came from may have been written without a touch, so the pass sends one
// (`touchDatabase`, which does nothing for a shared database) and does not wait for it.
import { touchDatabase } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  type ClaimedPointer,
  MAX_CLAIM,
  parseQueueData,
  type Queue,
  type QueueJobData,
  SETTLE_JOB,
  type WorkQueueName,
} from '@erp/db/queue';
import { askTenants, GATE_LIMIT_MS, type Lacks } from './gate.ts';
import { type JobDef, STAFF_PREFIX, subscribersOf } from './registry.ts';

/** Claims of a `job.<name>` pointer nobody can send before it becomes a final failure. */
export const DISPATCH_MAX_TRIES = 10;
/** The window, in seconds, in which `liveBuilds` counts a build as alive. */
export const LIVE_BUILD_SECONDS = 90;

const JOB_TOPIC = 'job.';
/** The job of a failure whose pointer names no valid job (the dead consumer's name too). */
const UNKNOWN_JOB = '@unknown';
const UNKNOWN_MESSAGE = 'No build that dispatched the event knows this job.';
const REFUSED_MESSAGE = 'The queue refused the data of this job.';

/**
 * True while more than one build is alive: `queue.liveBuilds` within `LIVE_BUILD_SECONDS`, counting
 * only the rows of `workerIds` when given ([] counts none: tests). With `ownBuild`, also true when
 * that build is not among them: the process has left (it is stopping) or its heartbeat is late,
 * so another build may be the one alive.
 */
export async function buildsOverlap(
  queue: Pick<Queue, 'liveBuilds'>,
  workerIds?: readonly string[],
  ownBuild?: string | null,
): Promise<boolean> {
  const builds = await queue.liveBuilds(LIVE_BUILD_SECONDS, workerIds ? { ids: workerIds } : {});
  if (builds.length > 1) return true;
  return typeof ownBuild === 'string' && !builds.includes(ownBuild);
}

export interface DispatchOptions {
  /** Claim only pointers of these tenants (tests share one database). */
  tenantIds?: readonly string[];
  /** Count only the builds of these `jobs.workers` rows; [] counts none (tests). */
  workerIds?: readonly string[];
  /** The build of this process; without it a gated job is left out only while no build is alive. */
  build?: string | null;
  /** How long the pass asks tenants about gated jobs (default `GATE_LIMIT_MS`; tests pass less). */
  gateLimitMs?: number;
}

/** What one pass did, counted in pointers except `sent` and `duplicates` (queue jobs). */
export interface DispatchCounts {
  /** Pointers claimed. */
  claimed: number;
  /** Queue jobs sent. */
  sent: number;
  /** Sends that queued nothing because the same job waits or runs already (one per key). */
  duplicates: number;
  /** Pointers handed to an `@settle` job. */
  settled: number;
  /** Pointers that became a row of `jobs.failures`. */
  failed: number;
  /**
   * Pointers left for a later pass (they are due again after 60 seconds), among them those sent
   * and kept while more than one build is alive.
   */
  left: number;
  /** Pointers deleted. */
  deleted: number;
}

/** True when the queue takes `job` as a job name. */
function sendableName(job: string): boolean {
  try {
    parseQueueData({ v: 1, job, tenantId: newId(), ref: null, n: 0 });
    return true;
  } catch {
    return false;
  }
}

/**
 * The data of a job for pointer `p`: its tenant and its outbox id, and the jobs of the event that
 * were left out, when there are any.
 */
const dataOf = (p: ClaimedPointer, job: string, without: string[] = []): QueueJobData => ({
  v: 1,
  job,
  tenantId: p.tenantId,
  ref: p.outboxId,
  n: 0,
  ...(without.length > 0 ? { without } : {}),
});

/** True when pointer `p` is of an event that a gated job takes. */
const hasGated = (p: ClaimedPointer): boolean =>
  !p.topic.startsWith(JOB_TOPIC) && subscribersOf(p.topic).some((job) => job.gated);

/** Why a pointer could not be sent: its job is unknown, or the queue refused the data. */
type Unsent = { code: 'unknown_job' | 'bad_data'; queue: WorkQueueName; job: string };

/**
 * Claims up to 500 due pointers (only of `tenantIds` when given) and turns each into one queue
 * job per job subscribed to its topic, with the pointer's tenant and outbox id; deletes the
 * pointers it handled. `job.staff.<…>` goes to queue `staff` whether this process knows the job
 * or not. Another `job.<name>` nobody here takes stays for a later build, and after 10 claims
 * becomes a failure `unknown_job`. Pointers of other topics without a subscriber become one
 * `@settle` job per tenant, unless more than one build is alive (another build may take them).
 * While more than one build is alive, a pointer of another topic with subscribers is sent and
 * kept, so the other build sends it to its subscribers too. A gated job is left out for a tenant
 * without its feature (see the top); an event left with no job is settled like one without a
 * subscriber.
 */
export async function dispatchOnce(
  queue: Queue,
  options: DispatchOptions = {},
): Promise<DispatchCounts> {
  const { tenantIds, workerIds, build } = options;
  const pointers = await queue.claimDue(MAX_CLAIM, tenantIds ? { tenantIds } : {});
  const counts: DispatchCounts = {
    claimed: pointers.length,
    sent: 0,
    duplicates: 0,
    settled: 0,
    failed: 0,
    left: 0,
    deleted: 0,
  };
  const handled: string[] = [];
  let sentToStaff = false;
  // tenant id -> its pointers that no job takes
  const unsubscribed = new Map<string, ClaimedPointer[]>();
  // Asked once per pass, after the claim: every claimed event was written before it.
  let alive: readonly string[] | undefined;
  const liveBuilds = async (): Promise<readonly string[]> => {
    alive ??= await queue.liveBuilds(LIVE_BUILD_SECONDS, workerIds ? { ids: workerIds } : {});
    return alive;
  };
  const overlapping = async (): Promise<boolean> => (await liveBuilds()).length > 1;
  /** True when this build, and no other, is alive (or none is known: tests, a local run). */
  const alone = async (): Promise<boolean> =>
    (await liveBuilds()).every((b) => b === build) &&
    (typeof build !== 'string' || (await liveBuilds()).length > 0);

  const send = async (name: WorkQueueName, data: QueueJobData): Promise<void> => {
    if ((await queue.send(name, data)) === null) counts.duplicates++;
    else {
      counts.sent++;
      if (name === 'staff') sentToStaff = true;
    }
  };

  /** A pointer nobody can send: left, or after 10 claims a failure and deleted. */
  const unsent = async (p: ClaimedPointer, why: Unsent): Promise<void> => {
    if (p.tries < DISPATCH_MAX_TRIES) {
      counts.left++;
      return;
    }
    await queue.failures.add({
      id: newId(),
      queue: why.queue,
      job: sendableName(why.job) ? why.job : UNKNOWN_JOB,
      tenantId: p.tenantId,
      outboxId: p.outboxId,
      attempts: p.tries,
      code: why.code,
      message: why.code === 'unknown_job' ? UNKNOWN_MESSAGE : REFUSED_MESSAGE,
    });
    counts.failed++;
    handled.push(p.seq);
  };

  /** Turns one pointer into its queue jobs; `lacks` answers for the tenant of a gated job. */
  const route = async (p: ClaimedPointer, lacks: Lacks = () => false): Promise<void> => {
    const name = p.topic.startsWith(JOB_TOPIC) ? p.topic.slice(JOB_TOPIC.length) : null;
    if (name?.startsWith(STAFF_PREFIX)) {
      // The staff worker does not dispatch: its jobs are sent from here, known or not.
      if (!sendableName(name)) {
        await unsent(p, { code: 'unknown_job', queue: 'staff', job: name });
        return;
      }
      await send('staff', dataOf(p, name));
      handled.push(p.seq);
      return;
    }
    const taking = subscribersOf(p.topic);
    // An explicit job is never left out, nor any job of a pointer an earlier pass claimed.
    const left = (job: JobDef) =>
      name === null && p.tries === 1 && job.gated === true && lacks(job.feature);
    const jobs = taking.filter((job) => !left(job));
    const without = taking.filter(left).map((job) => job.name);
    if (jobs.length > 0) {
      const refused = jobs.find((j) => !sendableName(j.name));
      if (refused) {
        await unsent(p, { code: 'bad_data', queue: refused.queue, job: refused.name });
        return;
      }
      for (const job of jobs) await send(job.queue, dataOf(p, job.name, without));
      // Another live build may subscribe jobs this one lacks: the pointer stays for it.
      if (name === null && (await overlapping())) {
        counts.left++;
        return;
      }
      handled.push(p.seq);
      return;
    }
    if (name !== null) {
      await unsent(p, { code: 'unknown_job', queue: 'interactive', job: name });
      return;
    }
    const list = unsubscribed.get(p.tenantId) ?? [];
    list.push(p);
    unsubscribed.set(p.tenantId, list);
  };

  try {
    const asked = new Set<string>();
    for (const p of pointers) if (p.tries === 1 && hasGated(p)) asked.add(p.tenantId);
    if (asked.size > 0 && !(await alone())) asked.clear();
    const answers = askTenants(asked, options.gateLimitMs ?? GATE_LIMIT_MS);
    const waiting = [...pointers];
    while (waiting.length > 0) {
      const at = waiting.findIndex((p) => !asked.has(p.tenantId) || answers.known.has(p.tenantId));
      if (at < 0) {
        await answers.next();
        continue;
      }
      for (const p of waiting.splice(at, 1)) await route(p, answers.known.get(p.tenantId));
    }

    if (unsubscribed.size > 0) {
      const twoBuilds = await overlapping();
      for (const [tenantId, list] of unsubscribed) {
        // Two builds alive: the other one may take the topic. The pointers return in 60 s.
        if (twoBuilds) {
          counts.left += list.length;
          continue;
        }
        for (let i = 0; i < list.length; i += MAX_CLAIM) {
          const chunk = list.slice(i, i + MAX_CLAIM);
          const id = await queue.send('interactive', {
            v: 1,
            job: SETTLE_JOB,
            tenantId,
            ref: null,
            n: 0,
            refs: chunk.map((p) => p.outboxId),
          });
          if (id === null) {
            // An `@settle` job of this tenant waits or runs (one per key): these ids are not in
            // it, so their pointers stay and come back after 60 seconds.
            counts.left += chunk.length;
            continue;
          }
          counts.sent++;
          counts.settled += chunk.length;
          for (const p of chunk) handled.push(p.seq);
        }
      }
    }
  } catch (error) {
    // What was sent is not sent again: delete those pointers, then pass the error on. The
    // others stay claimed and come back after 60 seconds.
    await queue.deleteDue(handled).catch(() => 0);
    throw error;
  } finally {
    // It logs its own failure and never rejects.
    if (sentToStaff) void touchDatabase(queue.databaseId);
  }
  counts.deleted = await queue.deleteDue(handled);
  return counts;
}
