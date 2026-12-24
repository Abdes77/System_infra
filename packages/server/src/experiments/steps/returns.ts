// The step `returns` of the hourly job (../tenant-tick.ts; design part 43, 5.6 and 7.6), the first of
// all: a watched winner of the tenant that touched a limit goes back. Nothing of the platform is asked
// before the last one is back, so one that is slow or away holds no return up: the index rows are
// written by the step `resend-index` of the same run.
import type { VersionKey } from '@erp/experiments';
import { ExperimentError, hasMovedOn } from '../errors.ts';
import { testKind } from '../kinds.ts';
import { returnTenantTest } from '../tenant-apply.ts';
import type { TenantTickStep } from '../tenant-tick.ts';
import { commitIn, tell } from '../tenant-watch.ts';
import { reportUnknown } from './recheck.ts';

/** The step begins no return after this long: the others need their share of the 20 seconds of a run. */
const RUN_MS = 2_000;

type Wanted = {
  id: string;
  kind: string;
  winner: VersionKey;
  code: string;
  applyId: string | null;
};

/** `forMs` is another time for a test. */
export function returnsStep({ forMs = RUN_MS }: { forMs?: number } = {}): TenantTickStep {
  return {
    name: 'returns',
    async run({ db, actor, signal: run }, now) {
      const commit = commitIn({ db, signal: run });
      const signal = AbortSignal.any([run, AbortSignal.timeout(forMs)]);
      const wanted = await db.read((tx) =>
        tx.query<Wanted>(
          `select e.id::text as id, e.kind, e.winner, e.return_wanted as code,
                  a.id::text as "applyId"
             from tenant.experiments e
             left join tenant.experiment_applies a
               on a.tenant_id = e.tenant_id and a.test_id = e.id and a.undone_at is null
            where e.tenant_id = $1::uuid
              and e.state = 'watching' and e.watched_by = 'engine' and e.return_wanted is not null
            order by e.updated_at, e.id`,
          [db.tenantId],
        ),
      );
      const known = wanted.filter(({ kind }) => testKind(kind));
      for (const { kind } of wanted) if (!testKind(kind)) reportUnknown('returns', kind);
      const failures: unknown[] = [];
      const blocked: Wanted[] = [];
      let done = 0;
      let isCut = false;
      for (const test of known) {
        if (signal.aborted) {
          isCut = true;
          break;
        }
        try {
          if (test.applyId === null) throw new ExperimentError('no_apply');
          // Without a `rev`: it goes back whatever else moved the test.
          const opts = { now, commit, isIndexLater: true };
          const answer = await returnTenantTest(db, actor, test.applyId, test.code, opts);
          if (answer !== 'done') blocked.push(test);
          done += 1;
        } catch (error) {
          if (!hasMovedOn(error)) failures.push(error);
        }
      }
      try {
        // One that is not told here is told by a later run (`tellBlocked`).
        for (const test of blocked) await tell(db.tenantId, test, 'engine.undo_blocked');
      } catch (error) {
        failures.push(error);
      }
      // The run fails, so the queue tries it again before the next hour.
      if (failures.length > 0) throw failures[0];
      // Without one that went back the next run would only do the same again.
      return { again: isCut && done > 0 };
    },
  };
}
