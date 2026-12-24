// Reads a `jsonb` column that holds a map (the limits of a trial offer, the description of a plan).
// The pools of the platform database keep the driver's own encoding of a `jsonb` parameter, so JSON
// sent as text (`$n::jsonb` with `JSON.stringify`) is stored as one JSON string and not as the map
// (`$n::text::jsonb` is right). Until migration 5984 the staff API did that to these two columns.

export interface StoredMap<T> {
  /** The map; also the one a string is the text of; null when the value holds none. */
  map: Record<string, T> | null;
  /** False when the column did not hold a map itself: a fault, which was logged. */
  sound: boolean;
}

const mapOf = (value: unknown): Record<string, never> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, never>)
    : null;

/**
 * The map in `value`. Anything else than a map is logged as `platform.not_a_map` with the column and,
 * when known, the row, never with the value: no reader may take it for an empty map in silence.
 */
export function storedMap<T>(value: unknown, column: string, row?: string): StoredMap<T> {
  const map = mapOf(value);
  if (map) return { map, sound: true };
  console.error(`platform.not_a_map ${JSON.stringify({ column, row })}`);
  if (typeof value !== 'string') return { map: null, sound: false };
  try {
    return { map: mapOf(JSON.parse(value)), sound: false };
  } catch {
    return { map: null, sound: false };
  }
}
