// The offline grant of an enrolled device (docs/design/part-21.md 2.3, 2.5, 3.2, 4.3; T21CS02).
// At enrolment the browser makes the offline key, AES-GCM 256, not extractable: a script may use
// it but never read it out, and it never leaves the device. The `CryptoKey` object itself is kept
// in the store `offline` of `erp-device`; under it are sealed the device key of the last
// `device.open` answer (`wrap`, so the copy opens without a connection) and the stamp of the
// window (`until`, `maxDays`, the versions and the clock guard `seenAt`). Each sealed value is
// bound to its profile and slot by its additional data (`offlineWrapAad`, `offlineStampAad`).
//
// Every access goes through the page's one connection of `src/device/store.ts`. Changes to a
// profile's row run one after another in this page, and a write lands only while the stored row
// is still the one read (another tab's change makes it read again). Nothing here logs, and no
// error carries a key or a sealed value.
import type { TenantContract } from '@erp/api-contract';
import type { ContractRouterClient } from '@orpc/contract';
import { fromBase64url, importDeviceKey, seal, unseal } from '../device/crypto.ts';
import {
  OFFLINE_FORMAT,
  OFFLINE_STORE,
  type OfflineGrantRow,
  type OfflineStamp,
  offlineStampAad,
  offlineWrapAad,
  type Sealed,
} from '../device/format.ts';
import { req, transact } from '../device/idb.ts';
import { deviceDatabase } from '../device/store.ts';
import { wrapWipes } from './wipe.ts';

/** `seenAt` is written at most once in this many milliseconds of device time (design 2.5). */
export const OFFLINE_SEEN_WRITE_MS = 60_000;
/** A device clock further than this behind `seenAt` closes the window (design 2.5). */
export const OFFLINE_CLOCK_BACK_MS = 10 * 60_000;

const DAY_MS = 86_400_000;
const DEVICE_KEY_BYTES = 32;
/** Bound to a value sealed only to tell whether two device keys are the same one. */
const SAME_KEY_AAD = 'erp-device-same-key-v1';
/** How often a change is tried again when another tab changed the row in between. */
const WRITE_TRIES = 3;

type OfflineClient = ContractRouterClient<TenantContract>['offline'];
/** The answer of `offline.enroll`. */
export type OfflineEnrollAnswer = Awaited<ReturnType<OfflineClient['enroll']>>;
/** The answer of `offline.check`. */
export type OfflineCheckAnswer = Awaited<ReturnType<OfflineClient['check']>>;

/** What `enrollDevice` calls: `api.offline.enroll`. */
export interface OfflineEnrollApi {
  offline: { enroll(input: { label: string }): Promise<OfflineEnrollAnswer> };
}

/** What enrolment reads of `me`: the profile and the two versions. */
export interface OfflineGrantMe {
  user: { id: string };
  tenant: { id: string };
  permissionsVersion: number;
  configVersion: number;
}

/** A profile's grant, its stamp opened. `key` is the offline key (not extractable). */
export interface OfflineGrant {
  deviceId: string;
  key: CryptoKey;
  wrap: Sealed | null;
  stamp: OfflineStamp;
}

// ---------- helpers ----------

const chains = new Map<string, Promise<void>>();
/** The largest `seenAt` this page knows per profile (ms): spares a read when no write is due. */
const seenKnown = new Map<string, number>();
/** How often this page forgot a profile's grant: an enrolment running at that moment stops. */
const forgotten = new Map<string, number>();

/** Runs `work` after every earlier change of `profile` in this page. */
function serial<T>(profile: string, work: () => Promise<T>): Promise<T> {
  const before = chains.get(profile) ?? Promise.resolve();
  const run = before.then(work);
  const tail = run.then(
    () => undefined,
    () => undefined,
  );
  chains.set(profile, tail);
  void tail.then(() => {
    if (chains.get(profile) === tail) chains.delete(profile);
  });
  return run;
}

function checkProfile(profile: unknown, where: string): asserts profile is string {
  if (typeof profile !== 'string' || profile === '') {
    throw new TypeError(`${where}: the profile name is empty.`);
  }
}

