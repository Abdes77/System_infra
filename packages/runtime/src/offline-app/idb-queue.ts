// The offline queue's storage on the device (docs/design/part-21.md 3.2, 4.1, 4.3; Q21.36): T21A's
// `QueueStorage` over the store `queue` of `erp-device`, so unsent changes survive a reload, a
// closed tab and the end of the session. Every item is one row `{ profile, seq, format, sealed }`,
// sealed under the offline key and bound to its profile and `seq` by the additional data
// (`offlineQueueAad`); only the profile name, the number, the format and the size are readable at
// rest. A row of `seq` 0 counts the numbers given out, so no two tabs get the same one.
//
// Sealing and unsealing happen outside transactions: a transaction ends while Web Crypto works.
// One `write` is one transaction. Rows of other profiles are never read, written or removed. A row
// this build cannot read (another key, a later format) stays where it is and is not returned.
// Nothing here logs, and no error carries a value of an item.
//
// `QUEUE_FORMAT` changes with the sealed shape of an item: the new format gets its own reader in
// `QUEUE_READERS` and every earlier reader stays, because a queue outlives the build that wrote it.
import { seal, unseal } from '../device/crypto.ts';
import { offlineQueueAad, QUEUE_FORMAT, QUEUE_STORE, type QueueRow } from '../device/format.ts';
import { req, transact, walk } from '../device/idb.ts';
import { deviceDatabase } from '../device/store.ts';
import type {
  QueueItem,
  QueueKind,
  QueueProblem,
  QueueState,
  QueueStorage,
} from '../offline/types.ts';

/** The `seq` of a profile's counter row; the items start at 1. */
const COUNTER_SEQ = 0;

/** The counter row of a profile: the highest number it has given out or stored. */
interface CounterRow {
  profile: string;
  seq: typeof COUNTER_SEQ;
  last: number;
}

// ---------- readers ----------

type Fields = Record<string, unknown>;

const KINDS: Record<QueueKind, true> = { create: true, update: true, remove: true };
const STATES: Record<QueueState, true> = {
  pending: true,
  sending: true,
  held: true,
  conflict: true,
  refused: true,
  old: true,
};

function isObject(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === 'string';
}

function isTime(value: unknown): value is string {
  return isText(value) && Number.isFinite(Date.parse(value));
}

function isWhole(value: unknown, min: number): value is number {
  return Number.isSafeInteger(value) && (value as number) >= min;
}

function isIssue(value: unknown): value is NonNullable<QueueProblem['issues']>[number] {
  if (!isObject(value) || !isText(value.path) || !isText(value.code)) return false;
  return value.ruleId === undefined || isText(value.ruleId);
}

/** What the engine and the overlay read of the server's current row. */
export function isRow(value: unknown): boolean {
  return isObject(value) && isText(value.id) && isWhole(value.version, 0) && isObject(value.values);
}

/** The problem of a format 1 item, or `undefined` when `value` is not one. */
function problemOf(value: unknown): QueueProblem | null | undefined {
  if (value === null) return null;
  if (!isObject(value)) return undefined;
  const { code, message, fields, reason, issues, current, waitReason } = value;
  if (!isText(code) || !isText(message)) return undefined;
  if (fields !== undefined && !(Array.isArray(fields) && fields.every(isText))) return undefined;
  if (reason !== undefined && !isText(reason)) return undefined;
  if (issues !== undefined && !(Array.isArray(issues) && issues.every(isIssue))) return undefined;
  if (current !== undefined && current !== null && !isRow(current)) return undefined;
  if (waitReason !== undefined && !isText(waitReason)) return undefined;
  return {
    code,
    message,
    ...(fields === undefined ? {} : { fields }),
    ...(reason === undefined ? {} : { reason }),
    ...(issues === undefined ? {} : { issues }),
    ...(current === undefined ? {} : { current: current as QueueProblem['current'] }),
    ...(waitReason === undefined ? {} : { waitReason }),
  };
}

/** An item of format 1: every field of `QueueItem`, or null. */
function readFormat1(opened: unknown): QueueItem | null {
  if (!isObject(opened)) return null;
  const { seq, commandId, kind, typeId, recordId, base, after, values } = opened;
  const { madeAt, tenantId, userId, state, attempts, nextAttemptAt } = opened;
  const problem = problemOf(opened.problem);
  if (!isWhole(seq, 1) || !isText(commandId) || !isText(typeId) || !isText(recordId)) return null;
  if (!isText(kind) || !Object.hasOwn(KINDS, kind)) return null;
  if (base !== null && !isWhole(base, 0)) return null;
  if (after !== null && !isWhole(after, 1)) return null;
  if (kind === 'remove' ? values !== null : !isObject(values)) return null;
  if (!isTime(madeAt) || !isText(tenantId) || !isText(userId)) return null;
  if (!isText(state) || !Object.hasOwn(STATES, state) || !isWhole(attempts, 0)) return null;
  if (nextAttemptAt !== null && !isTime(nextAttemptAt)) return null;
  if (problem === undefined) return null;
  return {
    seq,
    commandId,
    kind: kind as QueueKind,
    typeId,
    recordId,
    base,
    after,
    values: values as QueueItem['values'],
    madeAt,
    tenantId,
    userId,
    state: state as QueueState,
    attempts,
    nextAttemptAt,
    problem,
  };
}

