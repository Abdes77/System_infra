// How old a copy is: which databases have no recent complete copy (dump and sidecar) in the store.
// Reads sidecars only.
import { latestCopy, parseKey } from './store.mjs';

const MAX_AGE_MS = 26 * 60 * 60 * 1000;

/**
 * The `takenAt` of the newest complete copy; null when there is none or it cannot be read. The
 * monthly copy is looked at as well: when its first try failed, a second run of that day takes it
 * hours after the daily one.
 */
async function newestTakenAt(store, name) {
  const copies = [await latestCopy(store, name)];
  const months = (await store.list(`${name}/monthly/`)).filter((k) => k.endsWith('.dump'));
  for (const key of months.reverse()) {
    const copy = await latestCopy(store, name, parseKey(key).date);
    copies.push(copy);
    if (copy) break;
  }
  const times = copies
    .map((c) => c?.sidecar?.takenAt)
    .filter((t) => typeof t === 'string' && !Number.isNaN(Date.parse(t)));
  return times.sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null;
}

/**
 * The names without a complete copy taken less than `maxAgeMs` before `now()`, as
 * `[{ name, takenAt }]`; `takenAt` is that of the newest complete copy, null when there is none.
 */
export async function staleCopies({ store, names, now = () => new Date(), maxAgeMs = MAX_AGE_MS }) {
  const at = now().getTime();
  const stale = [];
  for (const name of names) {
    const takenAt = await newestTakenAt(store, name);
    if (takenAt === null || at - Date.parse(takenAt) >= maxAgeMs) stale.push({ name, takenAt });
  }
  return stale;
}
