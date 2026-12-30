// The step `watch` of the hourly job (../tenant-tick.ts; design part 43, 5.6 and 7.6): the next move of
// each open test of the tenant that the engine watches, and then the confirmation that somebody watches
// it. Without one the guard gives every unit the old version, so a job that does not run, or a platform
// that cannot be read, brings it back within 3 hours. Neither is a test confirmed, nor a winner applied,
// while the tenant's account is not open (../tenant-watch.ts). A run that is cut goes on at the next with
// the oldest confirmation.
import type { VersionKey } from '@erp/experiments';
import { DeadlineError } from '../../deadline.ts';
import { testKind } from '../kinds.ts';
import { isFigureRefused, refusedReading } from '../stored-figures.ts';
import type { TenantTickStep } from '../tenant-tick.ts';
import {
  commitIn,
  confirmTenantTests,
  lookAtTenantTest,
  type TenantPolicy,
  tellBlocked,
  tenantPolicyNow,
  untoldBefore,
} from '../tenant-watch.ts';
import { reportUnknown } from './recheck.ts';

/** The step looks at no further test after this long: the others need their share of the 20 seconds. */
const RUN_MS = 3_000;
const HOUR = 3_600_000;
/** A test confirmed until later than this was looked at in this hour: it does not make the job go on. */
const LOOKED_AT_MS = 2.5 * HOUR;
/** For how long a blocked undo or apply that nobody told is looked for. */
const TELL_MS = 48 * HOUR;

/** The tests whose platform or figures did not answer, by id; so many at most, the oldest go first. */
const MAX_SILENT = 1_000;
/**
 * Kept from run to run, in the process only: they are looked at last. The others of their kind are not waited for in
 * the same run, so before them such a test would keep a winner that turned worse in use for good. The queue tries the
 * run again, and a process that has not heard of the test waits for it once.
 */
const silentTests = new Set<string>();
function noteSilent(id: string): void {
  silentTests.add(id);
  const [oldest] = silentTests;
  if (silentTests.size > MAX_SILENT) silentTests.delete(oldest as string);
}

type Listed = {
  id: string;
  kind: string;
  winner: VersionKey | null;
  watchedUntil: Date | null;
  /** The day on which the test ended because something else was in use; null for an open one. */
  blockedOn: string | null;
};

/** `forMs` is another time for a test. */
export function watchStep({ forMs = RUN_MS }: { forMs?: number } = {}): TenantTickStep {
  return {
    name: 'watch',
    async run({ db, actor, signal: run }, now) {
      const commit = commitIn({ db, signal: run });
      const signal = AbortSignal.any([run, AbortSignal.timeout(forMs)]);
      const found = await db.read((tx) =>
        tx.query<Listed>(
          `select e.id::text as id, e.kind, e.winner, e.watched_until as "watchedUntil",
                  case when e.state = 'ended'
                    then to_char(e.ended_at at time zone 'UTC', 'YYYY-MM-DD') end as "blockedOn"
             from tenant.experiments e
            where e.tenant_id = $1::uuid
              and ((e.state in ('running', 'waits', 'watching') and e.watched_by = 'engine')
                or (e.state = 'ended' and e.outcome_code in ('undo_blocked', 'changed_since')
                    and e.ended_at between $2::timestamptz and $3::timestamptz
                    and exists (
                      select 1 from tenant.experiment_events v
                       where v.tenant_id = e.tenant_id and v.test_id = e.id
                         and v.event = 'stopped' and v.origin = 'watch')))
            order by e.watched_until nulls first, e.id`,
          [
            db.tenantId,
            new Date(now.getTime() - TELL_MS).toISOString(),
            untoldBefore(now).toISOString(),
          ],
        ),
      );
      const isSilent = ({ id }: Listed) => silentTests.has(id);
      const listed = [...found.filter((test) => !isSilent(test)), ...found.filter(isSilent)];
      /** By kind; one whose platform or figures do not answer is not waited for a second time. */
      const policies = new Map<string, Promise<TenantPolicy>>();
      const policy = (kind: string): Promise<TenantPolicy> => {
        const known = policies.get(kind) ?? tenantPolicyNow(kind, db.tenantId);
        policies.set(kind, known);
        return known;
      };
      const silentKinds = new Set<string>();
      const failures: unknown[] = [];
      const lookedAt: { id: string; limitsRev: number }[] = [];
      let left: readonly Listed[] = [];
      // The step `figures` ran before: results that were due are in the totals, and the verdict is kept.
      for (const [i, test] of listed.entries()) {
        if (signal.aborted) {
          left = listed.slice(i);
          break;
        }
        const { id, kind, blockedOn } = test;
        if (!testKind(kind)) {
          if (blockedOn === null) reportUnknown('watch', kind);
          continue;
        }
        try {
          if (blockedOn !== null) {
            // Without a winner in use it is version `a` that something else took the place of.
            const told = { id, kind, winner: test.winner ?? 'a' } as const;
            await tellBlocked(db.tenantId, told, blockedOn);
          } else {
            const look = await lookAtTenantTest({ db, actor, commit, policy }, id, now);
            silentTests.delete(id);
            // Another process moved it: the next run looks at what it is now, and confirms that. Without a
            // list it was not decided, or the account is not open: nobody confirms it.
            if (!look.isLost && look.limitsRev !== null) {
              lookedAt.push({ id, limitsRev: look.limitsRev });
            }
          }
        } catch (error) {
          // The run does not fail, because another try would hear the same. Nobody confirms the test.
          if (isFigureRefused(error)) {
            refusedReading(error);
            continue;
          }
          failures.push(error);
          // Only the first of a kind was waited for.
          if (error instanceof DeadlineError && !silentKinds.has(kind)) {
            silentKinds.add(kind);
            noteSilent(id);
            const silent = Promise.reject(error);
            silent.catch(() => {});
            policies.set(kind, silent);
          }
        }
      }
      // A run that was cut may write nothing more.
      const confirmed = run.aborted
        ? 0
        : await confirmTenantTests({ db, actor, commit }, lookedAt, now);
      // The run fails, so the queue tries it again before the next hour.
      if (failures.length > 0) throw failures[0];
      const isDue = ({ watchedUntil }: Listed) =>
        watchedUntil === null || watchedUntil.getTime() < now.getTime() + LOOKED_AT_MS;
      return { again: confirmed > 0 && left.some(isDue) };
    },
  };
}
