// The vocabulary of the offline queue (docs/design/part-21.md 4.1; limits 2.11).
import type { BlockDataError } from '@erp/blocks';
import type { RecordRow, ValuesPatch } from '@erp/records/model';

/** What a queued change does (design 4.1). */
export type QueueKind = 'create' | 'update' | 'remove';

/** Where a queued change stands (design 4.1, 2.12). */
export type QueueState = 'pending' | 'sending' | 'held' | 'conflict' | 'refused' | 'old';

/** Why a change needs attention (design 4.1, 2.12). */
export interface QueueProblem {
  code: string;
  message: string;
  fields?: string[];
  reason?: string;
  /** With the `ruleId` of a rule of the record type that did not hold. */
  issues?: NonNullable<BlockDataError['issues']>;
  current?: RecordRow | null;
  waitReason?: string;
}

/** One change waiting on the device (design 4.1). Times are ISO strings in UTC. */
export interface QueueItem {
  seq: number;
  commandId: string;
  kind: QueueKind;
  typeId: string;
  recordId: string;
  base: number | null;
  after: number | null;
  /** `null` of a remove. A `null` in it is a field the user cleared, in a create too. */
  values: ValuesPatch | null;
  madeAt: string;
  tenantId: string;
  userId: string;
  state: QueueState;
  attempts: number;
  nextAttemptAt: string | null;
  problem: QueueProblem | null;
}

/** A change as the user makes it, before the queue numbers it (design 4.1, 2.11). */
export type QueueChange =
  | { kind: 'create'; typeId: string; recordId: string; values: ValuesPatch }
  | { kind: 'update'; typeId: string; recordId: string; base: number; values: ValuesPatch }
  | { kind: 'remove'; typeId: string; recordId: string; base: number };

/** Where the queue keeps its items; one `write` call is one atomic write (design 4.1). */
export interface QueueStorage {
  load(): Promise<QueueItem[]>;
  write(put: QueueItem[], remove: number[]): Promise<void>;
  nextSeq(): Promise<number>;
  bytes(): Promise<number>;
}

/** What one send came to (design 4.1 `classify.ts`, table of 2.12). Lives here to avoid a cycle. */
export type SendOutcome =
  | { kind: 'applied'; row: RecordRow | null }
  | { kind: 'retry' }
  | { kind: 'wait'; problem: QueueProblem }
  | { kind: 'conflict'; problem: QueueProblem }
  | { kind: 'refused'; problem: QueueProblem }
  | { kind: 'verify' }
  /** `problem`: the sign-in is too old or too weak; without one there is no session. */
  | { kind: 'auth'; problem?: QueueProblem }
  | { kind: 'refresh' };

/** Most items the queue holds (design 2.11). */
export const QUEUE_MAX_ITEMS = 1000;
/** Most bytes the queue holds (design 2.11). */
export const QUEUE_MAX_BYTES = 5 * 1024 * 1024;
/** Days after which an unsent change is `old` (design 2.11). */
export const QUEUE_SEND_AFTER_DAYS = 13;
