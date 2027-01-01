// The wipe rules of offline use (docs/design/part-21.md 2.16; Q21.45, Q21.46; T21CS10a): one
// function per trigger, over the six stores of `erp-device`. T13A's rules for its two stores
// (`profiles`, `entries`) stay where they are (src/device); what this file adds is what becomes of
// the working sets, the `wrap`, the queue and the grant. Each wipe is one transaction, and one that
// IndexedDB fails deletes the whole database, the queue too (`wipeStores`).
//
// Who calls: the app when a session ends (apps/client/src/api.ts), the binding for an answer of the
// server (binding.ts), the start for another profile or format and for a refused `device.open`
// (src/device/boot.ts; the app's re-check of the tenant's mode, apps/client/src/device.ts). A wipe knows
// nothing of what still runs: the binding stops its own writes first. The shell loads this file
// with its first load (K6), so it imports the device store and nothing of offline use.
import { unseal } from '../device/crypto.ts';
import {
  OFFLINE_FORMAT,
  OFFLINE_STORE,
  type OfflineGrantRow,
  type OfflineStamp,
  offlineStampAad,
  QUEUE_STORE,
  ROWS_STORE,
  WORKSETS_STORE,
} from '../device/format.ts';
import { req, transact } from '../device/idb.ts';
import { COPY_STORES, clearStores, deviceDatabase, rangeOf, wipeStores } from '../device/store.ts';
import type { OfflineGrantAnswer } from './workset.ts';

/** How long the unsent changes of another profile stay after its last re-check. */
export const OTHER_QUEUE_KEEP_MS = 14 * 86_400_000;

const SETS = [WORKSETS_STORE, ROWS_STORE];
const OFFLINE = [OFFLINE_STORE, QUEUE_STORE, ...SETS];
const ALL = [...COPY_STORES, ...OFFLINE];

let ended = 0;
/**
 * Grows with each wipe that takes a `wrap` or a grant: an enrolment or a `wrapDeviceKey` begun
 * before one writes nothing after it.
 */
export const wrapWipes = (): number => ended;

/** Deletes the rows of `profile`: their key is its name, or begins with it. */
async function drop(tx: IDBTransaction, stores: string[], profile: string): Promise<void> {
  for (const name of stores) {
    const store = tx.objectStore(name);
    await req(store.delete(profile));
    await req(store.delete(rangeOf(profile)));
  }
}

/** Takes the `wrap` out of the grants of `profile`, or of everybody. */
async function dropWraps(tx: IDBTransaction, profile?: string): Promise<void> {
  const store = tx.objectStore(OFFLINE_STORE);
  for (const row of await req<OfflineGrantRow[]>(store.getAll(profile))) {
    if (row.wrap) await req(store.put({ ...row, wrap: null }));
  }
}

/**
 * Signed out: every store of the address is emptied; with `profile` only what is that one's, for a
 * browser that holds another sign-in by then.
 */
export function wipeOnSignOut(profile?: string): Promise<void> {
  ended += 1;
  return wipeStores(ALL, (tx) =>
    profile === undefined ? clearStores(tx, ALL) : drop(tx, ALL, profile),
  );
}

/**
 * The server refused the session: the copies, the working sets and every `wrap` go. The queues and
 * the grants stay; a queue is sent once its own user signed in to its tenant again (2.17).
 */
export function wipeOnUnauthenticated(): Promise<void> {
  ended += 1;
  return wipeStores(ALL, async (tx) => {
    await clearStores(tx, [...COPY_STORES, ...SETS]);
    await dropWraps(tx);
  });
}

/**
 * The server answered `profile`'s device a grant that is not `active` (the feature gone counts as
 * `unknown`). Revoked by an admin: everything of the profile goes at once. Otherwise the queue and
 * the grant stay until the binding says that the queue is `sent`; the rest goes at once.
 */
export async function applyGrant(
  profile: string,
  { state, reason }: Pick<OfflineGrantAnswer, 'state' | 'reason'>,
  sent = false,
): Promise<void> {
  if (state === 'active') return;
  ended += 1;
  const all = sent || (state === 'revoked' && reason === 'admin');
  await wipeStores(ALL, async (tx) => {
    await drop(tx, all ? ALL : [...COPY_STORES, ...SETS], profile);
    await dropWraps(tx, profile);
  });
}

/** The user's rights changed: the working sets go, and are downloaded again under the new ones. */
export function wipeOnPermissions(profile: string): Promise<void> {
  return wipeStores(SETS, (tx) => drop(tx, SETS, profile));
}

/** The copy of `profile` was of another `DEVICE_FORMAT`; its queue has a format of its own. */
export function wipeOnFormat(profile: string): Promise<void> {
  return wipeStores(OFFLINE, async (tx) => {
    await drop(tx, SETS, profile);
    await dropWraps(tx, profile);
  });
}

/**
 * The server itself refused the user at `device.open` (`refusesUser` in src/device/boot.ts), as when
 * they are no member any more or the tenant is closed: for the copy of `profile`, or of every profile
 * of the address when none is named. `offline.check` and `me.get` are then refused as well, so no
 * answer about the grant ever comes: the working sets and the `wrap` go with the copy, which T13A's
 * rule wipes (src/device). Call it before that wipe: the profile row is what makes the next start ask
 * again after one that was interrupted. The queue and the grant stay, as after `UNAUTHENTICATED`, for
 * the day the session is the profile's again.
 */
export function wipeOnRefusal(profile?: string): Promise<void> {
  ended += 1;
  return wipeStores(OFFLINE, async (tx) => {
    if (profile === undefined) await clearStores(tx, SETS);
    else await drop(tx, SETS, profile);
    await dropWraps(tx, profile);
  });
}

/**
 * The server named `keep` as the signed-in profile: the working sets and the `wrap` of every other
 * one go. Its queue and grant stay for `OTHER_QUEUE_KEEP_MS` after its last re-check (by its stamp,
 * which its own offline key opens); without a stamp that opens nothing could ever be sent.
 */
export async function wipeOtherProfiles(keep: string, now: number): Promise<void> {
  const names = new Set<string>();
  const grants: OfflineGrantRow[] = [];
  const db = await deviceDatabase();
  await transact(db, OFFLINE, 'readonly', async (tx) => {
    for (const store of OFFLINE) {
      for (const key of await req(tx.objectStore(store).getAllKeys())) {
        names.add(String(Array.isArray(key) ? key[0] : key));
      }
    }
    grants.push(...(await req<OfflineGrantRow[]>(tx.objectStore(OFFLINE_STORE).getAll())));
  });
  names.delete(keep);
  if (names.size === 0) return;
  const waiting = new Set<string>();
  for (const { profile, key, stamp, format } of grants) {
    const opened = (await unseal(key, stamp, offlineStampAad(profile))) as OfflineStamp | null;
    const age = now - Date.parse(opened?.checkedAt ?? '');
    // A grant of a later build is that build's to judge.
    if (age < OTHER_QUEUE_KEEP_MS || format !== OFFLINE_FORMAT) waiting.add(profile);
  }
  await wipeStores(OFFLINE, async (tx) => {
    for (const name of names) {
      await drop(tx, waiting.has(name) ? SETS : OFFLINE, name);
      await dropWraps(tx, name);
    }
  });
}