/** One reader for every `QUEUE_FORMAT` up to the current one: what a row opens to, or null. */
export const QUEUE_READERS: Record<number, (opened: unknown) => QueueItem | null> = {
  1: readFormat1,
};

function readerOf(format: unknown) {
  if (typeof format !== 'number' || !Object.hasOwn(QUEUE_READERS, format)) return undefined;
  return QUEUE_READERS[format];
}

// ---------- the storage ----------

/** The item rows of `profile`: every number above the counter's. */
function itemsOf(profile: string): IDBKeyRange {
  return IDBKeyRange.bound([profile, COUNTER_SEQ], [profile, []], true, true);
}

async function lastGiven(store: IDBObjectStore, profile: string): Promise<number> {
  const row = await req<CounterRow | undefined>(store.get([profile, COUNTER_SEQ]));
  return row && isWhole(row.last, 0) ? row.last : 0;
}

/**
 * The queue of `profile` (`<tenant id>:<user id>`) on this device, sealed with `key`, the offline
 * key of its grant. `write` refuses with a `TypeError`, writing nothing, a `seq` in both lists, a
 * `seq` below 1 and an item that would not read back.
 */
export function idbQueueStorage({
  profile,
  key,
}: {
  profile: string;
  key: CryptoKey;
}): QueueStorage {
  if (typeof profile !== 'string' || profile === '') {
    throw new TypeError('idbQueueStorage: the profile name is empty.');
  }

  const rows = async (): Promise<QueueRow[]> => {
    const db = await deviceDatabase();
    return transact(db, [QUEUE_STORE], 'readonly', (tx) =>
      req<QueueRow[]>(tx.objectStore(QUEUE_STORE).getAll(itemsOf(profile))),
    );
  };

  return {
    async load() {
      // The keys give the rows in `seq` order.
      const opened = await Promise.all(
        (await rows()).map(async (row) => {
          const read = readerOf(row.format);
          if (!read) return null;
          const item = read(await unseal(key, row.sealed, offlineQueueAad(profile, row.seq)));
          return item?.seq === row.seq ? item : null;
        }),
      );
      return opened.filter((item) => item !== null);
    },

    async write(put, remove) {
      const removing = new Set(remove);
      for (const seq of removing) {
        if (!isWhole(seq, 1)) throw new TypeError(`write: ${seq} is not a sequence number.`);
      }
      const items = put.map((item) => {
        const clean = readerOf(QUEUE_FORMAT)?.(item);
        if (!clean) throw new TypeError(`write: the item at seq ${item.seq} is not a queue item.`);
        if (removing.has(clean.seq)) {
          throw new TypeError(`write: seq ${clean.seq} is in both put and remove`);
        }
        return clean;
      });
      if (items.length === 0 && removing.size === 0) return;
      // Sealed before the transaction. `seal` turns an item into text as it is called, so what
      // the caller changes afterwards is not written.
      const sealed = await Promise.all(
        items.map(
          async (item): Promise<QueueRow> => ({
            profile,
            seq: item.seq,
            format: QUEUE_FORMAT,
            sealed: await seal(key, item, offlineQueueAad(profile, item.seq)),
          }),
        ),
      );
      const db = await deviceDatabase();
      await transact(db, [QUEUE_STORE], 'readwrite', async (tx) => {
        const store = tx.objectStore(QUEUE_STORE);
        for (const seq of removing) await req(store.delete([profile, seq]));
        let highest = 0;
        for (const row of sealed) {
          await req(store.put(row));
          highest = Math.max(highest, row.seq);
        }
        // A stored number counts as given out, also after its row is removed.
        if (highest > 0 && highest > (await lastGiven(store, profile))) {
          const counter: CounterRow = { profile, seq: COUNTER_SEQ, last: highest };
          await req(store.put(counter));
        }
      });
    },

    async nextSeq() {
      const db = await deviceDatabase();
      // Read and raised in one read-write transaction: another tab's waits for this one to end.
      return transact(db, [QUEUE_STORE], 'readwrite', async (tx) => {
        const store = tx.objectStore(QUEUE_STORE);
        let stored = 0;
        await walk(store.openCursor(itemsOf(profile), 'prev'), (cursor) => {
          stored = (cursor.value as QueueRow).seq;
          return false;
        });
        const next = Math.max(stored, await lastGiven(store, profile)) + 1;
        const counter: CounterRow = { profile, seq: COUNTER_SEQ, last: next };
        await req(store.put(counter));
        return next;
      });
    },

    async bytes() {
      const encoder = new TextEncoder();
      return (await rows()).reduce(
        (sum, row) => sum + encoder.encode(JSON.stringify(row)).length,
        0,
      );
    },
  };
}
