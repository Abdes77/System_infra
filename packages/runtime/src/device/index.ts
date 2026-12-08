// The browser's device copy (docs/design/part-13.md 4.1, 10.1): the storage layout, sealing and
// the store of one profile.
export { DEVICE_ENTRY_AAD, importDeviceKey, seal, unseal } from './crypto.ts';
export * from './format.ts';
export {
  DEVICE_LIST_MAX_ROWS,
  PERSIST_INTERVAL_MS,
  type PersistRules,
  persistQueries,
} from './persist.ts';
export {
  type DeviceStore,
  type EntryVersions,
  type LastScreen,
  type LoadedEntry,
  listDeviceProfiles,
  openDeviceStore,
  wipeAllDeviceCopies,
} from './store.ts';
