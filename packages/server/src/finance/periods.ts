// Period locks (docs/design/part-15.md D9 and 4.4): per legal entity and area the last day that is
// closed, in `tenant.period_locks`. An admin moves it forward (`lockPeriod`) or, with a reason,
// back (`reopenPeriod`), each in one `commitChange` with object
// `{ kind: 'period_lock', id: '<entity id>:<area>' }`. Code that posts a document or writes a dated
// row asks `assertPeriodOpen` in its own change; the guards of migration 1510 hold the same rule in
// the database.
//
// Why a posting never slips past a lock: both sides take the row of the company first, the posting
// `for key share`, the locking `for update`, and read `tenant.period_locks` in a LATER statement,
// which has its own snapshot under READ COMMITTED. So one waits for the other and then sees what it
// committed, also when the company has no lock row yet. Whoever moves a lock holds no other row
// before the company's, and nobody takes a lock row without it, so there is no circle to wait in.
import {
  type Actor,
  commitChange,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import { fiscalYearOf, localDay } from '@erp/money';

/** The areas every workspace can lock; `all` closes every area. Later parts may name more. */
export const periodAreas = () => ['sales', 'purchases', 'inventory', 'ledger', 'all'] as const;

/** One stored lock: days up to and including `lockedThrough` are closed. */
export type PeriodLock = {
  legalEntityId: string;
  area: string;
  lockedThrough: string;
  /** Why it was last reopened; empty after a lock. */
  reason: string;
  version: number;
};

/** What a change of a lock needs of its caller; `now` is the clock, for tests. */
export interface PeriodCallContext {
  db: TenantDb;
  actor: Actor;
  now?: () => Date;
}

export interface LockInput {
  legalEntityId: string;
  area: string;
  through: string;
  /** The version the caller saw; 0 says it saw no lock. */
  expectedVersion?: number;
}
export interface ReopenInput extends LockInput {
  reason: string;
  expectedVersion: number;
}

/**
 * A company the tenant does not hold (unknown, malformed or another tenant's id, all alike), or no
 * lock to reopen.
 */
export class PeriodNotFound extends Error {
  readonly code = 'NOT_FOUND';
  constructor() {
    super('period lock not found');
    this.name = 'PeriodNotFound';
  }
}

/** The stored lock is not the one the caller saw. */
export class PeriodConflict extends Error {
  readonly code = 'CONFLICT';
  readonly reason = 'version';
  constructor() {
    super('period lock conflict: version');
    this.name = 'PeriodConflict';
  }
}

// ---------- rules ----------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The column check of `tenant.period_locks`. */
const AREA_FORM = /^[a-z][a-z_]{0,19}$/;
const REASON_MAX = 500;

const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);
const isArea = (value: unknown): value is string =>
  typeof value === 'string' && AREA_FORM.test(value);

/** Text PostgreSQL does not store as given (a NUL, half of a surrogate pair). */
const unstorable = (value: string): boolean => value.includes('\u0000') || /\p{Cs}/u.test(value);

