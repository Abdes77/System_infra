// Offline use in the app (docs/design/part-21.md 4.3, track T21C): the modules that bind T21A's
// engine (`src/offline`) to the browser's storage, clock and API.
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
