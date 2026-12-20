// The replay interface of a receiver (docs/design/part-31.md 5.2; contract sections 9 and 11).
//
// A signed envelope is valid for the whole skew window, so a receiver must remember the ids it
// has applied. The package cannot enforce this; the store of TS7E's routes (a table) must:
// - keep seen ids for at least 2 x `maxSkewSeconds` (default 600 s), so a replay inside the skew
//   is refused;
// - record the id in the same transaction that applies the envelope;
// - answer atomically per id: of two concurrent calls with one id, exactly one gets `false`.

export interface SeenStore {
  /** True when `id` was seen before; records it either way. Atomic per id. */
  seen(id: string): Promise<boolean>;
}

/** One process only, for tests; never forgets. TS7E's store is a table. */
export class MemorySeenStore implements SeenStore {
  readonly #ids = new Set<string>();

  async seen(id: string): Promise<boolean> {
    // No await between the check and the add: the single thread makes the pair atomic.
    if (this.#ids.has(id)) return true;
    this.#ids.add(id);
    return false;
  }
}
