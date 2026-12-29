// Names of columns from a header (docs/design/part-40.md 14.1): unique in the table, never empty.
import type { Cell } from './table.ts';

/** An empty name becomes `column_<n>`, n from 1; a repeated one `<name>_2`, `<name>_3`. A name that
 * stands in the header itself is never given to another column. `renamed`: how many were changed. */
export function columnNames(header: readonly Cell[]): { columns: string[]; renamed: number } {
  const own = new Set(header);
  const used = new Set<string>();
  const nextOf = new Map<string, number>();
  let renamed = 0;
  const columns = header.map((cell, i) => {
    const empty = cell === null || cell.trim() === '';
    const wanted = empty ? `column_${i + 1}` : cell;
    let name = wanted;
    if (used.has(wanted) || (empty && own.has(wanted))) {
      let n = nextOf.get(wanted) ?? 2;
      while (used.has(`${wanted}_${n}`) || own.has(`${wanted}_${n}`)) n++;
      nextOf.set(wanted, n + 1);
      name = `${wanted}_${n}`;
    }
    if (name !== cell) renamed++;
    used.add(name);
    return name;
  });
  return { columns, renamed };
}
