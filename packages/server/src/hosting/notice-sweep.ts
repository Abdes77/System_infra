// The sweep that announces the moves of tenants (docs/design/part-30.md 2.22): one entry of the
// cron list, `hosting-notice`, for the whole deployment. For each move whose notice is due
// (`tenant_moves_due_notices_region`, the nearest window first) it writes one change in the tenant of
// that move, audit action and event `hosting.move_scheduled`, and then marks the notice as sent. The
// event is the entry in the tenant's own log, and its handler (`move-notice.ts`) mails the admins.
//
// The cron route calls `run(tenantId, budget)` once per tenant per minute, so, as `feedExpireJob`
// (`../feed/expire-job.ts`), `run` ignores `tenantId` (it reaches no query, log line or stored
// value) and returns without a database call while the process memory says the cursor
// `hosting.notice` (of its region, `regionCursor`) was set less than a minute ago, or while another
// run of this process is under way; otherwise it reads the cursor and sets it to now before the work.
//
// Event first, mark second: a stop between the two leaves the move due, so the next run writes a
// second event, and the key of the mail (move, window, person) makes both one mail. The mark names
// the window that was announced, so a move that got another window in between stays due with the new
// one. Two processes at once do the same: two events, one mail.
//
// A tenant is told by the deployment that serves it (design part 31, 2.18 and 2.19): each asks only for
// the moves of its own region's tenants, so those of another one take no place in a run. A tenant that
// changes its region after that is refused before a connection is opened (`WrongRegionError`) and passed
// by without a word.
//
// A tenant that fails (it is being moved, its database does not answer) is one log line, and the
// others go on. The next runs of this process take it last, so a database that uses up the time of
// a run does not keep the others from their notice.
import {
  type Actor,
  appRegion,
  commitChange,
  type DueMoveNotice,
  getTenantDb,
  type PlatformApi,
  platformApi,
  regionCursor,
  WrongRegionError,
} from '@erp/db';
import type { Budget, CronJob } from '../cron.ts';

export const HOSTING_NOTICE_JOB = 'hosting-notice';
export const HOSTING_NOTICE_CURSOR = 'hosting.notice';
/** The audit action, and the topic of the event, of an announced move. */
export const HOSTING_MOVE_SCHEDULED = 'hosting.move_scheduled';
/** The least time between two sweeps of a region's deployment. */
export const HOSTING_NOTICE_EVERY_MS = 60_000;
/** Nothing is started with less budget left. */
export const HOSTING_NOTICE_MIN_BUDGET_MS = 5_000;
/** The moves one run takes; the rest is still due a minute later. */
export const HOSTING_NOTICE_BATCH = 50;
/** A run that has not ended after this time no longer keeps others out. */
const CLAIM_MS = 10 * 60_000;

const ACTOR: Actor = { userId: null, staffId: null, requestId: HOSTING_NOTICE_JOB };

/** What one process remembers between runs (ms since the epoch, by the clock given). */
export interface HostingNoticeMemory {
  /** No run does anything before this time: the cursor's time plus a minute, as last seen. */
  quietUntil: number | null;
  /** When a run of this memory passed its guards and has not ended yet; null when none is. */
  claimedAt: number | null;
  /** The due moves that failed when this process last tried them. */
  failed: ReadonlySet<string>;
}

/** A fresh, empty process memory. */
export function hostingNoticeMemory(): HostingNoticeMemory {
  return { quietUntil: null, claimedAt: null, failed: new Set() };
}

const processMemory = hostingNoticeMemory();

export interface HostingNoticeOptions {
  /** The clock that spaces the runs; default the real time. */
  now?: () => Date;
  /** The platform functions; default `platformApi()`. */
  platform?: Pick<
    PlatformApi,
    | 'job_cursor_get'
    | 'job_cursor_set'
    | 'tenant_moves_due_notices_region'
    | 'tenant_move_notice_sent'
  >;
  /** The process memory; default the module's own. */
  memory?: HostingNoticeMemory;
  /** Takes the one line of a failure; default `console.error`. */
  log?: (line: string) => void;
}

