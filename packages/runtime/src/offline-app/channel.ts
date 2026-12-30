// What the tabs of one profile say to each other about its offline queue (docs/design/part-21.md
// 2.9, 4.3; T21CS06a), over the `BroadcastChannel` `erp.offline.<tenant id>:<user id>`. The tab
// that holds the Web Lock of the same name is the queue's only writer: the others ask it for a
// change (`ask`) and follow what it wrote (`wrote`). Every message names its tenant and user and
// is read through `readOfflineMessage`, which answers only messages of this profile, holding only
// the fields named here. The offline key is in no message.
import type { BlockDataError } from '@erp/blocks';
import type { RecordRow } from '@erp/records/model';
import { toDataError } from '../data/errors.ts';
import { QUEUE_FORMAT } from '../device/format.ts';
import { QueueFullError, QueueRecordGoneError } from '../offline/errors.ts';
import type { QueueProfile } from '../offline/queue.ts';
import type { QueueChange, QueueItem, QueueKind } from '../offline/types.ts';
import { isRow, QUEUE_READERS } from './idb-queue.ts';
import type { SubmitAnswer } from './runtime.ts';

/** A change of the queue that only its writer makes. `submit` also waits for the server. */
export type QueueOp =
  | { op: 'submit' | 'enqueue'; change: QueueChange }
  | { op: 'discard' | 'retry'; seq: number }
  | { op: 'resolve'; seq: number; keep: Record<string, 'mine' | 'theirs'> };

/** A command the server took: `row` is its answer (`null`: none came, or a remove). */
export interface Landed {
  kind: QueueKind;
  typeId: string;
  recordId: string;
  row: RecordRow | null;
}

export type OfflineMessage =
  /** The sender is the writer from now on: whoever still waits for an answer asks again. */
  | { kind: 'holder' }
  /**
   * A tab started, or its page read `me` while a change waits for a sign-in: a writer the server
   * has not confirmed (any more) asks it again.
   */
  | { kind: 'kick' }
  /**
   * Offline use of the profile ends on this device (2.16): with `all` nothing more is sent and
   * everything is wiped; else the queue is sent first.
   */
  | { kind: 'over'; all: boolean }
  /**
   * The queue was written. `types`: the types whose rows on the server may have changed by it;
   * `gone`: the items it removed.
   */
  | { kind: 'wrote'; types: string[]; gone: number[] }
  /** The server took a command; its item leaves the queue in the next write. */
  | { kind: 'landed'; landed: Landed }
  | { kind: 'ask'; request: string; op: QueueOp }
  /** The asked change is in the queue (`item` carries it), whatever becomes of its send. */
  | { kind: 'taken'; request: string; item: QueueItem | null }
  | { kind: 'answer'; request: string; answer: SubmitAnswer }
  | { kind: 'error'; request: string; error: WireError };

/** An error as it goes over the channel; `toDataError` reads it like an API error. */
export interface WireError {
  code: string;
  status?: number;
  message: string;
  data: {
    current?: RecordRow;
    fields?: string[];
    reason?: string;
    issues?: NonNullable<BlockDataError['issues']>;
    /** Of a full queue: how many changes wait. */
    count?: number;
  };
}

/** The name of the Web Lock and of the channel of `profile`. */
export const offlineTabsName = ({ tenantId, userId }: QueueProfile): string =>
  `erp.offline.${tenantId}:${userId}`;

// ---------- errors ----------

export function toWireError(error: unknown): WireError {
  const { code, message, current, fields, reason, issues } = toDataError(error);
  const status = (error as { status?: unknown } | null)?.status;
  return {
    code,
    message,
    ...(typeof status === 'number' ? { status } : {}),
    data: {
      ...(current ? { current } : {}),
      ...(fields ? { fields } : {}),
      ...(reason ? { reason } : {}),
      ...(issues ? { issues } : {}),
      ...(error instanceof QueueFullError ? { count: error.count } : {}),
    },
  };
}

/** The error to reject with: the queue's own two by their class, any other as an API error. */
export function fromWireError({ code, status, message, data }: WireError): Error {
  if (code === 'QUEUE_FULL') return new QueueFullError(data.count ?? 0);
  if (code === 'QUEUE_RECORD_GONE') return new QueueRecordGoneError();
  return Object.assign(new Error(message), {
    code,
    ...(status === undefined ? {} : { status }),
    data,
  });
}

// ---------- readers ----------

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText);
const isWhole = (value: unknown, min: number): value is number =>
  Number.isSafeInteger(value) && (value as number) >= min;
