// The start without a connection (docs/design/part-21.md 2.5, 2.15; Q21.44; T21CS09d):
// `bootOffline` answers a boot from the device copy when `device.open` cannot be asked. The offline
// grant of the most recent profile stands in for the server: while its window is open, its `wrap`
// opens the copy. What the boot shows is what the server last gave this user on this device; nothing
// of it is re-checked, so it says `offline: true` and the next answer of the server replaces it.
// It reads this one profile only and writes nothing but the clock guard.
import { loadGrant, noteSeen, unwrapDeviceKey, windowOpen } from '../offline-app/grant.ts';
import {
  type DeviceMe,
  isAnswer,
  keepsCopy,
  latestProfile,
  makeBoot,
  type OfflineBoot,
  storedConfig,
  underVersions,
} from './boot.ts';
import { unseal } from './crypto.ts';
import { DEVICE_FORMAT, DEVICE_INDEX_AAD } from './format.ts';
import { listDeviceProfiles, openDeviceStore } from './store.ts';

/**
 * The boot of the most recent profile at `now` (ms, device clock), without asking the server; null
 * for today's start: no profile, no grant, a stamp or `wrap` that does not open, a closed window (or
 * a clock set back, design 2.5), no stored `me` that keeps a copy, or anything that fails. It raises
 * `seenAt` before it reads the copy, so that a clock set back later closes the window.
 */
export async function bootOffline(now: number): Promise<OfflineBoot | null> {
  if (typeof indexedDB === 'undefined' || typeof crypto === 'undefined' || !crypto.subtle) {
    return null;
  }
  try {
    return await startOffline(now);
  } catch {
    return null;
  }
}

async function startOffline(now: number): Promise<OfflineBoot | null> {
  const row = latestProfile(await listDeviceProfiles());
  if (!row || row.format !== DEVICE_FORMAT) return null;
  const { profile, storeId, branding } = row;
  const stamp = (await loadGrant(profile))?.stamp;
  if (!stamp || !windowOpen(stamp, now)) return null;
  const key = await unwrapDeviceKey(profile);
  if (!key) return null;
  await noteSeen(profile, now);

  // The store deletes what its key does not open: a `wrap` older than the copy must not reach it.
  // The key is of the session of this very row; a copy that replaced it meanwhile is not touched.
  if (!row.index || !(await unseal(key, row.index, DEVICE_INDEX_AAD))) return null;
  const store = await openDeviceStore(profile, key, { storeId });
  const entries = await store.load('lastScreen');
  const storedMe = entries.find((entry) => entry.kind === 'me');
  const me = storedMe?.value as DeviceMe;
  const answer = {
    mode: 'device' as const,
    storeId,
    key: null,
    fresh: false,
    me,
    types: [],
    same: [],
    changed: [],
    checkedAt: stamp.checkedAt,
  };
  if (!storedMe || !isAnswer(answer) || !underVersions(storedMe, me) || !keepsCopy(me)) return null;
  if (`${me.tenant.id}:${me.user.id}` !== profile) return null;

  const seenAt = new Date(Math.max(Date.parse(stamp.seenAt), now)).toISOString();
  const boot = await makeBoot({
    answer,
    store,
    branding,
    config: storedConfig(entries, me),
    // Rows of other versions than the last re-check's may hold what the user no longer sees: as in
    // the read source (offline-app/source.ts), they are not shown.
    screen: entries.filter(
      (entry) =>
        entry.permissionsVersion === stamp.permissionsVersion &&
        entry.configVersion === stamp.configVersion,
    ),
    sent: new Map(),
    rest: false,
    offline: { open: () => windowOpen({ ...stamp, seenAt }, Date.now()) },
  });
  // Onto the boot itself: a copy of it would freeze `wiped`.
  return boot && Object.assign(boot, { offline: true as const, checkedAt: stamp.checkedAt });
}
