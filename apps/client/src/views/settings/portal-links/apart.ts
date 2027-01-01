// What tells links to records of one name apart, so that no two buttons of the list have one name.

/** What tells a link from the others of its name; `number` when that is the same for some of them. */
export type Apart = { words: string; number: number | null };

/** Adds `item` to the list under `key`. */
function put<T>(groups: Map<string, T[]>, key: string, item: T): void {
  const group = groups.get(key);
  if (group) group.push(item);
  else groups.set(key, [item]);
}

/** An entry for each of `links` whose name another one has too; `wordsOf` is asked for those alone. */
export function tellApart<T extends { id: string }>(
  links: readonly T[],
  nameOf: (link: T) => string,
  wordsOf: (link: T) => string,
): Map<string, Apart> {
  const apart = new Map<string, Apart>();
  const named = new Map<string, T[]>();
  for (const link of links) put(named, nameOf(link), link);
  for (const same of named.values()) {
    if (same.length === 1) continue;
    const said = new Map<string, T[]>();
    for (const link of same) put(said, wordsOf(link), link);
    for (const [words, equal] of said) {
      equal.forEach(({ id }, at) => {
        apart.set(id, { words, number: equal.length === 1 ? null : at + 1 });
      });
    }
  }
  return apart;
}
