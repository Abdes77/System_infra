// The figures of the platform's tests in the fleet tick (design part 43, 7.6; rules of the figures F8, F14, F15):
// the steps `due-units` and `verdicts`, and the alert for results that never came. What is measured and what a
// verdict is stand in measure.ts and report.ts; here is only when, for which test, and for how long.
//
// Only tests of a kind this process knows are judged and told: whether results are still to come depends on the
// kind (F8), and without it a test whose units still wait would be called `undecided`.
import { authDb, type Row } from '@erp/db';
import type { Goal } from '@erp/experiments';
import {
  isOpen,
  measuredKinds,
  measuringKind,
  missingResults,
  TEST_COLUMNS,
  type TestRow,
  type TotalRow,
  testKind,
  testRowOf,
  verdictMarks,
} from '@erp/server/experiments';
import { type AlertRule, defineAlertRule } from '../fleet/alerts.ts';
import { FLEET_STOP_MARGIN_MS, STOPPED_FOR_BUDGET } from '../fleet/budget.ts';
import { duePass, type PageState, readCursor, updateCursor } from '../fleet/cursors.ts';
import { dueTests, measurePlatformSlice } from './measure.ts';
import { leftOf, paced } from './pace.ts';
import { keepVerdict, openForVerdict } from './report.ts';
import type { PlatformTickStep } from './tick.ts';
import { reportFailure } from './walk.ts';

const SCOPE = 'platform';

// ---- due units ----

/** A slice starts only with so much of the budget left above the margin, and gets at most `MOST_MS` of it. */
const LEAST_MS = 2_000;
const MOST_MS = 10_000;
/** More than there are open tests: a round holds them all. */
const ALL_TESTS = 10_000;
/**
 * A test whose slice failed is left alone for so long. Asked at every tick, one kind that never answers would use up
 * each tick of the cron route, and no other test would be measured or judged.
 */
const REST_MS = 300_000;

/** The tests whose slice failed less than `REST_MS` ago, with the time it did. */
function restingOf(old: Record<string, unknown> | null, now: Date): Map<string, string> {
  const failed = old?.failed;
  if (failed === null || typeof failed !== 'object') return new Map();
  return new Map(
    Object.entries(failed).filter(([, at]) => {
      const age = now.getTime() - Date.parse(String(at));
      return age >= 0 && age < REST_MS;
    }),
  );
}

/** The report names the kind and a code; the message of the kind is not in it (`askKind`). */
function reportSlice(error: unknown, testId: string): void {
  const kind = (error as { detail?: { kind?: unknown } } | null)?.detail?.kind;
  const step = typeof kind === 'string' ? `due-units of the kind ${kind}` : 'due-units';
  reportFailure(error, step, ` for the test ${testId}`);
}

/** Units: those that moved on to their next goal or are asked again later. */
export const dueUnitsStep: PlatformTickStep = {
  name: 'due-units',
  async run(ctx) {
    const { now, cursorPrefix } = ctx;
    const left = () => leftOf(ctx);
    const cursor = `${cursorPrefix}.experiments.due-units`;
    const resting = restingOf(await readCursor(cursor), now);
    const except = new Set(resting.keys());
    let units = 0;
    /**
     * The longest a slice of this tick took. With less than that left none is begun: it would be cut off and look
     * like a kind that does not answer, and the verdicts would find no time.
     */
    let longest = LEAST_MS;
    // One round after the other: each test gets a slice before any gets a second.
    for (;;) {
      const round = await dueTests(now, ALL_TESTS, { except: [...except] });
      if (round.length === 0) return { units };
      for (const testId of round) {
        const rest = left() - FLEET_STOP_MARGIN_MS;
        if (rest < longest) return { units, stopped: STOPPED_FOR_BUDGET };
        try {
          const slice = await measurePlatformSlice(testId, now, {
            limitMs: Math.min(rest, MOST_MS),
          });
          longest = Math.max(longest, rest + FLEET_STOP_MARGIN_MS - left());
          units += slice.settled + slice.postponed;
          // Nothing asked: its goals cannot be measured. Nothing moved: its units are in other hands. Either way it
          // would stay due and be asked until the budget is gone.
          if (slice.settled + slice.postponed === 0) except.add(testId);
        } catch (error) {
          except.add(testId);
          resting.set(testId, now.toISOString());
          reportSlice(error, testId);
          await updateCursor(cursor, () => ({ failed: Object.fromEntries(resting) }));
        }
      }
    }
  },
};

// ---- verdicts ----

const VERDICTS_EVERY_SECONDS = 300;
/** So many verdicts are worked out at most before the position is written. */
const SAVE_EVERY = 25;
/** What the verdicts have in each tick, however long the due units took: a pass needs about two seconds. */
const VERDICTS_LEAST_MS = 400;

/** The cursor of the pass: beside its position, what each open test looked like at its last verdict. */
interface VerdictsState extends PageState {
  seen: Record<string, string>;
}

const seenOf = (old: Record<string, unknown> | null): Record<string, unknown> =>
  old?.seen !== null && typeof old?.seen === 'object' ? (old.seen as Record<string, unknown>) : {};

