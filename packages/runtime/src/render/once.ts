// The guard of a press: what it starts runs once at a time.

/** Starts `work` unless a work of the same key is under way: null then, and `work` is not called. */
export type Once = <T>(key: string, work: () => Promise<T>) => Promise<T> | null;

/** A guard with keys of its own. A key is taken from the press to the end, also after an exception. */
export function createOnce(): Once {
  const underWay = new Set<string>();
  return (key, work) => {
    if (underWay.has(key)) return null;
    underWay.add(key);
    return (async () => {
      try {
        return await work();
      } finally {
        underWay.delete(key);
      }
    })();
  };
}
