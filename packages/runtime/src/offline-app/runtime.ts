// What the runtime's data layer needs for offline use (docs/design/part-21.md 2.13, 2.14, 4.3):
// the option `offline` of `RuntimeDataProvider`. Without it the data layer is as it always was.
import type { Scope } from '@erp/records/expr';
import type { RecordRow, RecordTypeDef } from '@erp/records/model';
import type { Connection } from '../offline/connection.ts';
import type { PendingView } from '../offline/overlay.ts';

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

/** Offline use, as `RuntimeDataProvider` gets it. */
export interface OfflineRuntime {
  connection: Connection;
  /** The changes waiting in the queue (`pendingView` of its items); the same object while they are. */
  pending(): PendingView;
  /**
   * Called when `pending()` or `source.open()` answers something else, so that what is on screen
   * follows; answers the function that stops it.
   */
  subscribe(listener: () => void): () => void;
  source: OfflineReadSource;
}