/** Throws (without the text) unless `raw` is a device key: 32 bytes of base64url text. */
function checkDeviceKey(raw: unknown, where: string): asserts raw is string {
  const bytes = fromBase64url(raw);
  if (!bytes || bytes.length !== DEVICE_KEY_BYTES) {
    throw new TypeError(`${where}: the device key is not 32 bytes of base64url text.`);
  }
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

function isTime(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function isCount(value: unknown): value is number {
  return Number.isInteger(value);
}

/**
 * When the window ends on this device: at the server's `until`, and never more than `maxDays` of the
 * device's own time after the re-check. `until` is the server's time and is compared with the
 * device's clock: on a device whose clock is behind, the window would else be longer by as much.
 */
function windowEnd(until: string, maxDays: number, now: number): string {
  const end = Math.min(Date.parse(until), now + maxDays * DAY_MS);
  return Number.isFinite(end) ? iso(end) : until;
}

/** Exactly the fields of a stamp, or null when `value` is not one. */
function asStamp(value: unknown): OfflineStamp | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  if (!isTime(v.checkedAt) || !isTime(v.until) || !isTime(v.seenAt)) return null;
  if (!isCount(v.maxDays) || !isCount(v.permissionsVersion) || !isCount(v.configVersion)) {
    return null;
  }
  return {
    checkedAt: v.checkedAt,
    until: v.until,
    maxDays: v.maxDays,
    seenAt: v.seenAt,
    permissionsVersion: v.permissionsVersion,
    configVersion: v.configVersion,
  };
}

/** A row this build reads: of `OFFLINE_FORMAT`, with a secret key that is not extractable. */
function usable(row: OfflineGrantRow | null | undefined): row is OfflineGrantRow {
  if (!row || typeof row !== 'object' || row.format !== OFFLINE_FORMAT) return false;
  if (typeof row.deviceId !== 'string' || typeof row.stamp !== 'object' || row.stamp === null) {
    return false;
  }
  const key = row.key as CryptoKey | null | undefined;
  return typeof key === 'object' && key !== null && key.type === 'secret' && !key.extractable;
}

function sameSealed(a: Sealed | null | undefined, b: Sealed | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a.iv === b.iv && a.data === b.data;
}

async function readRow(profile: string): Promise<OfflineGrantRow | null> {
  const db = await deviceDatabase();
  const row = await transact(db, [OFFLINE_STORE], 'readonly', (tx) =>
    req<OfflineGrantRow | undefined>(tx.objectStore(OFFLINE_STORE).get(profile)),
  );
  return row ?? null;
}

/** The usable row of `profile` and its opened stamp, or null. */
async function readGrant(
  profile: string,
): Promise<{ row: OfflineGrantRow; stamp: OfflineStamp } | null> {
  const row = await readRow(profile);
  if (!usable(row)) return null;
  const stamp = asStamp(await unseal(row.key, row.stamp, offlineStampAad(profile)));
  return stamp ? { row, stamp } : null;
}

/**
 * Applies `change` to the grant of `profile`: `compute` sees the row and its stamp and answers
 * the new `wrap` and/or `stamp`, or null for no write. The write lands only while the stored row
 * is still the one read; else it reads again. Resolves with what was written, or null; with
 * `since` (`wrapWipes()` as it was), null too once a wipe took the `wrap` or the grant.
 */
async function update<T extends Partial<Pick<OfflineGrantRow, 'wrap' | 'stamp'>>>(
  profile: string,
  compute: (row: OfflineGrantRow, stamp: OfflineStamp) => Promise<T | null>,
  since?: number,
): Promise<T | null> {
  for (let attempt = 0; attempt < WRITE_TRIES; attempt++) {
    const read = await readGrant(profile);
    if (!read || (since !== undefined && wrapWipes() !== since)) return null;
    const change = await compute(read.row, read.stamp);
    if (!change) return null;
    const db = await deviceDatabase();
    const written = await transact(db, [OFFLINE_STORE], 'readwrite', async (tx) => {
      const store = tx.objectStore(OFFLINE_STORE);
      const now = await req<OfflineGrantRow | undefined>(store.get(profile));
      if (
        !usable(now) ||
        (since !== undefined && wrapWipes() !== since) ||
        now.deviceId !== read.row.deviceId ||
        !sameSealed(now.stamp, read.row.stamp) ||
        !sameSealed(now.wrap, read.row.wrap)
      ) {
        return false;
      }
      const next: OfflineGrantRow = { ...now, ...change };
      await req(store.put(next));
      return true;
    });
    if (written) return change;
  }
  return null;
}

/** Asks the browser to keep the site's storage; best effort, never a throw. */
async function askPersist(): Promise<void> {
  try {
    const storage = typeof navigator === 'undefined' ? undefined : navigator.storage;
    await storage?.persist?.();
  } catch {
    // The browser may refuse: the copy still works, it may only be cleared sooner.
  }
}

// ---------- the grant ----------

/**
 * Enrols this device for `me`'s profile: `offline.enroll` with `label` (nothing else is sent),
 * then the offline key (not extractable), the device key `rawDeviceKey` (the base64url text of
 * the `device.open` answer) sealed under it into `wrap`, and the stamp of the answer's window,
 * written in one `put`. Then asks the browser to persist the storage, without waiting for it: a
 * browser may ask the user first. Other changes of the profile never wait for the server's answer;
 * when `forgetGrant`, or a wipe of a grant, ran before it came, nothing is written and this rejects.
 */
export async function enrollDevice(
  api: OfflineEnrollApi,
  label: string,
  me: OfflineGrantMe,
  rawDeviceKey: string,
): Promise<OfflineGrant> {
  const profile = `${me.tenant.id}:${me.user.id}`;
  checkDeviceKey(rawDeviceKey, 'enrollDevice');
  const gone = () => `${forgotten.get(profile)} ${wrapWipes()}`;
  const before = gone();
  const answer = await api.offline.enroll({ label });
  const grant = await serial(profile, async () => {
    if (gone() !== before) {
      throw new Error('enrollDevice: the grant was forgotten while the device enrolled.');
    }
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
      'encrypt',
      'decrypt',
    ]);
    const at = Date.now();
    const now = iso(at);
    const stamp: OfflineStamp = {
      checkedAt: now,
      until: windowEnd(answer.until, answer.maxDays, at),
      maxDays: answer.maxDays,
      seenAt: now,
      permissionsVersion: me.permissionsVersion,
      configVersion: me.configVersion,
    };
    const row: OfflineGrantRow = {
      profile,
      deviceId: answer.deviceId,
      key,
      wrap: await seal(key, rawDeviceKey, offlineWrapAad(profile)),
      stamp: await seal(key, stamp, offlineStampAad(profile)),
      format: OFFLINE_FORMAT,
    };
    const db = await deviceDatabase();
    await transact(db, [OFFLINE_STORE], 'readwrite', async (tx) => {
      if (gone() !== before) {
        throw new Error('enrollDevice: the grant was wiped while the device enrolled.');
      }
      await req(tx.objectStore(OFFLINE_STORE).put(row));
    });
    seenKnown.set(profile, at);
    return { deviceId: row.deviceId, key, wrap: row.wrap, stamp };
  });
  void askPersist();
  return grant;
}

