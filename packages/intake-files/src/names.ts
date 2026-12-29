// Names of columns and tables: never empty, never twice. A name is only text from the file, such
// as `__proto__`, so it is held in a `Map`, a `Set` or a list and never as a key of an object.

/**
 * The names with each empty one replaced by `whenEmpty(index)` and each repeated one given `_2`,
 * `_3`, the first suffix no other name uses (`a,a,a_2` gives `a,a_3,a_2`), and how many changed.
 * Linear in the number of names: each suffix of a name is tried once.
 */
function uniqueNames(
  given: readonly string[],
  whenEmpty: (index: number) => string,
): { names: string[]; changed: number } {
  const filled = given.map((name, i) => name || whenEmpty(i));
  const taken = new Set(filled);
  /** The next suffix to try for each name met so far. */
  const next = new Map<string, number>();
  const names = filled.map((name) => {
    let suffix = next.get(name);
    if (suffix === undefined) {
      next.set(name, 2);
      return name;
    }
    while (taken.has(`${name}_${suffix}`)) suffix++;
    next.set(name, suffix + 1);
    const unique = `${name}_${suffix}`;
    taken.add(unique);
    return unique;
  });
  return { names, changed: names.filter((name, i) => name !== given[i]).length };
}

/**
 * Column names from the cells of a header, already cut to `maxCellChars`; `changed` is the count of
 * the notice `header_renamed`. A suffix is not cut again: a name must stay unique.
 */
export const columnNames = (header: readonly string[]): { names: string[]; changed: number } =>
  uniqueNames(header, (i) => `column_${i + 1}`);

/** Gives the tables of a bundle, once it holds them all, their final names. */
export function nameTables(tables: readonly { name: string }[]): void {
  const { names } = uniqueNames(
    tables.map((table) => table.name),
    () => 'table',
  );
  for (const [i, table] of tables.entries()) table.name = names[i] as string;
}
