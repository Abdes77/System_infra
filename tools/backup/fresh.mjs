// How old a copy is: which databases have no recent complete copy (dump and sidecar) in the store.
// Reads sidecars only.
import { latestCopy } from './store.mjs';

const MAX_AGE_MS = 26 * 60 * 60 * 1000;

/**
 * The names without a complete copy taken less than `maxAgeMs` before `now()`, as
 * `[{ name, takenAt }]`; `takenAt` is that of the newest complete copy, null when there is none.
 */
export async function staleCopies({ store, names, now = () => new Date(), maxAgeMs = MAX_AGE_MS }) {
  const at = now().getTime();
  const stale = [];
  for (const name of names) {
    // The newest daily copy, or a monthly one when no daily copy is left.
    const takenAt = (await latestCopy(store, name))?.sidecar.takenAt ?? null;
    // A time that cannot be read is not recent.
    if (!(at - Date.parse(takenAt) < maxAgeMs)) stale.push({ name, takenAt });
  }
  return stale;
}
