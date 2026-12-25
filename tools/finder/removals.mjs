// The businesses staff took out of the catalogue (`platform.finder_removals`, migration 3902): what the
// import leaves out of a release, by the id of the place or by the record of any of its sources.
import { createHash } from 'node:crypto';

/**
 * `digest` tells one list from another, whatever the order of its rows.
 * @typedef {{ placeIds: Set<string>, records: Set<string>, digest: string }} Removals
 */

/** The dataset without its case: the publisher's page writes "Meta", its rows "meta". */
export const recordKey = (dataset, record) => JSON.stringify([dataset.toLowerCase(), record]);

/**
 * @param {Iterable<{ place_id: string | null, source: string | null, record_id: string | null }>} rows
 * @returns {Removals}
 */
export function removalsOf(rows) {
  const placeIds = new Set();
  const records = new Set();
  for (const { place_id: place, source, record_id: record } of rows) {
    if (place !== null) placeIds.add(place);
    if (source !== null && record !== null) records.add(recordKey(source, record));
  }
  const digest = createHash('sha256')
    .update(JSON.stringify([[...placeIds].sort(), [...records].sort()]))
    .digest('hex');
  return { placeIds, records, digest };
}

export const NO_REMOVALS = removalsOf([]);

/**
 * The list as it is now. The columns by name: the role of the import may read no other.
 * @param {(sql: string) => Promise<any[]>} ask
 */
export const readRemovals = async (ask) =>
  removalsOf(await ask('select place_id, source, record_id from platform.finder_removals'));
