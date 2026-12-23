// What this device may answer a read with when the server gives no answer (docs/design/part-21.md
// 2.5, 2.13, 4.3; T21CS06a): the `OfflineReadSource` of one profile, over its own grant and its
// own device copy, never another's. It is open only while the grant's window is
// (`windowOpen`), and tells the caller when that changes: at the end of the window by time, and at the
// next question after the clock was set back.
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
  /**
   * The server ended offline use: from this call on nothing is answered, whatever becomes of the
   * wipe. With `false` it is allowed again.
   */
  shut(ended: boolean): void;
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
  /** The server ended offline use (`shut`). */
  let ended = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The device copy, opened with the device key of one `wrap`. */
  let copy: { wrap: string; store: Promise<DeviceStore | null> } | null = null;

  const laterOf = (a: string, b: string): string => (Date.parse(a) >= Date.parse(b) ? a : b);
  const withSeen = (held: OfflineGrant, seenAt: string): OfflineGrant => ({
    ...held,
    stamp: { ...held.stamp, seenAt },
  });

  /**
   * Raises the clock guard too (design 2.5): in the grant held here, so that a clock set back closes
   * the window of a page that stays open as well, and on the device (`noteSeen` writes at most once
   * a minute).
   */
  function isOpen(): boolean {
    const at = now();
    if (stopped || ended || !grant || !windowOpen(grant.stamp, at)) return false;
    if (at > Date.parse(grant.stamp.seenAt)) grant = withSeen(grant, new Date(at).toISOString());
    noteSeen(name, at).catch(() => undefined);
    return true;
  }

  let looking = false;
  /** No timer tells that the clock was set: whoever asks finds out, and the others are told. */
  function open(): boolean {
    const is = isOpen();
    if (is !== told && !stopped && !looking) {
      looking = true;
      void reread().finally(() => {
        looking = false;
      });
    }
    return is;
  }

  /** Looks again when the window ends by time. */
  function arm(): void {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    if (stopped || !grant || !isOpen()) return;
    const left = Date.parse(grant.stamp.until) - now();
    timer = setTimeout(() => void reread(), Math.min(LONGEST_TIMER_MS, Math.max(0, left)));
  }

  async function reread(): Promise<void> {
    const read = await loadGrant(name).catch(() => null);
    if (stopped) return;
    // What this page has seen of the clock may not be written yet.
    const seenAt = grant && grant.deviceId === read?.deviceId ? grant.stamp.seenAt : null;
    grant = read && seenAt ? withSeen(read, laterOf(read.stamp.seenAt, seenAt)) : read;
    arm();
    if (isOpen() === told) return;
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
        // It may have ended while the entry was read.
        if (!entry || !open()) return undefined;
        if (entry.permissionsVersion !== held.stamp.permissionsVersion) return undefined;
        return entry.configVersion === held.stamp.configVersion ? entry.value : undefined;
      },
      async workingSet(typeId) {
        const rows = open() ? await workingSets?.rows(typeId) : null;
        return rows && open() ? rows : null;
      },
      labelFieldId: (typeId) => typeOf(typeId)?.labelFieldId ?? null,
      type: typeOf,
      scope: () => ({ user: { id: profile.userId }, now: new Date(now()).toISOString() }),
    },
    granted: () => !stopped && grant !== null,
    shut(value) {
      ended = value;
      if (!ended || !told) return;
      told = false;
      onChange();
    },
    reread,
    stop() {
      stopped = true;
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    },
  };
}
