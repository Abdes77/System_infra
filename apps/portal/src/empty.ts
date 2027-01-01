// What holds something of a signed-in person registers here how it is emptied: the root view empties
// all of it when the portal of an open page is gone (QU23.5).
const emptying = new Set<() => void>();

/** Registers `fn`, which empties one cache; returns the function that takes it out again. */
export function onEmpty(fn: () => void): () => void {
  emptying.add(fn);
  return () => void emptying.delete(fn);
}

/** Empties everything that is registered; one that fails does not keep the next from it. */
export function emptyAll(): void {
  for (const fn of emptying) {
    try {
      fn();
    } catch (error) {
      console.error(error);
    }
  }
}