const isKind = (value: unknown): value is QueueKind =>
  value === 'create' || value === 'update' || value === 'remove';

/** `value` as a row of the record, or undefined. */
function readRow(value: unknown): RecordRow | undefined {
  if (!isRow(value)) return undefined;
  const row = value as RecordRow;
  return isText(row.typeId) && isText(row.createdAt) && isText(row.updatedAt) ? row : undefined;
}

/** An item of `profile`'s queue; null for none, undefined when it is not one. */
function readItem(value: unknown, profile: QueueProfile): QueueItem | null | undefined {
  if (value === null) return null;
  const item = QUEUE_READERS[QUEUE_FORMAT]?.(value);
  if (item?.tenantId !== profile.tenantId || item.userId !== profile.userId) return undefined;
  return item;
}

function readChange(value: unknown): QueueChange | null {
  if (!isObject(value)) return null;
  const { kind, typeId, recordId, base, values } = value;
  if (!isKind(kind) || !isText(typeId) || !isText(recordId)) return null;
  if (kind !== 'create' && !isWhole(base, 0)) return null;
  if (kind !== 'remove' && !isObject(values)) return null;
  const change =
    kind === 'create'
      ? { kind, typeId, recordId, values }
      : kind === 'update'
        ? { kind, typeId, recordId, base, values }
        : { kind, typeId, recordId, base };
  return change as QueueChange;
}

function readOp(value: unknown): QueueOp | null {
  if (!isObject(value)) return null;
  const { op, seq, keep } = value;
  if (op === 'submit' || op === 'enqueue') {
    const change = readChange(value.change);
    return change ? { op, change } : null;
  }
  if (!isWhole(seq, 1)) return null;
  if (op === 'discard' || op === 'retry') return { op, seq };
  if (op !== 'resolve' || !isObject(keep)) return null;
  if (!Object.values(keep).every((side) => side === 'mine' || side === 'theirs')) return null;
  return { op, seq, keep: { ...keep } as Record<string, 'mine' | 'theirs'> };
}

function readLanded(value: unknown): Landed | null {
  if (!isObject(value)) return null;
  const { kind, typeId, recordId } = value;
  if (!isKind(kind) || !isText(typeId) || !isText(recordId)) return null;
  const row = value.row === null ? null : readRow(value.row);
  if (row === undefined || (row && (row.typeId !== typeId || row.id !== recordId))) return null;
  return { kind, typeId, recordId, row };
}

function readAnswer(value: unknown, profile: QueueProfile): SubmitAnswer | null {
  if (!isObject(value)) return null;
  if (value.kind === 'applied') {
    const row = value.row === null ? null : readRow(value.row);
    return row === undefined ? null : { kind: 'applied', row };
  }
  if (value.kind !== 'queued') return null;
  const item = readItem(value.item, profile);
  return item === undefined ? null : { kind: 'queued', item };
}

function readError(value: unknown): WireError | null {
  if (!isObject(value) || !isObject(value.data)) return null;
  const { code, status, message, data } = value;
  if (!isText(code) || typeof message !== 'string') return null;
  const current = readRow(data.current);
  const clean = toWireError({ code, status, message, data: { ...data, current } });
  return isWhole(data.count, 0) ? { ...clean, data: { ...clean.data, count: data.count } } : clean;
}

/** `value` as a well-formed message of `profile`; null when it is not one. */
export function readOfflineMessage(value: unknown, profile: QueueProfile): OfflineMessage | null {
  if (!isObject(value)) return null;
  if (value.tenantId !== profile.tenantId || value.userId !== profile.userId) return null;
  const { kind, request } = value;
  if (kind === 'holder' || kind === 'kick') return { kind };
  if (kind === 'over') return { kind, all: value.all === true };
  if (kind === 'wrote') {
    const { types, gone } = value;
    if (!isTexts(types) || !Array.isArray(gone) || !gone.every((seq) => isWhole(seq, 1)))
      return null;
    return { kind, types: [...types], gone: [...gone] };
  }
  if (kind === 'landed') {
    const landed = readLanded(value.landed);
    return landed && { kind, landed };
  }
  if (!isText(request)) return null;
  switch (kind) {
    case 'ask': {
      const op = readOp(value.op);
      return op ? { kind, request, op } : null;
    }
    case 'taken': {
      const item = readItem(value.item, profile);
      return item === undefined ? null : { kind, request, item };
    }
    case 'answer': {
      const answer = readAnswer(value.answer, profile);
      return answer ? { kind, request, answer } : null;
    }
    case 'error': {
      const error = readError(value.error);
      return error ? { kind, request, error } : null;
    }
    default:
      return null;
  }
}