/**
 * The grant of `profile`; null when there is none, it is of another format, or its stamp does
 * not open under this profile's additional data.
 */
export async function loadGrant(profile: string): Promise<OfflineGrant | null> {
  checkProfile(profile, 'loadGrant');
  const read = await readGrant(profile);
  if (!read) return null;
  const { row, stamp } = read;
  return { deviceId: row.deviceId, key: row.key, wrap: row.wrap, stamp };
}

/**
 * After an `active` answer of `offline.check`: the stamp takes the answer's `checkedAt`, `until` (as
 * `windowEnd` bounds it), `maxDays` and both versions; `seenAt` becomes the larger of the stored one
 * and `now`: a re-check never lowers it, so a clock that was set back cannot make room. Resolves
 * with the new stamp, or null (nothing written) without a grant or for another state.
 */
export function saveStamp(
  profile: string,
  answer: Pick<OfflineCheckAnswer, 'grant' | 'permissionsVersion' | 'configVersion' | 'checkedAt'>,
  now: number,
): Promise<OfflineStamp | null> {
  checkProfile(profile, 'saveStamp');
  const { grant } = answer;
  if (grant.state !== 'active' || grant.until === null || !Number.isFinite(now)) {
    return Promise.resolve(null);
  }
  const until = grant.until;
  return serial(profile, async () => {
    const saved: { stamp?: OfflineStamp } = {};
    const written = await update(profile, async (row, stored) => {
      const stamp: OfflineStamp = {
        checkedAt: answer.checkedAt,
        until: windowEnd(until, grant.maxDays, now),
        maxDays: grant.maxDays,
        seenAt: iso(Math.max(Date.parse(stored.seenAt), now)),
        permissionsVersion: answer.permissionsVersion,
        configVersion: answer.configVersion,
      };
      saved.stamp = stamp;
      return { stamp: await seal(row.key, stamp, offlineStampAad(profile)) };
    });
    if (!written || !saved.stamp) return null;
    seenKnown.set(profile, Date.parse(saved.stamp.seenAt));
    return saved.stamp;
  });
}

/**
 * Closes the window of `profile` on the device until the next `active` answer of `offline.check`:
 * the server ended offline use, and only the unsent changes keep the grant. A `wrap` written again
 * meanwhile (`device.open` knows nothing of the grant) then opens the copy to nobody.
 */
