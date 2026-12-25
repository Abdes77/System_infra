// Which record a row of a source without a link may be (docs/design/part-40-changes.md 4.2 and D7).
// An import never picks one of two: whatever is not clear is left to a person.
import type { MatchInput, RowMatch } from './types.ts';

/** What one key of one field says. */
interface Named {
  /** The records with the key that have no link yet, each once, sorted. */
  free: readonly string[];
  /** Several records have the key, those with a link included. */
  unclear: boolean;
}
/** A key of several records, worked out once for all rows that have it. */
interface Crowd extends Named {
  /** The first row with the key, by its place in the list; `SEVERAL` once another has it too. */
  row: number;
}

/** In place of a row: several rows reach the record. */
const SEVERAL = -1;

/** What the keys of a row nobody has say. */
const NOTHING: readonly Named[] = [];

/**
 * For every row, in the order of the rows, the record it may be, or that a person must decide.
 *
 * - All rows of the object without a link must come in one call, never slice by slice: two rows
 *   with one key in two slices could both get the record.
 * - `one` is a proposal. The caller looks at `by`: a match by the field that names a record is only
 *   a suggestion (D4), and in a run nobody looks at, the caller holds every `one` as `suggested`,
 *   whatever the field. A row and a record that share an `info@` address look like one person to
 *   any rule.
 * - `several_records` gives all ids that come into question, which can be a single one; cutting a
 *   long list is the caller's. Rows with the same key may share one list: copy it to change it.
 *   Where several fields name records, the list is made when it is read: with a key of thousands
 *   of records on thousands of rows, all lists at once would fill the memory.
 */
export function matchRows({ rows, holders, taken }: MatchInput): Map<number, RowMatch> {
  // Per record without a link, the row that reaches it by any key, or that several do.
  const reachedBy = new Map<string, number>();
  const reach = (id: string, row: number): void => {
    const before = reachedBy.get(id);
    if (before === undefined) reachedBy.set(id, row);
    else if (before !== row) reachedBy.set(id, SEVERAL);
  };

  // Per field, the keys of several records. Their holders are gone through for the first and the
  // second row only, however many rows have the key.
  const crowds = holders.map(() => new Map<string, Crowd>());

  /**
   * What the key says to the row, or `null`: nobody has it, only records with a link, or `known`
   * alone, the first record that an earlier key of the row named.
   */
  const ask = (field: number, key: string, row: number, known: string | undefined) => {
    const list = holders[field]?.get(key);
    const only = list?.[0];
    if (list === undefined || only === undefined) return null;
    if (list.length === 1) {
      // Nothing new: that record is free, reached by the row already and in what it will be told.
      if (only === known || taken.has(only)) return null;
      reach(only, row);
      return { free: [only], unclear: false };
    }
    let crowd = crowds[field]?.get(key);
    if (!crowd) {
      // Holders are counted before the taken ones are left out. Otherwise an `info@` address of a
      // linked person and a free colleague would have one holder left, and link the row to the
      // colleague.
      const ids = [...new Set(list)];
      const free = ids.filter((id) => !taken.has(id)).sort();
      crowd = { free, unclear: ids.length > 1, row };
      crowds[field]?.set(key, crowd);
      for (const id of free) reach(id, row);
    } else if (crowd.row !== SEVERAL) {
      crowd.row = SEVERAL;
      for (const id of crowd.free) reachedBy.set(id, SEVERAL);
    }
    return crowd.free.length > 0 ? crowd : null;
  };

  // Every row is asked before one is answered: whether a record is reached by several rows is
  // known only then. `by` is the first field that names a free record.
  const said = rows.map(({ keys }, row) => {
    let says = NOTHING;
    let by = 0;
    for (let field = 0; field < keys.length; field++) {
      const key = keys[field];
      const named = typeof key === 'string' ? ask(field, key, row, says[0]?.free[0]) : null;
      if (!named) continue;
      if (says.length === 0) by = field;
      says = says.length === 0 ? [named] : [...says, named];
    }
    return { by, says };
  });

  const together = joiner();
  const answers = new Map<number, RowMatch>();
  for (const [row, { by, says }] of said.entries()) {
    const { rowNo } = rows[row] as MatchInput['rows'][number];
    answers.set(rowNo, answerOf(by, says, reachedBy, together));
  }
  return answers;
}

function answerOf(
  by: number,
  says: readonly Named[],
  reachedBy: ReadonlyMap<string, number>,
  together: (says: readonly Named[]) => string[],
): RowMatch {
  const recordId = says[0]?.free[0];
  if (recordId === undefined) return { found: 'none' };
  // A later field that is unclear counts too: the answer must not depend on which of its holders
  // was linked first.
  if (says.some(({ free, unclear }) => unclear || free[0] !== recordId)) {
    return {
      found: 'several_records',
      get recordIds() {
        return together(says);
      },
    };
  }
  // The other rows count whatever their own answer is: one that waits for a person may still be
  // the one this record belongs to.
  if (reachedBy.get(recordId) === SEVERAL) return { found: 'several_rows', recordId };
  return { found: 'one', recordId, by };
}

/**
 * Gives the free records of all fields of a row, each once, sorted. The list of a single field is
 * given as it is, and the list made last is kept: rows that have the same keys get the same one,
 * and reading one answer twice makes it once.
 */
function joiner(): (says: readonly Named[]) => string[] {
  let last: { says: readonly Named[]; ids: string[] } = { says: [], ids: [] };
  return (says) => {
    const [first, ...later] = says;
    if (first && later.length === 0) return first.free as string[];
    if (says.length !== last.says.length || says.some((named, i) => named !== last.says[i])) {
      last = { says, ids: [...new Set(says.flatMap(({ free }) => free))].sort() };
    }
    return last.ids;
  };
}
