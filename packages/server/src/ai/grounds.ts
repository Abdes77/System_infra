// The grounds of a chat answer (docs/design/part-13.md §2.24, §4.3; track T13D): the ids of the
// records the tools returned while the answer was made, by record type. A stored answer is shown
// again only after the reader's store returned all of them again (T13DS04), so the loop notes
// every row `list_records` gave the model. Pure: no I/O.
import { MAX_GROUNDS } from './history.ts';

/** Record ids by record type id, each list distinct and in the order the rows were first read. */
export type Grounds = Record<string, string[]>;

export interface GroundsCollector {
  /** Notes rows the model was given; an id already noted counts once. */
  add(rows: readonly { typeId: string; id: string }[]): void;
  /** The ids noted so far, and whether more distinct ids than `max` were read. */
  result(): { grounds: Grounds; overflow: boolean };
}

/**
 * Collects the grounds of one answer: at most `max` distinct ids in all (200, `MAX_GROUNDS`); the
 * first id past that is not kept and sets `overflow`, so the stored answer is withheld later.
 */
export function collectGrounds(max: number = MAX_GROUNDS): GroundsCollector {
  const byType = new Map<string, Set<string>>();
  let count = 0;
  let overflow = false;
  return {
    add(rows) {
      for (const row of rows) {
        const ids = byType.get(row.typeId);
        if (ids?.has(row.id)) continue;
        if (count >= max) {
          overflow = true;
          continue;
        }
        if (ids) ids.add(row.id);
        else byType.set(row.typeId, new Set([row.id]));
        count += 1;
      }
    },
    result() {
      return {
        grounds: Object.fromEntries([...byType].map(([typeId, ids]) => [typeId, [...ids]])),
        overflow,
      };
    },
  };
}
