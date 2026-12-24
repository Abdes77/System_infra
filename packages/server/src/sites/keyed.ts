// The lists several tracks add a line to (loaders, a withdrawn consent, an erased person): each
// entry has a key of its own, and a list runs in the order of its keys, whichever file came first.

export interface KeyedList<T> {
  /** Adds an entry; a key that is empty or already there is a `TypeError`. */
  add(key: string, entry: T): void;
  get(key: string): T | null;
  /** Every key, sorted. */
  keys(): string[];
  /**
   * The entries in the order of their keys. An empty list throws: this process never called
   * `registerSites()`, and clearing nothing must not look like having cleared everything.
   */
  inOrder(): T[];
}

/** An empty list; `what` names it in errors. */
export function keyedList<T>(what: string): KeyedList<T> {
  const entries = new Map<string, T>();
  const keys = (): string[] => [...entries.keys()].sort();
  return {
    add(key, entry) {
      if (key === '') throw new TypeError(`${what}: an empty key`);
      if (entries.has(key)) throw new TypeError(`${what}: the key ${key} is given twice`);
      entries.set(key, entry);
    },
    get: (key) => entries.get(key) ?? null,
    keys,
    inOrder() {
      if (entries.size === 0) throw new Error(`${what}: registerSites() was not called`);
      return keys().map((key) => entries.get(key) as T);
    },
  };
}
