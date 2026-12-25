// What the runtime's data layer needs for offline use (docs/design/part-21.md 2.13, 2.14, 4.3):
// the option `offline` of `RuntimeDataProvider`. Without it the data layer is as it always was.
import type { Scope } from '@erp/records/expr';
import type { RecordRow, RecordTypeDef } from '@erp/records/model';
import type { Connection } from '../offline/connection.ts';
import type { PendingView } from '../offline/overlay.ts';
import type { QueueChange, QueueItem } from '../offline/types.ts';

/**
 * What this device may answer a read with when the server gives no answer: the stores of the
 * signed-in user's own profile, never another's.
 */
export interface OfflineReadSource {
  /** True while the offline window is open; while it is closed nothing below is asked or shown. */
  open(): boolean;
  /** The value of the device copy's entry of `queryKey`, unsealed; `undefined` without one. */
  stored(queryKey: readonly unknown[]): Promise<unknown | undefined>;
  /** The rows of the type's working set; `null` when the device keeps none of the type. */
  workingSet(typeId: string): Promise<RecordRow[] | null>;
  /** The configuration's `ResolvedRecordType.labelFieldId` of the type. */
  labelFieldId(typeId: string): string | null;
  /**
   * The configuration's record type (`ResolvedRecordType` fits), by which a filter and a sort read
   * a row; `null` for a type the user's configuration does not have.
   */
  type(typeId: string): RecordTypeDef | null;
  /** Who reads and when: what the variables of a list's filter stand for. */
  scope(): Scope;
}

/**
 * What became of a submitted change: the server took it (`row` is its answer, `null` for a remove),
 * or it waits in the queue (`item` is the queued command; `null` when the change left none, as a
 * remove of a record that was only created on this device).
 */
export type SubmitAnswer =
  | { kind: 'applied'; row: RecordRow | null }
  | { kind: 'queued'; item: QueueItem | null };

/** Writing on an enrolled device (design 2.10): into the queue first, then to the server. */
export interface OfflineWrites {
  /** True while the device has an active grant; asked at each change. */
  active(): boolean;
  /**
   * Puts `change` into the queue in one atomic write and sends it at once unless the connection is
   * `offline`. Answers `applied` with the server's row, or `queued` when no answer came within
   * `REPLAY_TIMEOUT_MS` or there is no connection. On a conflict or refusal: a command this change
   * made is discarded and the call rejects with the server's error; a change merged into an earlier
   * command stays in the queue as needing attention and the answer is `queued`. A full queue
   * (`QueueFullError`) or a record removed on this device (`QueueRecordGoneError`) rejects with
   * nothing queued.
   */
  submit(change: QueueChange): Promise<SubmitAnswer>;
}

/** Offline use, as `RuntimeDataProvider` gets it. */
export interface OfflineRuntime {
  /**
   * Whose it is. The provider reads and writes through it only while its own `me` names them: a
   * sign-in in another tab is known there before the app takes this away.
   */
  owner?: { tenant: { id: string }; user: { id: string } };
  connection: Connection;
  /** The changes waiting in the queue (`pendingView` of its items); the same object while they are. */
  pending(): PendingView;
  /**
   * Called when `pending()` or `source.open()` answers something else, so that what is on screen
   * follows; answers the function that stops it.
   */
  subscribe(listener: () => void): () => void;
  source: OfflineReadSource;
  /** The way of writing; without it every change goes straight to the server, as it always did. */
  writes?: OfflineWrites;
}
