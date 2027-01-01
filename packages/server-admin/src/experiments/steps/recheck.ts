// The step `recheck` (design part 43, 7.6) over the platform's own tests: the open ones whose kind has
// a newer list of limits are checked against it. How says `recheckTests` of @erp/server/experiments; here
// is for how long, and where the next tick goes on.
import { authDb } from '@erp/db';
import { type RecheckHome, recheckTests } from '@erp/server/experiments';
import { FLEET_STOP_MARGIN_MS, STOPPED_FOR_BUDGET } from '../../fleet/budget.ts';
import { readCursorObject } from '../../fleet/cursors.ts';
import { goingOnAfter, leftOf, paced } from '../pace.ts';
import { readerOn } from '../policy.ts';
import { movePlatformTest, readPlatformTest, tickTransaction } from '../store.ts';
import type { PlatformTickStep } from '../tick.ts';
import { kindsOf, notePosition, reportFailure } from '../walk.ts';

type Listed = RecheckHome['tests'][number];

/** What the checks have in each tick beside their first test; until its check a test only gives the old version. */
const RECHECK_LEAST_MS = 50;

/** The kind and the test that were begun last when the time ended; `after`: the same test by kind. */
interface RecheckState {
  kind: string;
  after: Record<string, unknown>;
}

const afterOf = (old: Record<string, unknown> | null): Record<string, unknown> =>
  old?.after !== null && typeof old?.after === 'object'
    ? (old.after as Record<string, unknown>)
    : {};

/** The kinds behind the last one first, and of each kind the tests behind its last one. */
function inTurn(tests: readonly Listed[], old: Record<string, unknown> | null): Listed[] {
  const after = afterOf(old);
  const kinds = [...new Set(tests.map(({ kind }) => kind))].sort().map((id) => ({ id }));
  return goingOnAfter(kinds, old?.kind).flatMap(({ id }) =>
    goingOnAfter(
      tests.filter(({ kind }) => kind === id),
      after[id],
    ),
  );
}

/** Units: the tests that were checked. */
export const recheckStep: PlatformTickStep = {
  name: 'recheck',
  async run(ctx) {
    const kinds = kindsOf(ctx);
    if (kinds?.length === 0) return { units: 0 };
    const db = authDb('admin');
    const cursor = `${ctx.cursorPrefix}.experiments.recheck`;
    const rows = await db.query<Listed & { cursor: string | null }>(
      `select e.id::text as id, e.kind, e.limits_rev as "limitsRev", e.rev,
              (select c.cursor from platform.job_cursors c where c.name = $2) as cursor
         from platform.experiments e
         left join platform.experiment_kinds k on k.kind = e.kind
        where e.state in ('running', 'waits', 'watching') and e.watched_by = 'engine'
          and e.limits_rev is distinct from coalesce(k.limits_rev, 0)
          and ($1::text[] is null or e.kind = any($1::text[]))
        order by e.kind, e.id`,
      [kinds, cursor],
    );
    const old = readCursorObject(rows[0]?.cursor);
    const tests = inTurn(rows, old);
    // The first test asks the budget alone, so that each tick checks one however slowly its list comes.
    const goesOn = paced(ctx, RECHECK_LEAST_MS, { givesWay: true });
    let last: Listed | undefined;
    const { done, left, failed } = await recheckTests(
      {
        tests,
        read: readerOn(db),
        row: (id) => {
          last = tests.find((test) => test.id === id);
          return readPlatformTest(db, id);
        },
        move: (id, decide) => tickTransaction((tx) => movePlatformTest(tx, id, decide)),
        more: () => (last ? goesOn() : leftOf(ctx) >= FLEET_STOP_MARGIN_MS),
      },
      ctx.now,
    );
    for (const [kind, error] of failed) reportFailure(error, 'recheck', ` for the kind ${kind}`);
    if (!left) return { units: done };
    if (last) {
      const { kind, id } = last;
      const listed = Object.entries(afterOf(old)).filter(([key]) =>
        tests.some((test) => test.kind === key),
      );
      const after = { ...Object.fromEntries(listed), [kind]: id };
      await notePosition(cursor, { kind, after } satisfies RecheckState);
    }
    return { units: done, stopped: STOPPED_FOR_BUDGET };
  },
};
