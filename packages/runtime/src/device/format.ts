// The browser's storage layout of the device copy (docs/design/part-13.md section 3, "Browser
// storage (T13A), for part 21", and 10.1). Part 21 builds on this layout: it may add object stores
// by raising `DEVICE_DB_VERSION`, never change the meaning of a field below.
//
// What stays readable at rest (design 2.3, Q13.13): a profile row's `profile`, `storeId`,
// `format`, times, `bytes` and `branding`; an entry row's `kind`, `typeId` (a schema id), sizes,
// times and the two version numbers. An entry's `key` is an opaque random handle, never the query
// key; the query key, the index items, the type digest and the value are inside `sealed`.

/** The IndexedDB database of the device copy, one per address. */
export const DEVICE_DB = 'erp-device';
/** Its version: 1 holds the stores `profiles` and `entries`. */
export const DEVICE_DB_VERSION = 1;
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