/**
 * The tests of `openForVerdict`, each with the values of F15 as one text, in the order of the ids. Of the totals
 * the newest `updated_at` stands in it and the sum of all of them: a slice that began earlier and was committed
 * later than another one leaves the newest as it was.
 */
async function testsWithLook(now: Date): Promise<{ test: TestRow; look: string }[]> {
  const ids = await openForVerdict(now);
  if (ids.length === 0) return [];
  const rows = await authDb('admin').query<Row & { totalled: string; waits: boolean }>(
    `select ${TEST_COLUMNS},
       (select concat_ws('+', extract(epoch from max(t.updated_at)), sum(extract(epoch from t.updated_at)))
          from platform.experiment_totals t where t.test_id = e.id) as totalled,
       exists (select 1 from platform.experiment_units u
                where u.test_id = e.id and u.counted and u.due_at is not null) as waits
       from platform.experiments e where e.id = any($1::uuid[]) order by e.id`,
    [ids],
  );
  return rows.map((row) => {
    const test = testRowOf(row);
    const own = measuringKind(test, SCOPE) ? { waiting: row.waits ? 1 : 0 } : null;
    const { wholeDays, complete, dropped, rev } = verdictMarks({ test, own, now });
    return { test, look: [row.totalled, wholeDays, complete, dropped.join(''), rev].join('|') };
  });
}

/** Units: the tests whose verdict was worked out, and those whose figures were closed. */
export const verdictsStep: PlatformTickStep = {
  name: 'verdicts',
  async run(ctx) {
    const { now, cursorPrefix } = ctx;
    const goesOn = paced(ctx, VERDICTS_LEAST_MS);
    const cursor = `${cursorPrefix}.experiments.verdicts`;
    const old = await readCursor(cursor);
    const pass = duePass(old, now, VERDICTS_EVERY_SECONDS);
    if (pass === null) return { units: 0 };

    // Read before the verdicts are worked out: a total that is added meanwhile is another look at the next pass.
    const tests = await testsWithLook(now);
    const before = seenOf(old);
    const seen: Record<string, string> = {};
    for (const { test } of tests) {
      const look = before[test.id];
      if (isOpen(test.state) && typeof look === 'string') seen[test.id] = look;
    }

    let { after } = pass;
    // The caller holds the lease of the part. A process that is killed before this works a few tests out again,
    // which keeps nothing twice.
    const save = (done: boolean) =>
      updateCursor<VerdictsState>(cursor, () => ({ start: pass.start, after, done, seen }));

    const unknown = new Set<string>();
    let units = 0;
    let saved = 0;
    for (const { test, look } of tests) {
      if (after !== null && test.id <= after) continue;
      if (!testKind(test.kind)) {
        if (isOpen(test.state)) unknown.add(test.kind);
      } else if (seen[test.id] !== look) {
        if (!goesOn()) {
          await save(false);
          return { units, stopped: STOPPED_FOR_BUDGET };
        }
        try {
          await keepVerdict(test.id, now);
          // What it moves is decided by the step `watch`, which runs after this one at every tick.
          if (isOpen(test.state)) seen[test.id] = look;
          units += 1;
        } catch (error) {
          // Its look stays the old one, so the next pass comes back to it.
          reportFailure(error, `verdicts of the kind ${test.kind}`, ` for the test ${test.id}`);
        }
      }
      after = test.id;
      if (units - saved >= SAVE_EVERY) {
        await save(false);
        saved = units;
      }
    }
    for (const kind of unknown) {
      const error = Object.assign(new Error(), { code: 'kind_unknown' });
      reportFailure(error, `verdicts of the kind ${kind}`);
    }
    await save(true);
    return { units };
  },
};

// ---- the alert ----

/**
 * More than 2 % of the results of an open test never came (F14), so it can name no winner. Only units the engine
 * measures can be missing. `percent` is rounded up to one decimal, so it never says 2.
 */
export const figuresMissingRule: AlertRule = defineAlertRule({
  code: 'experiment_figures_missing',
  severity: 'warning',
  subjectKind: 'platform',
  everySeconds: 3600,
  params: { test: 'uuid', count: 'count', percent: 'number' },
  async evaluate() {
    const rows = await authDb('admin').query<{
      id: string;
      goals: Goal[];
      totals: Pick<TotalRow, 'goal' | 'n'>[];
    }>(
      `select e.id::text as id, e.goals,
         (select coalesce(jsonb_agg(to_jsonb(s)), '[]')
            from (select t.goal, sum(t.n) as n from platform.experiment_totals t
                   where t.test_id = e.id group by t.goal) s) as totals
         from platform.experiments e
        where e.state in ('running', 'waits', 'watching') and e.kind = any($1::text[])
        order by e.id`,
      [measuredKinds(SCOPE)],
    );
    return rows.flatMap(({ id, goals, totals }) => {
      const goal = goals.find(({ role }) => role === 'winner');
      if (!goal) return [];
      const { missing, settled, tooMany } = missingResults(goal.key, totals);
      if (!tooMany) return [];
      const percent = Math.ceil((missing * 1000) / settled) / 10;
      return [
        {
          key: `experiment_figures_missing:${id}`,
          subjectId: null,
          params: { test: id, count: missing, percent },
        },
      ];
    });
  },
});