export async function closeWindow(profile: string): Promise<void> {
  checkProfile(profile, 'closeWindow');
  await serial(profile, () =>
    update(profile, async (row, stored) => {
      const stamp: OfflineStamp = { ...stored, until: iso(0) };
      return { stamp: await seal(row.key, stamp, offlineStampAad(profile)) };
    }),
  );
}

/**
 * Raises `seenAt` to `now` (the clock guard, design 2.5): never lowers it, and writes only when
 * `now` is at least `OFFLINE_SEEN_WRITE_MS` past the stored one, so at most once a minute.
 * Resolves true when it wrote.
 */
export function noteSeen(profile: string, now: number): Promise<boolean> {
  checkProfile(profile, 'noteSeen');
  if (!Number.isFinite(now)) return Promise.resolve(false);
  const known = seenKnown.get(profile);
  if (known !== undefined && now < known + OFFLINE_SEEN_WRITE_MS) return Promise.resolve(false);
  return serial(profile, async () => {
    const written = await update(profile, async (row, stored) => {
      const seenAt = Date.parse(stored.seenAt);
      if (now < seenAt + OFFLINE_SEEN_WRITE_MS) {
        seenKnown.set(profile, seenAt);
        return null;
      }
      const stamp: OfflineStamp = { ...stored, seenAt: iso(now) };
      return { stamp: await seal(row.key, stamp, offlineStampAad(profile)) };
    });
    if (written) seenKnown.set(profile, now);
    return written !== null;
  });
}

/**
 * Seals the device key `rawKey` (the base64url text of a `device.open` answer) under the offline
 * key of `profile` into `wrap`. Resolves false (nothing written) without a grant, and when a wipe
 * of 2.16 took the `wrap` meanwhile.
 */
export function wrapDeviceKey(profile: string, rawKey: string): Promise<boolean> {
  checkProfile(profile, 'wrapDeviceKey');
  checkDeviceKey(rawKey, 'wrapDeviceKey');
  const since = wrapWipes();
  return serial(profile, async () => {
    const written = await update(
      profile,
      async (row) => ({ wrap: await seal(row.key, rawKey, offlineWrapAad(profile)) }),
      since,
    );
    return written !== null;
  });
}

/**
 * The device key sealed in the `wrap` of `profile`, imported for AES-GCM (not extractable); null
 * when there is no grant or no `wrap`, or it does not open.
 */
export async function unwrapDeviceKey(profile: string): Promise<CryptoKey | null> {
  checkProfile(profile, 'unwrapDeviceKey');
  const row = await readRow(profile);
  if (!usable(row) || !row.wrap) return null;
  const raw = await unseal(row.key, row.wrap, offlineWrapAad(profile));
  if (typeof raw !== 'string') return null;
  try {
    return await importDeviceKey(raw);
  } catch {
    return null;
  }
}

/** Whether `rawKey` is the key `deviceKey` holds: neither can be read out of a `CryptoKey`. */
export async function sealsWith(deviceKey: CryptoKey, rawKey: string): Promise<boolean> {
  checkDeviceKey(rawKey, 'sealsWith');
  const sealed = await seal(await importDeviceKey(rawKey), true, SAME_KEY_AAD);
  return (await unseal(deviceKey, sealed, SAME_KEY_AAD)) === true;
}

/**
 * Whether the copy may be shown without a connection at `now` (ms, device clock; design 2.5):
 * only while `now` is before `until` and not more than `OFFLINE_CLOCK_BACK_MS` behind `seenAt`.
 */
export function windowOpen(stamp: OfflineStamp, now: number): boolean {
  const until = Date.parse(stamp.until);
  const seenAt = Date.parse(stamp.seenAt);
  if (!Number.isFinite(until) || !Number.isFinite(seenAt) || !Number.isFinite(now)) return false;
  return now < until && now >= seenAt - OFFLINE_CLOCK_BACK_MS;
}

/**
 * Deletes the grant of `profile`: its offline key, `wrap` and stamp. An enrolment of the profile
 * still running in this page writes nothing afterwards.
 */
export function forgetGrant(profile: string): Promise<void> {
  checkProfile(profile, 'forgetGrant');
  forgotten.set(profile, (forgotten.get(profile) ?? 0) + 1);
  return serial(profile, async () => {
    const db = await deviceDatabase();
    await transact(db, [OFFLINE_STORE], 'readwrite', (tx) =>
      req(tx.objectStore(OFFLINE_STORE).delete(profile)),
    );
    seenKnown.delete(profile);
  });
}
