// Catalog keys of the offline queue (namespace `offlineQueue`, design 10.1, Q21.13). The engine
// never holds the sentences themselves: a view shows a key with `t(key, { count })`.

/** The keys of the texts the engine itself can produce. `full` is a plural (`_one`, `_other`). */
export const OFFLINE_QUEUE_TEXT = Object.freeze({
  full: 'offlineQueue:errors.full',
  recordGone: 'offlineQueue:errors.recordGone',
  old: 'offlineQueue:reasons.old',
  dependsOnRefused: 'offlineQueue:reasons.dependsOnRefused',
  idTaken: 'offlineQueue:reasons.idTaken',
  signIn: 'offlineQueue:reasons.signIn',
} as const);

export type OfflineQueueTextKey = (typeof OFFLINE_QUEUE_TEXT)[keyof typeof OFFLINE_QUEUE_TEXT];
