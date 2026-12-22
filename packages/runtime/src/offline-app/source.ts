// What this device may answer a read with when the server gives no answer (docs/design/part-21.md
// 2.5, 2.13, 4.3; T21CS06a): the `OfflineReadSource` of one profile, over its own grant and its
// own device copy, never another's. It is open only while the grant's window is
// (`windowOpen`), and tells the caller when that changes, the end of the window by time included.
// A list may be answered from the profile's working sets, when the binding was given them.
import type { ResolvedRecordType } from '@erp/config';
import { type DeviceStore, openDeviceStore } from '../device/store.ts';
import type { QueueProfile } from '../offline/queue.ts';
import { loadGrant, noteSeen, type OfflineGrant, unwrapDeviceKey, windowOpen } from './grant.ts';
import type { OfflineReadSource } from './runtime.ts';
import type { WorkingSets } from './workset.ts';

/** The longest delay `setTimeout` takes. */
const LONGEST_TIMER_MS = 2 ** 31 - 1;

export interface ReadSourceOptions {
  profile: QueueProfile;
  /** Epoch milliseconds. */
  now: () => number;
  /** The record types of the user's configuration, as it is now. */
  recordTypes: () => readonly ResolvedRecordType[];
  /** The profile's working sets; without them the device keeps none of any type. */
  workingSets?: Pick<WorkingSets, 'rows'> | undefined;
  /** `source.open()` answers something else than before. */
  onChange: () => void;
}

export interface ProfileSource {
  source: OfflineReadSource;
  /** True while the profile has a grant on this device. */
  granted(): boolean;
  /** Reads the grant again (another tab, or a re-check, may have renewed or removed it). */
  reread(): Promise<void>;
  stop(): void;
}

export async function createReadSource(options: ReadSourceOptions): Promise<ProfileSource> {
  const { profile, now, recordTypes, workingSets, onChange } = options;
  const name = `${profile.tenantId}:${profile.userId}`;
  let grant: OfflineGrant | null = null;
  let told = false;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The device copy, opened with the device key of one `wrap`. */
  let copy: { wrap: string; store: Promise<DeviceStore | null> } | null = null;

  /** Raises the clock guard too (design 2.5): `noteSeen` writes at most once a minute. */
  function open(): boolean {
    const at = now();
    if (stopped || !grant || !windowOpen(grant.stamp, at)) return false;
    noteSeen(name, at).catch(() => undefined);
    return true;
  }

  /** Looks again when the window ends by time. */
  function arm(): void {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    if (stopped || !grant || !open()) return;
    const left = Date.parse(grant.stamp.until) - now();
    timer = setTimeout(() => void reread(), Math.min(LONGEST_TIMER_MS, Math.max(0, left)));
  }

  async function reread(): Promise<void> {
    const read = await loadGrant(name).catch(() => null);
    if (stopped) return;
    grant = read;
    arm();
    if (open() === told) return;
    told = !told;
    onChange();
  }

  /** The device copy under the device key the grant wraps now; null without one. */
  async function deviceCopy(wrap: string): Promise<DeviceStore | null> {
    if (copy?.wrap !== wrap) {
      // The `wrap` may be older than the copy (the user signed in again in another tab): what its
      // key does not open is not this source's to delete.
      const opening = unwrapDeviceKey(name).then((key) =>
        key ? openDeviceStore(name, key, { keepUnopened: true }) : null,
      );
      copy = { wrap, store: opening };
      opening.catch(() => {
        if (copy?.store === opening) copy = null;
      });
    }
    return copy.store;
  }

  const typeOf = (typeId: string): ResolvedRecordType | null =>
    recordTypes().find((type) => type.id === typeId) ?? null;

  await reread();

  return {
    source: {
      open,
      async stored(queryKey) {
        const held = grant;
        if (!held?.wrap || !open()) return undefined;
        const entry = await (await deviceCopy(held.wrap.data))?.read(queryKey);
        // An entry of other rights or another configuration than the last re-check's may hold what
        // the user no longer sees.
        if (!entry || entry.permissionsVersion !== held.stamp.permissionsVersion) return undefined;
        return entry.configVersion === held.stamp.configVersion ? entry.value : undefined;
      },
      workingSet: async (typeId) => (open() && (await workingSets?.rows(typeId))) || null,
      labelFieldId: (typeId) => typeOf(typeId)?.labelFieldId ?? null,
      type: typeOf,
      scope: () => ({ user: { id: profile.userId }, now: new Date(now()).toISOString() }),
    },
    granted: () => !stopped && grant !== null,
    reread,
    stop() {
      stopped = true;
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    },
  };
}
