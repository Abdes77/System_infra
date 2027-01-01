// The browser's device copy (docs/design/part-13.md 4.1, 10.1): the storage layout, sealing,
// the store of one profile, writing it and starting from it.
export {
  BOOT_DEADLINE_MS,
  BOOT_HYDRATE_MS,
  BOOT_OPEN_TIMEOUT_MS,
  type BootDeviceOptions,
  bootDevice,
  bootWithoutCopy,
  type DeviceBoot,
  type DeviceMe,
  type DeviceOpenAnswer,
  keepsProfile,
  LAST_SCREEN_SETTLE_MS,
  latestProfile,
  type OfflineBoot,
  refusesUser,
} from './boot.ts';
export { bootOffline } from './boot-offline.ts';

/** Loads `bootOffline`: a start asks for it only without a connection, so the shell lacks it. */
export async function loadBootOffline(): Promise<typeof import('./boot-offline.ts').bootOffline> {
  return (await import('./boot-offline.ts')).bootOffline;
}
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
  hasOfflineGrant,
  type LastScreen,
  type LoadedEntry,
  listDeviceProfiles,
  openDeviceStore,
  wipeAllDeviceCopies,
} from './store.ts';
