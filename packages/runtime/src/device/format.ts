// The browser's storage layout of the device copy (docs/design/part-13.md section 3, "Browser
// storage (T13A), for part 21", and 10.1). Part 21 builds on this layout: it may add object stores
// by raising `DEVICE_DB_VERSION`, never change the meaning of a field below.
//
// What stays readable at rest (design 2.3, Q13.13): a profile row's `profile`, `storeId`,
// `format`, times, `bytes` and `branding`; an entry row's `kind`, `typeId` (a schema id), sizes,
// times and the two version numbers. An entry's `key` is an opaque random handle, never the query
// key; the query key, the index items, the type digest and the value are inside `sealed`.
//
// Version 2 (part 21, docs/design/part-21.md 3.2) adds the stores `offline`, `queue`, `worksets`
// and `rows`; `profiles` and `entries` and every field above keep their meaning. Readable at rest
// in them: profile names, type ids, chunk and sequence numbers, the device id (an id of
// `tenant.offline_devices`, not record data), formats and sizes. The offline key is a `CryptoKey`
// made not extractable; the device key (`wrap`), the window (`stamp`), queued changes, working
// sets and their rows are sealed, each bound to its place by the additional data built below.

/** The IndexedDB database of the device copy, one per address. */
export const DEVICE_DB = 'erp-device';
/**
 * Its version: 1 holds the stores `profiles` and `entries`; 2 adds `offline`, `queue`, `worksets`
 * and `rows` (part 21).
 */
export const DEVICE_DB_VERSION = 2;
/** The format of the rows; a profile of another format is wiped (design 2.9). */
export const DEVICE_FORMAT = 1;
/** The most bytes one profile keeps; the least recently used entries go first. */
export const DEVICE_CAP_BYTES = 25 * 1024 * 1024;
/** The most bytes one sealed entry row may take; a larger one is not stored. */
export const DEVICE_ENTRY_MAX_BYTES = 1024 * 1024;
/** The most items of the sealed index (the server refuses more). */
export const DEVICE_INDEX_MAX = 1000;
/** The most record types of the sealed index. */
export const DEVICE_INDEX_TYPES_MAX = 20;
/** The additional data every sealed index is bound to (the server's `openIndex` checks it). */
export const DEVICE_INDEX_AAD = 'erp-device-index-v1';

/** A value sealed with AES-GCM: base64url text of the 12-byte IV and of the ciphertext plus tag. */
export interface Sealed {
  iv: string;
  data: string;
}

/** One stored record: its type id, its id and the version it was stored at. */
export interface IndexItem {
  t: string;
  i: string;
  v: number;
}

/** What an entry holds (design 2.4). */
export type EntryKind = 'me' | 'config' | 'list' | 'record' | 'labels';

/** The public branding of the tenant (the shape of `apps/client/src/api.ts`). */
export interface Branding {
  name: string;
  logoUrl: string | null;
  colors: { primary?: string; accent?: string };
}

/** A row of the store `profiles` (key path `profile`, `<tenant id>:<user id>`). Times are UTC ISO. */
export interface DeviceProfileRow {
  profile: string;
  storeId: string;
  format: number;
  createdAt: string;
  usedAt: string;
  bytes: number;
  index: Sealed | null;
  lastScreen: Sealed | null;
  branding: Branding | null;
}

/** A row of the store `entries` (key path `['profile', 'key']`, index `byUse`). */
export interface DeviceEntryRow {
  profile: string;
  /** An opaque random handle (22 base64url characters), never the query key. */
  key: string;
  kind: EntryKind;
  typeId: string | null;
  sealed: Sealed;
  bytes: number;
  storedAt: string;
  usedAt: string;
  permissionsVersion: number;
  configVersion: number;
}

// ---------- Version 2: offline use (part 21, docs/design/part-21.md 2.3, 2.5, 3.2) ----------

/** The store of the offline grant of each profile (key path `profile`). */
export const OFFLINE_STORE = 'offline';
/** The store of the queued changes (key path `['profile', 'seq']`), sealed under the offline key. */
export const QUEUE_STORE = 'queue';
/** The store of the working sets' manifests (key path `['profile', 'typeId']`), device key. */
export const WORKSETS_STORE = 'worksets';
/** The store of the working sets' rows (key path `['profile', 'typeId', 'chunk']`), device key. */
export const ROWS_STORE = 'rows';

/** The format of an `offline` row; a row of another format is not used. */
export const OFFLINE_FORMAT = 1;
/** The format of a `queue` row; readers exist for every format up to this one. */
export const QUEUE_FORMAT = 1;
/** The most bytes the working sets of one profile keep (rows and manifests). */
export const OFFLINE_ROWS_CAP_BYTES = 50 * 1024 * 1024;
/** The most records one sealed chunk of a working set holds. */
export const OFFLINE_WORKSET_CHUNK_ROWS = 100;

/**
 * A row of the store `offline`: the grant of one enrolled device for one profile. `key` is the
 * offline key, AES-GCM 256, made on the device with `extractable: false`; `wrap` is the device key
 * of the last `device.open` answer (its base64url text) sealed under it, `stamp` the
 * `OfflineStamp` sealed under it.
 */
export interface OfflineGrantRow {
  profile: string;
  /** The id of the device row on the server (`tenant.offline_devices`). */
  deviceId: string;
  key: CryptoKey;
  wrap: Sealed | null;
  stamp: Sealed;
  format: number;
}

/**
 * What an `offline` row's `stamp` opens to (design 2.5). Times are UTC ISO. `until` ends the
 * window; `seenAt` is the largest device time seen, the clock guard.
 */
export interface OfflineStamp {
  checkedAt: string;
  until: string;
  maxDays: number;
  seenAt: string;
  permissionsVersion: number;
  configVersion: number;
}

/** A row of the store `queue`: one queued change, sealed under the offline key. */
export interface QueueRow {
  profile: string;
  seq: number;
  format: number;
  sealed: Sealed;
}

/** A row of the store `worksets`: the sealed manifest of one type's working set. */
export interface WorksetRow {
  profile: string;
  typeId: string;
  sealed: Sealed;
  bytes: number;
}

/** A row of the store `rows`: one sealed chunk of at most `OFFLINE_WORKSET_CHUNK_ROWS` records. */
export interface RowsChunkRow {
  profile: string;
  typeId: string;
  chunk: number;
  sealed: Sealed;
  bytes: number;
}

/** The additional data of the device key sealed in a profile's `wrap`. */
export function offlineWrapAad(profile: string): string {
  return `erp-offline-wrap-v1|${profile}`;
}

/** The additional data of a profile's sealed `stamp`. */
export function offlineStampAad(profile: string): string {
  return `erp-offline-stamp-v1|${profile}`;
}

/** The additional data of the queued change `seq` of a profile. */
export function offlineQueueAad(profile: string, seq: number): string {
  return `erp-offline-queue-v1|${profile}|${seq}`;
}

/** The additional data of the manifest of a profile's working set of `typeId`. */
export function offlineWorksetAad(profile: string, typeId: string): string {
  return `erp-offline-workset-v1|${profile}|${typeId}`;
}

/** The additional data of chunk `chunk` of a profile's working set of `typeId`. */
export function offlineRowsAad(profile: string, typeId: string, chunk: number): string {
  return `erp-offline-rows-v1|${profile}|${typeId}|${chunk}`;
}
