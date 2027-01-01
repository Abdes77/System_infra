// Whether a company has room for more records, for the places that add one with no request of a
// member behind them (docs/design/part-42.md 4.4; TOF1S07b): the inbox and the schedule ask here
// before each record they create, whoever's store writes it. The limits are the company's own, its
// offer's included (`runtimeReader`, at most 30 seconds old).
import { ORPCError } from '@orpc/server';
import { type RuntimeReader, runtimeReader } from '../middleware/tenant-state.ts';
import { amountsHold, type QuotaRefusal, quotaExceededError, quotaRefusal } from './quota.ts';
import { liveRecordsOf } from './record-count.ts';

let limitsReader: RuntimeReader = runtimeReader();

/** Replaces where the limits are read (tests); null: a new reader, which has kept nothing. */
export function setRecordRoomLimits(reader: RuntimeReader | null): void {
  limitsReader = reader ?? runtimeReader();
}

/**
 * Whether `add` more records pass the company's limit (`quotaRefusal`); null too for a company the
 * platform does not know. With `holdsOnly` nothing is asked, or counted as over, where the limit
 * does not refuse.
 */
async function refusalOf(
  tenantId: string,
  add: number,
  holdsOnly = false,
): Promise<QuotaRefusal | null> {
  const state = await limitsReader.get(tenantId);
  if (state === null || (holdsOnly && !amountsHold(state.limits))) return null;
  return quotaRefusal(
    { tenantId, limits: state.limits, count: liveRecordsOf(tenantId) },
    'records.count',
    add,
  );
}

/**
 * Before `add` records are created: throws `QUOTA_EXCEEDED` (`isRecordsFull`) when the company's
 * limit refuses them; where it is only counted, counts `over.records.count` and returns.
 */
export async function askForRecords(tenantId: string, add = 1): Promise<void> {
  const refusal = await refusalOf(tenantId, add);
  if (refusal) throw quotaExceededError(refusal);
}

/** Whether `add` more records would be taken now; nothing is counted as over. */
export const roomForRecords = async (tenantId: string, add = 1): Promise<boolean> =>
  (await refusalOf(tenantId, add, true)) === null;

/** Whether `error` is the refusal of `askForRecords`. */
export const isRecordsFull = (error: unknown): boolean =>
  error instanceof ORPCError && error.code === 'QUOTA_EXCEEDED';
