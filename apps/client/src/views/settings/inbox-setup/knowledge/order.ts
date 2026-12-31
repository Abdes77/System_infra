// The order of the facts of the knowledge page (TUI18S11; pure). The server shows a category's
// facts hand-written and imported ones first, then the website's, each by (position, id); so a fact
// moves only among facts of its own category and kind. `position` is a whole number from 0 to
// 100,000 and equal ones are real, so a move is the fewest writes that give the wanted order: a
// write is one `knowledge.items.update` of one fact.

/** The highest position the server takes (`MAX_ITEM_POSITION`). */
export const MAX_POSITION = 100_000;

export interface Placed {
  id: string;
  position: number;
}

export interface Ordered extends Placed {
  category: string;
  origin: string;
  archived: boolean;
}

export interface Write {
  id: string;
  position: number;
}

export type Direction = 'up' | 'down';

/** The server's tie-break: position, then id. */
const byPlace = (a: Placed, b: Placed): number =>
  a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const isWebsite = (fact: Ordered) => fact.origin === 'website';

/** The facts `fact` can change places with, itself included, in the order they are shown. */
export function movableGroup<F extends Ordered>(facts: readonly F[], fact: Ordered): F[] {
  return facts
    .filter((f) => !f.archived && f.category === fact.category && isWebsite(f) === isWebsite(fact))
    .sort(byPlace);
}

/**
 * The fewest writes after which `wanted` is sorted by (position, id). Which facts keep their
 * position is chosen as the longest set that leaves room for the others between them; where more
 * than one is as long, the earlier facts keep theirs and the following ones are renumbered.
 */
export function writesFor(wanted: readonly Placed[]): Write[] {
  const n = wanted.length;
  // `next[i + 1]` is the fact kept after the kept fact `i` (-1: the start), `n` for none.
  const kept: number[] = new Array(n + 2).fill(Number.NEGATIVE_INFINITY);
  const next: number[] = new Array(n + 2).fill(n);
  for (let i = n - 1; i >= -1; i--) {
    let position = i < 0 ? 0 : (wanted[i] as Placed).position;
    let id = i < 0 ? '' : (wanted[i] as Placed).id;
    for (let j = i + 1; j <= n; j++) {
      const to = wanted[j];
      const fits = to === undefined || byPlace({ position, id }, to) < 0;
      const rest = to === undefined ? 0 : 1 + (kept[j + 1] as number);
      if (fits && rest > (kept[i + 1] as number)) {
        kept[i + 1] = rest;
        next[i + 1] = j;
      }
      if (to === undefined) break;
      // `to` is written after all: the smallest position that follows the one before it.
      position = to.id > id ? position : position + 1;
      id = to.id;
      if (position > MAX_POSITION) break;
    }
  }
  const writes: Write[] = [];
  let position = 0;
  let id = '';
  let stays = next[0] as number;
  for (let i = 0; i < n; i++) {
    const fact = wanted[i] as Placed;
    if (i === stays) {
      position = fact.position;
      stays = next[i + 1] as number;
    } else {
      position = fact.id > id ? position : position + 1;
      if (position !== fact.position) writes.push({ id: fact.id, position });
    }
    id = fact.id;
  }
  return writes;
}

const sorted = (wanted: readonly Placed[]) =>
  wanted.every((fact, i) => i === 0 || byPlace(wanted[i - 1] as Placed, fact) < 0);

/**
 * The writes that move the fact one place `up` or `down` in its group (`movableGroup`), in the
 * order to make them; empty at the end of the group, where there is nothing to move past. Two
 * neighbours with different positions swap them when two writes are the fewest.
 */
export function moveWrites(group: readonly Placed[], id: string, direction: Direction): Write[] {
  const from = group.findIndex((f) => f.id === id);
  const to = direction === 'up' ? from - 1 : from + 1;
  const a = group[from];
  const b = group[to];
  if (a === undefined || b === undefined) return [];
  const wanted = [...group];
  wanted[from] = b;
  wanted[to] = a;
  const writes = writesFor(wanted);
  if (writes.length !== 2 || a.position === b.position) return writes;
  const swapped = wanted.map((f) =>
    f.id === a.id
      ? { id: f.id, position: b.position }
      : f.id === b.id
        ? { id: f.id, position: a.position }
        : f,
  );
  return sorted(swapped) && Math.max(a.position, b.position) <= MAX_POSITION
    ? [
        { id: a.id, position: b.position },
        { id: b.id, position: a.position },
      ]
    : writes;
}