/** `run()`, or null when it refuses its day (`RangeError` of `@erp/money`). */
function orNull<T>(run: () => T): T | null {
  try {
    return run();
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

/** A real calendar day `YYYY-MM-DD`. */
const isDay = (value: unknown): value is string =>
  typeof value === 'string' && orNull(() => fiscalYearOf(1, value)) !== null;

/**
 * The period (a month) of the fiscal year holding `day`, for years that start on day 1 of
 * `startMonth`: `FY2027-P03` is the third month of the fiscal year 2027 (`fiscalYearOf`).
 */
export function fiscalPeriodOf(
  startMonth: number,
  day: string,
): { label: string; start: string; end: string } {
  const year = fiscalYearOf(startMonth, day);
  const month = Number(day.slice(5, 7));
  const period = ((month - startMonth + 12) % 12) + 1;
  return {
    label: `FY${String(year.label).padStart(4, '0')}-P${String(period).padStart(2, '0')}`,
    // The month's first day opens a year that starts in it; its last day ends a year that starts
    // in the month after it.
    start: fiscalYearOf(month, day).start,
    end: fiscalYearOf((month % 12) + 1, day).end,
  };
}

// ---------- reads ----------

type SqlRunner = Pick<TenantReadTx, 'query' | 'tenantId'>;

const LOCK_COLUMNS = `legal_entity_id::text as "legalEntityId", area,
  locked_through::text as "lockedThrough", reason, version`;

/**
 * The locks of the tenant, or of one of its companies, by entity then area. An id the tenant does
 * not hold has none, whatever is wrong with it.
 */
export async function periodLocks(db: TenantDb, entityId?: string): Promise<PeriodLock[]> {
  if (entityId !== undefined && !isUuid(entityId)) return [];
  return db.read((tx) =>
    tx.query<PeriodLock>(
      `select ${LOCK_COLUMNS} from tenant.period_locks
        where tenant_id = $1::uuid and ($2::uuid is null or legal_entity_id = $2::uuid)
        order by legal_entity_id, area collate "C"`,
      [tx.tenantId, entityId ?? null],
    ),
  );
}

/** The areas a lock may name: the known ones, then any other the given locks hold. */
export function areasOf(locks: readonly PeriodLock[]): string[] {
  return [...new Set([...periodAreas(), ...locks.map((lock) => lock.area).sort()])];
}

/**
 * Throws `ValidationError` `{ path, code: 'period_locked' }` when `day` of the company is closed
 * for `area`. Called inside the change that posts, before anything that depends on the answer: it
 * keeps the company's row `for key share` until that change ends, so no lock can pass it, and
 * postings of one company do not wait for each other. An unknown company is `unknown_entity`.
 */
export async function assertPeriodOpen(
  tx: TenantWriteTx,
  entityId: string,
  area: string,
  day: string,
  path: string,
): Promise<void> {
  // A misspelt area would match no lock and leave every day open.
  if (!isArea(area)) throw new RangeError(`not an area of period locks: ${String(area)}`);
  const refused = (code: string) => new ValidationError([{ path, code }]);
  if (!isDay(day)) throw refused('invalid_day');
  if (!isUuid(entityId)) throw refused('unknown_entity');
  const entity = await tx.query(
    `select 1 from tenant.legal_entities
      where tenant_id = $1::uuid and id = $2::uuid for key share`,
    [tx.tenantId, entityId],
  );
  if (entity.length === 0) throw refused('unknown_entity');
  // A statement of its own, after the wait. A snapshot older than the wait (REPEATABLE READ,
  // SERIALIZABLE) could miss a lock, so there the period counts as locked, as in the guards.
  const [answer] = await tx.query<{ locked: boolean }>(
    `select current_setting('transaction_isolation') not in ('read committed', 'read uncommitted')
         or exists (
           select from tenant.period_locks
            where tenant_id = $1::uuid and legal_entity_id = $2::uuid
              and area in ($3, 'all') and locked_through >= $4::date
         ) as locked`,
    [tx.tenantId, entityId, area, day],
  );
  if (answer?.locked !== false) throw refused('period_locked');
}

// ---------- changes ----------

const refuse = (issues: ValidationIssue[]): void => {
  if (issues.length > 0) throw new ValidationError(issues);
};
const refuseThrough = (code: string): never => {
  throw new ValidationError([{ path: 'through', code }]);
};

/** The issues of the members both changes share, judged before any company is looked for. */
function memberIssues(input: LockInput): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!isArea(input.area)) issues.push({ path: 'area', code: 'invalid_area' });
  if (!isDay(input.through)) issues.push({ path: 'through', code: 'invalid_day' });
  return issues;
}

interface Step {
  action: string;
  topic: string;
  reason: string;
  /** No stored lock is `NOT_FOUND`. */
  needsLock: boolean;
  /** Refuses the new day beside the stored lock; `today` is the day in the company's time zone. */
  judge(stored: PeriodLock | null, today: string): void;
}

/** The lock's row, locked; read after the company's row is held, so it is the newest one. */
async function storedLock(
  tx: SqlRunner,
  legalEntityId: string,
  area: string,
): Promise<PeriodLock | null> {
  const [lock] = await tx.query<PeriodLock>(
    `select ${LOCK_COLUMNS} from tenant.period_locks
      where tenant_id = $1::uuid and legal_entity_id = $2::uuid and area = $3 for update`,
    [tx.tenantId, legalEntityId, area],
  );
  return lock ?? null;
}

