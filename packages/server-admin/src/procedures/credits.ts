// `credits.*` (docs/design/part-11.md section 4.3): the service credits for staff. Owner and
// support read the months, a month's tenants and the schedule (`credits.read`); only the owner
// types a figure, computes, applies, holds, waives and edits the schedule (`credits.manage`).
// The handlers check the input first (a malformed month answers `VALIDATION` before anything is
// looked up) and then call the functions of `../credits`, which take the month's lock and apply
// idempotently. A `CreditsError` answers `VALIDATION` with `issues: [{ path, code }]` (path
// `month`, or `bands` for refused bands), except `not_found`, which answers `NOT_FOUND`. Computing
// and applying run one page within a budget of 10 seconds: the answer says `done`, or gives `next`
// to pass as `after`. The audit row of a write is written by the admin app after success (the
// credit functions write none for a staff caller); `waive` targets `tenant:<id>`.
import {
  applyCredits,
  type BandIssue,
  CreditsError,
  computeCredits,
  isMonthOver,
  listCreditMonths,
  listCreditRows,
  parseMonth,
  readCreditMonth,
  readSchedule,
  setHeld,
  setManualUptime,
  validateBands,
  waiveCredit,
  writeSchedule,
} from '../credits/index.ts';
import { type AdminContext, impl } from './base.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The time one call of `compute` or `apply` may spend, in milliseconds. */
export const CREDITS_BUDGET_MS = 10_000;
const DEFAULT_LIMIT = 50;
const MAX_NOTE = 500;
const MAX_REASON = 500;

type Issue = { path: string; code: string };
type Raise = Record<string, (options?: { data?: unknown }) => Error>;

const refuse = (errors: unknown, issues: Issue[]): never => {
  throw (errors as Raise).VALIDATION?.({ data: { issues } }) as Error;
};
const notFound = (errors: unknown): never => {
  throw (errors as Raise).NOT_FOUND?.() as Error;
};
const check = (errors: unknown, issues: Issue[]): void => {
  if (issues.length > 0) refuse(errors, issues);
};

/**
 * The issues of a month field; empty when it is a `YYYY-MM` the database can hold: `parseMonth`
 * takes the year 0000, which is no date in PostgreSQL and would fail as a database error.
 */
const monthIssues = (month: string, path = 'month'): Issue[] =>
  parseMonth(month) && !month.startsWith('0000-') ? [] : [{ path, code: 'invalid_month' }];

/** The issues of an optional tenant id (a cursor or `after`). */
const idIssues = (value: string | undefined, path: string): Issue[] =>
  value === undefined || UUID.test(value) ? [] : [{ path, code: 'invalid_cursor' }];

/** Refused bands as issues: `bands.<index>` for one band, `bands` for the whole list. */
const bandIssues = (issues: readonly BandIssue[]): Issue[] =>
  (issues.length > 0 ? issues : [{ code: 'invalid_bands' as BandIssue['code'] }]).map((i) => ({
    path: i.index === undefined ? 'bands' : `bands.${i.index}`,
    code: i.code,
  }));

/** Runs `work`, answering a refusal of the credit functions as `VALIDATION` or `NOT_FOUND`. */
async function answer<T>(errors: unknown, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof CreditsError)) throw error;
    if (error.code === 'not_found') return notFound(errors);
    if (error.code === 'invalid_bands') return refuse(errors, bandIssues(error.issues ?? []));
    return refuse(errors, [{ path: 'month', code: error.code }]);
  }
}

/** Reads pages of the store (at most 100 each) until `limit` items or the end. */
async function fill<T>(
  limit: number,
  cursor: string | null,
  page: (
    cursor: string | null,
    limit: number,
  ) => Promise<{ items: T[]; nextCursor: string | null }>,
): Promise<{ items: T[]; nextCursor: string | null }> {
  const items: T[] = [];
  let next = cursor;
  do {
    const got = await page(next, limit - items.length);
    items.push(...got.items);
    next = got.nextCursor;
  } while (next !== null && items.length < limit);
  return { items, nextCursor: next };
}

