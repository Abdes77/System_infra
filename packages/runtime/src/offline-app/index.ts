// Offline use in the app (docs/design/part-21.md 4.3, track T21C): the modules that bind T21A's
// engine (`src/offline`) to the browser's storage, clock and API. The binding itself (binding.ts)
// is not exported as a value: only a device with a grant loads it (`loadOfflineUse`), so it stays
// out of the shell's first load (K6).
export type { OfflineApi, OfflineBinding, StartOfflineOptions } from './binding.ts';
export {
  enrollDevice,
  forgetGrant,
  loadGrant,
  noteSeen,
  OFFLINE_CLOCK_BACK_MS,
  OFFLINE_SEEN_WRITE_MS,
  type OfflineCheckAnswer,
  type OfflineEnrollAnswer,
  type OfflineEnrollApi,
  type OfflineGrant,
  type OfflineGrantMe,
  saveStamp,
  unwrapDeviceKey,
  windowOpen,
  wrapDeviceKey,
} from './grant.ts';
export { idbQueueStorage, QUEUE_READERS } from './idb-queue.ts';
export type {
  OfflineReadSource,
  OfflineRuntime,
  OfflineWrites,
  SubmitAnswer,
} from './runtime.ts';
export {
  applyGrant,
  OTHER_QUEUE_KEEP_MS,
  wipeOnFormat,
  wipeOnPermissions,
  wipeOnRefusal,
  wipeOnSignOut,
  wipeOnUnauthenticated,
  wipeOtherProfiles,
} from './wipe.ts';
export {
  type CheckedSets,
  createWorkingSets,
  type OfflineGrantAnswer,
  type WorkingSet,
  type WorkingSetApi,
  type WorkingSetManifest,
  type WorkingSetPolicy,
  type WorkingSetSync,
  type WorkingSets,
  type WorkingSetsOptions,
  type WorkingSetType,
} from './workset.ts';

type OfflineUse = Pick<
  typeof import('./binding.ts'),
  | 'createWorkingSets'
  | 'loadGrant'
  | 'noteSeen'
  | 'sealsWith'
  | 'startOffline'
  | 'unwrapDeviceKey'
  | 'wrapDeviceKey'
>;

/** Loads the code of offline use: the binding, the working sets it is given, and the grant. */
export async function loadOfflineUse(): Promise<OfflineUse> {
  const binding = await import('./binding.ts');
  const { createWorkingSets, loadGrant, noteSeen, sealsWith } = binding;
  const { startOffline, unwrapDeviceKey, wrapDeviceKey } = binding;
  return {
    createWorkingSets,
    loadGrant,
    noteSeen,
    sealsWith,
    startOffline,
    unwrapDeviceKey,
    wrapDeviceKey,
  };
}

/** Loads the code of the binding: `startOffline`. */
export async function loadStartOffline(): Promise<typeof import('./binding.ts').startOffline> {
  return (await import('./binding.ts')).startOffline;
}