/** One move of a lock: the company's row, then the lock's, the rules, then the write. */
async function moveLock(ctx: PeriodCallContext, input: LockInput, step: Step): Promise<PeriodLock> {
  if (!isUuid(input.legalEntityId)) throw new PeriodNotFound();
  // The stored form: the audit row and the event name the company as it is kept.
  const legalEntityId = input.legalEntityId.toLowerCase();
  const { area, through } = input;
  let before: PeriodLock | null = null;
  return commitChange<PeriodLock>(ctx.db, {
    actor: ctx.actor,
    action: step.action,
    object: { kind: 'period_lock', id: `${legalEntityId}:${area}` },
    authorize: async () => {},
    validate: async (tx) => {
      const [entity] = await tx.query<{ startMonth: number; timeZone: string }>(
        `select fiscal_year_start_month as "startMonth", time_zone as "timeZone"
           from tenant.legal_entities
          where tenant_id = $1::uuid and id = $2::uuid for update`,
        [tx.tenantId, legalEntityId],
      );
      if (!entity) throw new PeriodNotFound();
      before = await storedLock(tx, legalEntityId, area);
      if (!before && step.needsLock) throw new PeriodNotFound();
      // Version 0 is the state without a lock.
      if (input.expectedVersion !== undefined && input.expectedVersion !== (before?.version ?? 0)) {
        throw new PeriodConflict();
      }
      const period = orNull(() => fiscalPeriodOf(entity.startMonth, through));
      if (period?.end !== through) refuseThrough('not_period_end');
      step.judge(before, localDay(ctx.now?.() ?? new Date(), entity.timeZone));
    },
    apply: async (tx) => {
      const [after] = await tx.query<PeriodLock>(
        `insert into tenant.period_locks as l
           (tenant_id, legal_entity_id, area, locked_through, reason, updated_by)
         values ($1::uuid, $2::uuid, $3, $4::date, $5, $6::uuid)
         on conflict (tenant_id, legal_entity_id, area)
         do update set locked_through = excluded.locked_through, reason = excluded.reason,
           version = l.version + 1, updated_at = now(), updated_by = excluded.updated_by
         returning ${LOCK_COLUMNS}`,
        [tx.tenantId, legalEntityId, area, through, step.reason, ctx.actor.userId ?? null],
      );
      if (!after) throw new Error(`the period lock ${legalEntityId}:${area} was not written`);
      return after;
    },
    audit: (after) => ({
      changes: {
        lockedThrough: [before?.lockedThrough ?? null, after.lockedThrough],
        reason: [before?.reason ?? null, after.reason],
      },
    }),
    events: () => [{ topic: step.topic, payload: { legalEntityId, area, through } }],
  });
}

/**
 * `finance.period.lock`: closes the area of the company up to and including `through`, the last day
 * of a fiscal period that is over or ends today in the company's time zone. A lock only moves
 * forward; an archived company can be locked.
 */
export async function lockPeriod(ctx: PeriodCallContext, input: LockInput): Promise<PeriodLock> {
  refuse(memberIssues(input));
  return moveLock(ctx, input, {
    action: 'finance.period.lock',
    topic: 'finance.period.locked',
    reason: '',
    needsLock: false,
    judge: (stored, today) => {
      if (input.through > today) refuseThrough('in_future');
      if (stored && input.through <= stored.lockedThrough) refuseThrough('not_later');
    },
  });
}

/**
 * `finance.period.reopen`: moves the lock back to `through`, the last day of an earlier fiscal
 * period, so the days after it are open again. The reason is kept with the lock and in the audit
 * row; `NOT_FOUND` when the area of the company has no lock.
 */
export async function reopenPeriod(
  ctx: PeriodCallContext,
  input: ReopenInput,
): Promise<PeriodLock> {
  const issues = memberIssues(input);
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (reason === '') issues.push({ path: 'reason', code: 'required' });
  else if (unstorable(reason)) issues.push({ path: 'reason', code: 'invalid_value' });
  // Counted as the column check counts (code points).
  else if ([...reason].length > REASON_MAX) issues.push({ path: 'reason', code: 'too_long' });
  refuse(issues);
  return moveLock(ctx, input, {
    action: 'finance.period.reopen',
    topic: 'finance.period.reopened',
    reason,
    needsLock: true,
    judge: (stored) => {
      if (stored && input.through >= stored.lockedThrough) refuseThrough('not_earlier');
    },
  });
}