const staffAudit = (context: AdminContext) =>
  ({ source: 'staff', staffId: context.staff.staffId }) as const;

export const creditsMonths = impl.credits.months.handler(async ({ input, errors }) => {
  check(errors, input.cursor === undefined ? [] : monthIssues(input.cursor, 'cursor'));
  return answer(errors, () =>
    fill(input.limit ?? DEFAULT_LIMIT, input.cursor ?? null, (cursor, limit) =>
      listCreditMonths({ cursor, limit }),
    ),
  );
});

export const creditsMonth = impl.credits.month.handler(async ({ input, errors }) => {
  check(errors, [...monthIssues(input.month), ...idIssues(input.cursor, 'cursor')]);
  return answer(errors, async () => {
    const month = await readCreditMonth(input.month);
    if (!month) return notFound(errors);
    const page = await fill(input.limit ?? DEFAULT_LIMIT, input.cursor ?? null, (cursor, limit) =>
      listCreditRows(month.month, { cursor, limit }),
    );
    return { month: month.month, availabilityPct: month.availabilityPct, ...page };
  });
});

export const creditsSchedule = impl.credits.schedule.handler(async () => ({
  bands: await readSchedule(),
}));

export const creditsSetSchedule = impl.credits.setSchedule.handler(async ({ input, errors }) => {
  const issues = validateBands(input.bands);
  if (issues.length > 0) refuse(errors, bandIssues(issues));
  return answer(errors, async () => ({ bands: await writeSchedule(input.bands) }));
});

export const creditsSetUptime = impl.credits.setUptime.handler(
  async ({ input, errors, context }) => {
    const issues = monthIssues(input.month);
    if (issues.length === 0 && !isMonthOver(input.month, new Date())) {
      issues.push({ path: 'month', code: 'month_not_over' });
    }
    const pct = input.availabilityPct;
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      issues.push({ path: 'availabilityPct', code: 'out_of_range' });
    }
    const note = input.note?.trim() || null;
    if (note !== null && note.length > MAX_NOTE) issues.push({ path: 'note', code: 'too_long' });
    check(errors, issues);
    // Typed by one staff member, sent under the session of another (two people, one browser).
    if (input.staffId !== undefined && input.staffId !== context.staff.staffId) {
      throw errors.CONFLICT({ data: { reason: 'other_staff' } });
    }
    return answer(errors, () => setManualUptime(input.month, pct, note));
  },
);

export const creditsCompute = impl.credits.compute.handler(async ({ input, errors, context }) => {
  check(errors, [...monthIssues(input.month), ...idIssues(input.after, 'after')]);
  return answer(errors, async () => {
    const page = await computeCredits(
      input.month,
      { budgetMs: CREDITS_BUDGET_MS, after: input.after ?? null },
      { audit: staffAudit(context) },
    );
    return { ...page.month, failed: page.failed, done: page.done, next: page.next };
  });
});

export const creditsApply = impl.credits.apply.handler(async ({ input, errors, context }) => {
  check(errors, [...monthIssues(input.month), ...idIssues(input.after, 'after')]);
  return answer(errors, async () => {
    const page = await applyCredits(
      input.month,
      { budgetMs: CREDITS_BUDGET_MS, after: input.after ?? null },
      { audit: staffAudit(context) },
    );
    return { applied: page.applied, failed: page.failed, done: page.done, next: page.next };
  });
});

export const creditsHold = impl.credits.hold.handler(async ({ input, errors }) => {
  check(errors, monthIssues(input.month));
  return answer(errors, () => setHeld(input.month, input.held));
});

export const creditsWaive = impl.credits.waive.handler(async ({ input, errors }) => {
  const issues: Issue[] = UUID.test(input.tenantId)
    ? []
    : [{ path: 'tenantId', code: 'invalid_id' }];
  issues.push(...monthIssues(input.month));
  const reason = input.reason.trim();
  if (reason.length === 0) issues.push({ path: 'reason', code: 'required' });
  else if (reason.length > MAX_REASON) issues.push({ path: 'reason', code: 'too_long' });
  check(errors, issues);
  return answer(errors, () => waiveCredit(input.tenantId, input.month, reason));
});
