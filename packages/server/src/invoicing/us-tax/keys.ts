// The keys of stored tax rows, which have no column for `UsTaxRow.key` (T15US04a). Pure. For the
// rows of `applyAnswer` stored with ids made in their order, these are the keys it gave them.

export interface StoredTaxRow {
  id: string;
  lineId: string;
  level: string | null;
  region: string | null;
  code: string | null;
  name: string | null;
}

/** By row id. Rows of one jurisdiction on one line are told apart in ascending order of id. */
export function jurisdictionKeys(rows: readonly StoredTaxRow[]): Map<string, string> {
  const keys = new Map<string, string>();
  const used = new Set<string>();
  const ordered = [...rows].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const row of ordered) {
    const stem = row.level
      ? `${row.lineId}:${row.level}:${row.region ?? ''}:${row.code || (row.name ?? '')}`
      : row.lineId;
    let key = stem;
    for (let n = 2; used.has(key); n++) key = `${stem}:${n}`;
    used.add(key);
    keys.set(row.id, key);
  }
  return keys;
}

/** The same jurisdiction on another line (a credit note's own line). */
export function keyOnLine(key: string, fromLineId: string, toLineId: string): string {
  if (key !== fromLineId && !key.startsWith(`${fromLineId}:`)) {
    throw new RangeError('tax keys: the key is not one of the line');
  }
  return toLineId + key.slice(fromLineId.length);
}
