// The re-check of T13A's entries on a device with offline use (docs/design/part-21.md 2.2, 2.5;
// permissions §5.6; T21CS13a). `device.open` checks them at a start only, but an `active` answer of
// `offline.check` renews the window of everything the device keeps. So `recheckAll` (`workset.ts`)
// sends their rows too, and what the server answers is applied here by the rules of a start
// (src/device/live.ts): a row answered as the same stays, a changed one is replaced (a label goes),
// every other row goes, and an entry of a type that is not as it was goes whole.
//
// The entries are opened with the device key of the `wrap`, the one key a start without a connection
// and the read source have; what it does not open they do not show either. Nothing here logs.
import type { RecordRow } from '@erp/records/model';
import type { IndexItem } from '../device/format.ts';
import { stripRow } from '../device/persist.ts';
import { type DeviceStore, type LoadedEntry, openDeviceStore } from '../device/store.ts';
import { type OfflineCheckAnswer, unwrapDeviceKey } from './grant.ts';

type CheckedType = OfflineCheckAnswer['types'][number];
type Row = Parameters<typeof stripRow>[0];

/** The device copy of a profile, with the entries a re-check is about. */
export interface Copy {
  store: DeviceStore;
  entries: LoadedEntry[];
}

/** An entry as it is after the check; null when nothing of it is left. */
type Kept = { value: unknown; items: IndexItem[] } | null;

/** How many rows of one query key are deleted: one per tab that stored it at the same moment. */
const DROP_TRIES = 8;

const rowId = (typeId: string, id: string): string => JSON.stringify([typeId, id]);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The entries with record data of `profile`, of the versions `now` names: one of other versions is
 * shown to nobody (`source.ts`, `boot-offline.ts`). Null without a `wrap` that opens.
 */
export async function copyOf(
  profile: string,
  now: Pick<OfflineCheckAnswer, 'permissionsVersion' | 'configVersion'>,
): Promise<Copy | null> {
  const key = await unwrapDeviceKey(profile);
  if (!key) return null;
  const store = await openDeviceStore(profile, key, { keepUnopened: true });
  const entries = (await store.load()).filter(
    (entry) =>
      entry.typeId !== null &&
      entry.permissionsVersion === now.permissionsVersion &&
      entry.configVersion === now.configVersion,
  );
  return { store, entries };
}

/** The rows of the entries, each id once, at the lowest version an entry holds it at. */
export function copiedItems({ entries }: Copy): { typeId: string; id: string; version: number }[] {
  const items = new Map<string, { typeId: string; id: string; version: number }>();
  for (const { t, i, v } of entries.flatMap((entry) => entry.items)) {
    const held = items.get(rowId(t, i));
    if (!held || v < held.version) items.set(rowId(t, i), { typeId: t, id: i, version: v });
  }
  return [...items.values()];
}

/**
 * Makes the entries hold what `answers` (to `copiedItems`) say; `types` are the readable types of
 * now. An entry the page stored anew meanwhile holds a newer answer and is left. Rejects when a
 * write fails, and when `alive` throws: then nothing may be renewed.
 */
export async function patchCopy(
  { store, entries }: Copy,
  types: readonly CheckedType[],
  answers: readonly OfflineCheckAnswer[],
  alive: () => void,
): Promise<void> {
  const byId = new Map(types.map((type) => [type.typeId, type]));
  const same = new Set<string>();
  const changed = new Map<string, RecordRow>();
  for (const answer of answers) {
    for (const { typeId, ids } of answer.same) for (const id of ids) same.add(rowId(typeId, id));
    for (const row of answer.changed as RecordRow[]) changed.set(rowId(row.typeId, row.id), row);
  }
  for (const entry of entries) {
    const type = byId.get(entry.typeId ?? '');
    const kept = type?.digest === entry.digest ? keep(entry, type, same, changed) : null;
    if (kept?.value === entry.value) continue;
    alive();
    if ((await store.read(entry.queryKey))?.storedAt !== entry.storedAt) continue;
    if (!kept) {
      await dropWhole(store, entry);
      continue;
    }
    await store.put(entry.queryKey, entry.kind, entry.typeId, kept.value, { ...entry, ...kept });
  }
}

/**
 * Deletes `entry` and what lies under it: two tabs that stored its key at once left two rows, and
 * nobody asked the server about the older one. Rejects when it is still there.
 */
async function dropWhole(store: DeviceStore, { queryKey, storedAt }: LoadedEntry): Promise<void> {
  for (let tries = 0; tries < DROP_TRIES; tries += 1) {
    await store.drop([queryKey]);
    const left = await store.read(queryKey);
    if (!left || left.storedAt > storedAt) return;
  }
  throw new Error('An entry of the device copy could not be deleted.');
}

/** What is left of `entry`; its own `value` when every row of it is as the server has it. */
function keep(
  entry: LoadedEntry,
  { typeId, offDevice }: CheckedType,
  same: ReadonlySet<string>,
  changed: ReadonlyMap<string, RecordRow>,
): Kept {
  const held = new Map(entry.items.map((item) => [item.i, item.v]));
  /** The row as it may stay: itself when it is unchanged and holds no value of an off-device field. */
  const take = (row: Row): Row | null => {
    const id = rowId(typeId, row.id);
    const next = changed.get(id) ?? (same.has(id) && held.get(row.id) === row.version ? row : null);
    if (!next) return null;
    const values = isObject(next.values) ? next.values : {};
    const tagged = offDevice.some((field) => Object.hasOwn(values, field));
    return tagged ? stripRow(next as unknown as Row, offDevice) : (next as unknown as Row);
  };
  const itemsOf = (rows: readonly Row[]): IndexItem[] =>
    rows.map((row) => ({ t: typeId, i: row.id, v: row.version }));
  const { value } = entry;
  if (!isObject(value)) return null;

  if (entry.kind === 'record') {
    const row = take(value as unknown as Row);
    return row && { value: row, items: itemsOf([row]) };
  }
  if (entry.kind === 'list') {
    const page = Array.isArray(value.pages) ? value.pages[0] : undefined;
    if (!isObject(page) || !Array.isArray(page.rows)) return null;
    const before = page.rows as Row[];
    const rows = before.map(take).filter((row) => row !== null);
    if (rows.length === before.length && rows.every((row, at) => row === before[at])) {
      return { value, items: entry.items };
    }
    return { value: { ...value, pages: [{ ...page, rows }] }, items: itemsOf(rows) };
  }
  // A label may be made of any value of its record, an off-device one too.
  if (entry.kind !== 'labels' || offDevice.length > 0) return null;
  const items = entry.items.filter(
    ({ i }) => same.has(rowId(typeId, i)) && !changed.has(rowId(typeId, i)),
  );
  if (items.length === entry.items.length) return { value, items };
  if (items.length === 0) return null;
  return { value: Object.fromEntries(items.map(({ i }) => [i, value[i]])), items };
}
