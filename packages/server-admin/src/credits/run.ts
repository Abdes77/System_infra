// The monthly run of the service credits (T11C, docs/design/part-11.md sections 2.25 and 4.3).
// It works on the last three complete months not yet applied, oldest first:
//   - before the 2nd of the next month (day 1) a month is too early;
//   - from the 2nd (day 2) it is computed on every run until it is applied, so a tenant that
//     failed on one day is credited on a later one;
//   - from the 5th (day 5) it is computed and then applied in the same run, unless staff hold it.
// A month without a figure (`no_uptime`, `uptime_failed`) is skipped and the run goes on with the
// next. The work is done in pages within `budgetMs`; an answer with `done: false` carries `resume`,
// an opaque string (month, phase, cursor and the counts so far) that the next call passes back.
// Every step is idempotent, so a lost `resume` only costs work, never a second credit.
import { authDb } from '@erp/db';
import { applyCredits } from './apply.ts';
import { DEFAULT_BUDGET_MS } from './audit.ts';
import { monthDate, monthEnd, monthOf, previousMonth } from './calendar.ts';
import { computeCredits } from './compute.ts';
import { readUptime } from './store.ts';
import { type CreditFailure, type CreditsDeps, CreditsError } from './types.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

export type RunPhase = 'compute' | 'apply';
export type RunSkip = 'too_early' | 'no_uptime' | 'uptime_failed' | 'held';

export interface RunAnswer {
  /** The last month this call looked at (null when no month is pending). */
  month: string | null;
  phase: RunPhase | null;
  /** Credits computed (rows `computed`) and applied since the run began (across resumes). */
  computed: number;
  applied: number;
  /** Why the last month looked at was left (not or not fully worked on). */
  skipped?: RunSkip;
  /** The tenants this call could not compute or apply. */
  failed: CreditFailure[];
  done: boolean;
  /** Pass back as `resume` while `done` is false; null when done. */
  resume: string | null;
}

interface ResumeState {
  m: string;
  p: RunPhase;
  a: string | null;
  c: number;
  n: number;
}

function encodeResume(state: ResumeState): string {
  return Buffer.from(JSON.stringify({ v: 1, ...state }), 'utf8').toString('base64url');
}

/** The state of a `resume` string; null for anything not made by `encodeResume` (start afresh). */
function decodeResume(text: string | null | undefined): ResumeState | null {
  if (typeof text !== 'string' || text === '' || text.length > 400) return null;
  try {
    const s = JSON.parse(Buffer.from(text, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
    const ok =
      s.v === 1 &&
      typeof s.m === 'string' &&
      /^\d{4}-(0[1-9]|1[0-2])$/.test(s.m) &&
      (s.p === 'compute' || s.p === 'apply') &&
      (s.a === null || (typeof s.a === 'string' && /^[0-9a-f-]{36}$/i.test(s.a))) &&
      Number.isSafeInteger(s.c) &&
      Number.isSafeInteger(s.n);
    return ok
      ? {
          m: s.m as string,
          p: s.p as RunPhase,
          a: s.a as string | null,
          c: s.c as number,
          n: s.n as number,
        }
      : null;
  } catch {
    return null;
  }
}

/** The last three complete months (before the month of `now`) not yet applied, oldest first. */
export async function pendingCreditMonths(now: Date): Promise<string[]> {
  const m1 = previousMonth(monthOf(now));
  const m2 = previousMonth(m1);
  const m3 = previousMonth(m2);
  const months = [m3, m2, m1];
  const rows = await authDb('admin').query<{ month: string }>(
    `select to_char(month, 'YYYY-MM') as month from platform.uptime_months
      where month = any($1::date[]) and applied_at is not null`,
    [months.map(monthDate)],
  );
  const applied = new Set(rows.map((r) => r.month));
  return months.filter((m) => !applied.has(m));
}

/** One call of the monthly run; see the top of this file. */
export async function runMonthlyCredits(
  now: Date,
  options: { budgetMs: number; resume?: string | null },
  deps: CreditsDeps = {},
): Promise<RunAnswer> {
  const started = Date.now();
  const budget = Number.isFinite(options.budgetMs) ? options.budgetMs : DEFAULT_BUDGET_MS;
  const left = (): number => Math.max(0, budget - (Date.now() - started));
  const runDeps: CreditsDeps = { ...deps, now };
  let resume = decodeResume(options.resume);
  let computed = resume?.c ?? 0;
  let applied = resume?.n ?? 0;
  const failed: CreditFailure[] = [];
  let worked = false;
  let report: { month: string | null; phase: RunPhase | null; skipped?: RunSkip } = {
    month: null,
    phase: null,
  };
  const notDone = (month: string, phase: RunPhase, after: string | null): RunAnswer => ({
    month,
    phase,
    computed,
    applied,
    failed,
    done: false,
    resume: encodeResume({ m: month, p: phase, a: after, c: computed, n: applied }),
  });
  /** True when this call has done some work and its budget is spent. */
  const stop = (): boolean => worked && left() <= 0;

  months: for (const month of await pendingCreditMonths(now)) {
    let phase: RunPhase = 'compute';
    let after: string | null = null;
    if (resume) {
      if (month < resume.m) continue;
      if (month === resume.m) {
        phase = resume.p;
        after = resume.a;
      }
      resume = null;
    }
    const end = monthEnd(month).getTime();
    if (now.getTime() < end + DAY_MS) {
      report = { month, phase: 'compute', skipped: 'too_early' };
      continue;
    }
    const applyDay = now.getTime() >= end + 4 * DAY_MS;

    if (phase === 'compute') {
      for (;;) {
        if (stop()) return notDone(month, 'compute', after);
        let page: Awaited<ReturnType<typeof computeCredits>>;
        try {
          page = await computeCredits(month, { after, budgetMs: left() }, runDeps);
        } catch (error) {
          if (
            error instanceof CreditsError &&
            (error.code === 'no_uptime' || error.code === 'uptime_failed')
          ) {
            report = { month, phase: 'compute', skipped: error.code };
            continue months;
          }
          throw error;
        }
        worked = true;
        computed += page.computed;
        failed.push(...page.failed);
        if (page.done) break;
        after = page.next;
      }
      report = { month, phase: 'compute' };
      if (!applyDay) continue;
      phase = 'apply';
      after = null;
    }

    if (!applyDay) {
      // A resume in the apply phase of a month that is not yet due (a clock that went back).
      report = { month, phase: 'compute' };
      continue;
    }
    if ((await readUptime(authDb('admin'), month))?.held) {
      report = { month, phase: 'apply', skipped: 'held' };
      continue;
    }
    for (;;) {
      if (stop()) return notDone(month, 'apply', after);
      let page: Awaited<ReturnType<typeof applyCredits>>;
      try {
        page = await applyCredits(month, { after, budgetMs: left() }, runDeps);
      } catch (error) {
        if (error instanceof CreditsError && error.code === 'month_held') {
          report = { month, phase: 'apply', skipped: 'held' };
          continue months;
        }
        // The figure or the schedule changed since the computation: compute again first.
        if (error instanceof CreditsError && error.code === 'not_computed') {
          return notDone(month, 'compute', null);
        }
        throw error;
      }
      worked = true;
      applied += page.applied;
      failed.push(...page.failed);
      if (page.done) break;
      after = page.next;
    }
    report = { month, phase: 'apply' };
  }
  return {
    month: report.month,
    phase: report.phase,
    computed,
    applied,
    ...(report.skipped ? { skipped: report.skipped } : {}),
    failed,
    done: true,
    resume: null,
  };
}
