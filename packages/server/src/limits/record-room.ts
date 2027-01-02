// Whether a company has room for more records, for the places that add one with no request of a
// member behind them (docs/design/part-42.md 4.4; TOF1S07b): the inbox and the schedule ask here
// before each record they create, whoever's store writes it, and the job of an import before each
// record of a row. The limits are the company's own, its offer's included, at most 30 seconds old, as
// the request path has them (`runtimeReader` of ../middleware/tenant-state.ts) but for the seats, which
// are nothing here: to read those loads the billing and the sign-in, and the process of the websites,
// which asks here through the schedule, holds neither (tools/checks/deploy-build.mjs).
import { ORPCError } from '@orpc/server';
import { allowanceIn } from '../middleware/allowance.ts';
import { type RuntimeReader, runtimeReaderWith } from '../middleware/runtime.ts';
import {
  amountsHold,
  EXACT_RECORDS_MAX,
  type QuotaRefusal,
  quotaExceededError,
  quotaLimit,
  quotaRefusal,
  RECORDS_COUNT,
} from './quota.ts';
import { commandRan, liveRecordsOf } from './record-count.ts';

/**
 * The records a page shows beside the limit: where a small limit holds, those of the moment, as it is
 * judged (`quotaRefusal`); a company with more than its limit, and every other, sees the last measure.
 */
export async function recordsNow(
  tenantId: string,
  limits: Readonly<Record<string, number>>,
  measured: number,
): Promise<number> {
  const limit = quotaLimit(limits, RECORDS_COUNT.key);
  if (limit === null || limit > EXACT_RECORDS_MAX || !amountsHold(limits)) return measured;
  const now = await liveRecordsOf(tenantId)(limit + 1);
  return now <= limit ? now : Math.max(now, measured);
}

// Made at the first question.
let limitsReader: RuntimeReader | null = null;
async function limitsOf(tenantId: string): Promise<Readonly<Record<string, number>> | null> {
  limitsReader ??= runtimeReaderWith(async (_id, { limits }) => limits, undefined, allowanceIn);
  return (await limitsReader.get(tenantId))?.limits ?? null;
}

/** Replaces where the limits are read (tests); null: a new reader, which has kept nothing. */
export function setRecordRoomLimits(reader: RuntimeReader | null): void {
  limitsReader = reader;
}

/**
 * Before one record is created: throws `QUOTA_EXCEEDED` (`isRecordsFull`) when the company's limit
 * refuses it; where it is only counted, counts `over.records.count` and returns. A company the
 * platform does not know has no limit here. `commandId` is the command the create claims: one that
 * was carried out before made its record already and is not refused.
 */
export async function askForRecords(tenantId: string, commandId?: string | null): Promise<void> {
  const limits = await limitsOf(tenantId);
  if (limits === null) return;
  const refusal = await quotaRefusal(
    {
      tenantId,
      limits,
      count: liveRecordsOf(tenantId),
      repeats: () => commandRan(tenantId, commandId),
    },
    'records.count',
  );
  if (refusal) throw quotaExceededError(refusal);
}

const refusalWhereHeld = async (
  tenantId: string,
  limits: Readonly<Record<string, number>> | null,
  add: number,
): Promise<QuotaRefusal | null> =>
  limits === null || !amountsHold(limits)
    ? null
    : quotaRefusal({ tenantId, limits, count: liveRecordsOf(tenantId) }, 'records.count', add);

/** Whether `add` more records would be taken now; nothing is counted as over. */
export const roomForRecords = async (tenantId: string, add = 1): Promise<boolean> =>
  (await refusalWhereHeld(tenantId, await limitsOf(tenantId), add)) === null;

/** Throws as `askForRecords` while there is no room for one record; nothing is counted as over. */
export async function needRecordRoom(tenantId: string): Promise<void> {
  const refusal = await refusalWhereHeld(tenantId, await limitsOf(tenantId), 1);
  if (refusal) throw quotaExceededError(refusal);
}

/**
 * Before the job of an import creates the record of a row. The start of the import asked for all its
 * rows, but they are written later: under a limit that is held against the records of the moment
 * each row asks again, and a full company's import ends (`isRecordsFull`). Any other limit was asked
 * at the start alone, as before. A row that another run has just written (`commandId`) needs none.
 * `known`: the limits of the request that writes the rows itself, so that both of its questions go by the
 * same ones; what is read here is kept for 30 seconds and may be of before a payment.
 */
export async function needImportRoom(
  tenantId: string,
  commandId: string | undefined,
  known?: Readonly<Record<string, number>>,
): Promise<void> {
  const limits = known ?? (await limitsOf(tenantId));
  const limit = limits === null ? null : quotaLimit(limits, RECORDS_COUNT.key);
  if (limit === null || limit > EXACT_RECORDS_MAX) return;
  const refusal = await refusalWhereHeld(tenantId, limits, 1);
  if (refusal && !(await commandRan(tenantId, commandId))) throw quotaExceededError(refusal);
}

/** Whether `error` is the refusal of a company without room for another record. */
export const isRecordsFull = (error: unknown): boolean =>
  error instanceof ORPCError && error.code === 'QUOTA_EXCEEDED';