const consoleLog = (line: string): void => console.error(line);

/** An error's code or kind: its text could quote what the call was given. */
function kindOf(error: unknown): string {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  if (typeof code === 'string' && /^[A-Za-z0-9_]{1,64}$/.test(code)) return code;
  return error instanceof Error ? error.name : 'error';
}

/**
 * True when the cursor holds a time less than a minute from `now` (then remembered in the memory).
 * A cursor that cannot be read as a time, or one far in the future, does not gate.
 */
function cursorIsRecent(cursor: string | null, now: number, memory: HostingNoticeMemory): boolean {
  const at = cursor ? Date.parse(cursor) : Number.NaN;
  if (!Number.isFinite(at) || Math.abs(now - at) >= HOSTING_NOTICE_EVERY_MS) return false;
  memory.quietUntil = Math.min(at, now) + HOSTING_NOTICE_EVERY_MS;
  return true;
}

/** Writes the event of one move in the tenant of that move. */
async function announce(move: DueMoveNotice): Promise<void> {
  await commitChange(getTenantDb(move.tenantId), {
    actor: ACTOR,
    action: HOSTING_MOVE_SCHEDULED,
    object: { kind: 'tenant_move', id: move.id },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => ({
      moveId: move.id,
      windowAt: move.windowAt.toISOString(),
      expectedMinutes: move.expectedMinutes,
    }),
    audit: (notice) => notice,
    events: (notice) => [{ topic: HOSTING_MOVE_SCHEDULED, payload: notice }],
  });
}

export function hostingNoticeSweepJob(opts: HostingNoticeOptions = {}): CronJob {
  return {
    name: HOSTING_NOTICE_JOB,
    perDeployment: true,
    // The tenant id is ignored on purpose: a run announces the due moves of every tenant of its region.
    async run(_tenantId: string, budget: Budget) {
      const memory = opts.memory ?? processMemory;
      const now = (opts.now ?? (() => new Date()))().getTime();
      if (memory.quietUntil !== null && now < memory.quietUntil) return;
      if (memory.claimedAt !== null && now - memory.claimedAt < CLAIM_MS) return;
      if (budget.remainingMs() < HOSTING_NOTICE_MIN_BUDGET_MS) return;
      // Claimed before the first await, so an overlapping run of this process returns at once.
      memory.claimedAt = now;
      const log = opts.log ?? consoleLog;
      try {
        const platform = opts.platform ?? platformApi();
        const cursorName = regionCursor(HOSTING_NOTICE_CURSOR);
        let due: DueMoveNotice[];
        try {
          if (cursorIsRecent(await platform.job_cursor_get(cursorName), now, memory)) {
            return;
          }
          // The cursor first: a failure below leaves the next turn to try again.
          await platform.job_cursor_set(cursorName, new Date(now).toISOString());
          memory.quietUntil = now + HOSTING_NOTICE_EVERY_MS;
          due = await platform.tenant_moves_due_notices_region(appRegion(), HOSTING_NOTICE_BATCH);
        } catch (error) {
          log(`hosting.notice_failed platform: ${kindOf(error)}`);
          return;
        }
        const before = memory.failed;
        const failed = new Set(due.filter((m) => before.has(m.id)).map((m) => m.id));
        memory.failed = failed;
        const inOrder = [
          ...due.filter((m) => !before.has(m.id)),
          ...due.filter((m) => before.has(m.id)),
        ];
        for (const move of inOrder) {
          if (budget.remainingMs() < HOSTING_NOTICE_MIN_BUDGET_MS) return;
          try {
            await announce(move);
            await platform.tenant_move_notice_sent(move.id, move.windowAt);
            failed.delete(move.id);
          } catch (error) {
            if (error instanceof WrongRegionError) continue;
            failed.add(move.id);
            log(`hosting.notice_failed tenant ${move.tenantId}: ${kindOf(error)}`);
          }
        }
      } finally {
        if (memory.claimedAt === now) memory.claimedAt = null;
      }
    },
  };
}
