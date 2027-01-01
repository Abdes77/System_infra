// Changing a user's layout and cutting it to the app the user has now (docs/design/part-47.md,
// section 5; Q47.104, Q47.105). A request sends operations, never a layout. Pure: no input is
// changed, nothing throws, no recursion. The order is that of `laidOut` (apply.ts), the containers
// are those of places.ts; what neither knows has no effect.
import { around, hiddenOf, laidOut, lastingOf } from './apply.ts';
import {
  PERSONAL_ORDER_IDS,
  type PersonalBase,
  type PersonalLayout,
  type PersonalOp,
  type PersonalOrder,
} from './layout.ts';
import { PERSONAL_LIMITS } from './limits.ts';
import type { PersonalOwn } from './own.ts';
import { isClosedList, knownIds, type Place, placesOf } from './places.ts';
import { type KeptGroups, keptGroups, stayId } from './stay.ts';

type Issue = 'unknown_id' | 'not_here' | 'must_stay' | 'too_large';
type Places = ReadonlyMap<string, Place>;

const NONE: ReadonlySet<string> = new Set();
/** Marks as they are written: each once, in an order that does not tell which came first. */
const marks = (ids: readonly string[]): string[] => [...new Set(ids)].sort();
const bytesOf = (layout: PersonalLayout) => new TextEncoder().encode(JSON.stringify(layout)).length;

/**
 * Whether an operation names as `after` an id that a later one places in the same container. Sent
 * twice, such a list can give two layouts, so a request with one is refused; `applyPersonalOps`
 * does not judge it.
 */
export function placesBehindLater(ops: readonly PersonalOp[]): boolean {
  const later = new Map<string, Set<string>>();
  for (const op of [...ops].reverse()) {
    if (op.op !== 'place') continue;
    const placed = later.get(op.container);
    if (op.after !== null && placed?.has(op.after)) return true;
    if (placed) placed.add(op.id);
    else later.set(op.container, new Set([op.id]));
  }
  return false;
}

/** What the `place` operations of one request have done in a container so far. */
interface Placing {
  /** The groups with each id where the operations put it, before `anchored`. */
  groups: string[][];
  /** The ids they put somewhere. */
  ids: Set<string>;
}

/** `groups` after `id` was put behind `after` (null: first), and the number of its group now. */
function moved(
  { groupOf }: Place,
  groups: readonly (readonly string[])[],
  id: string,
  after: string | null,
): { groups: string[][]; to: number } | null {
  const home = groupOf.get(id);
  const to =
    after === null ? (home ?? groups.length - 1) : groups.findIndex((ids) => ids.includes(after));
  // Behind itself, a field of another section, or an own column that has no place.
  if (after === id || to === -1 || (home !== undefined && home !== to)) return null;
  const rest = groups.map((ids) => ids.filter((other) => other !== id));
  const target = rest[to] as string[];
  target.splice(after === null ? 0 : target.indexOf(after) + 1, 0, id);
  return { groups: rest, to };
}

/**
 * The groups with a field of the app in front of every section but the last. An own field stands in
 * the section of the field of the app before it, and with none before it in the last (Q47.111), so
 * where a move left own fields in front, the first field of the app nobody moved goes before them,
 * with all that was put behind it. So what was put behind something stays behind it, and the same
 * operations once more find everything in place. Null: every field of the section was put behind
 * its own ones, where none can stand.
 */
function anchored({ groups, ids }: Placing, { groupOf }: Place): string[][] | null {
  const out: string[][] = [];
  for (const [g, section] of groups.entries()) {
    const first = section[0];
    if (g === groups.length - 1 || first === undefined || groupOf.has(first)) {
      out.push(section);
      continue;
    }
    const at = section.findIndex((id) => groupOf.has(id) && !ids.has(id));
    if (at === -1) return null;
    const next = section.findIndex((id, i) => i > at && !ids.has(id));
    const end = next === -1 ? section.length : next;
    out.push([...section.slice(at, end), ...section.slice(0, at), ...section.slice(end)]);
  }
  return out;
}

/**
 * The groups as one order `laidOut` reads the same groups from. Own fields in front of the last
 * section come before all others: behind the section before it they would stand in that one.
 */
function oneOrder(groups: readonly (readonly string[])[], { groupOf }: Place): string[] {
  const last = groups.at(-1) ?? [];
  const first = last.findIndex((id) => groupOf.has(id));
  const leading = first === -1 ? last : last.slice(0, first);
  return [...leading, ...groups.slice(0, -1).flat(), ...last.slice(leading.length)];
}

/** The entry of a container after a `place`, and what the next one goes on from; or why not. */
function placeIn(
  place: Place,
  entry: PersonalOrder,
  hidden: ReadonlySet<string>,
  { id, after }: { id: string; after: string | null },
  before: Placing = { groups: laidOut(place, entry), ids: new Set() },
): { entry: PersonalOrder; placing: Placing } | Issue {
  const result = moved(place, before.groups, id, after);
  if (result === null) return 'not_here';
  const placing = { groups: result.groups, ids: before.ids.add(id) };
  const groups = anchored(placing, place);
  if (groups === null) return 'not_here';
  if (!place.groupOf.has(id)) {
    // The own thing counts as seen, hidden or not: what is placed must fit when it is shown.
    const seen = (ids: readonly string[]) => ids.filter((x) => x === id || !hidden.has(x)).length;
    if (seen(groups[result.to] ?? []) > place.groupMax || seen(groups.flat()) > place.max) {
      return 'too_large';
    }
  }
  // An id that is gone goes along with the one it stood behind, so it never changes its neighbour.
  const order = around([...new Set(entry.order)], oneOrder(groups, place));
  if (order.length > PERSONAL_ORDER_IDS) return 'too_large';
  return { entry: { ...entry, order }, placing };
}

/** The entries cut to the app: only containers and ids that are there, no mark without effect. */
function cut(
  base: PersonalBase,
  places: Places,
  entries: ReadonlyMap<string, PersonalOrder>,
  keep: ReadonlySet<string>,
): PersonalLayout {
  const opened = 'nav' in base ? keptGroups(base.nav, entries, keep).opened : NONE;
  const left: [string, PersonalOrder][] = [];
  for (const [key, entry] of entries) {
    const place = places.get(key);
    if (!place) continue;
    const here = (ids: readonly string[]) =>
      [...new Set(ids)].filter((id) => place.groupOf.has(id) || place.own.has(id));
    const order = here(entry.order);
    const marked = here(entry.hidden).filter(
      (id) => !keep.has(stayId(key, place, id)) && !opened.has(id),
    );
    const hidden = [...hiddenOf(place, laidOut(place, { order, hidden: [] }), marked)];
    if (order.length + hidden.length > 0) left.push([key, { order, hidden }]);
  }
  // Not by assignment: a container may be called `__proto__`.
  return Object.fromEntries(left);
}

/**
 * The layout after the operations, one applied to the result of the one before; or the first issue,
 * and then nothing is changed. What a user cannot see answers like what does not exist: only
 * this user's app is known here. Ids that are gone stay until the layout passes half of its bytes.
 */
export function applyPersonalOps(
  base: PersonalBase,
  layout: PersonalLayout,
  ops: PersonalOp[],
  own: PersonalOwn,
  keep: ReadonlySet<string>,
): { layout: PersonalLayout } | { issue: Issue } {
  const places = placesOf(base, own);
  const known = knownIds(base, places, own);
  const entries = new Map(Object.entries(layout));
  const groups: KeptGroups | null = 'nav' in base ? keptGroups(base.nav, entries, keep) : null;
  /** Marks without effect, because a group that must stay had nothing else left. */
  const opened = new Set(groups?.opened);
  const placings = new Map<string, Placing>();
  /** An entry that says nothing goes. */
  const put = (key: string, entry: PersonalOrder) => {
    if (entry.order.length + entry.hidden.length > 0) entries.set(key, entry);
    else entries.delete(key);
  };
  /** Takes the marks of `opened` away: what they name is drawn, and stays so. */
  const settle = () => {
    for (const [key, entry] of opened.size > 0 ? entries : []) {
      const here = places.get(key)?.groupOf;
      const hidden = entry.hidden.filter((one) => !(here?.has(one) && opened.has(one)));
      if (hidden.length < entry.hidden.length) put(key, { ...entry, hidden });
    }
    opened.clear();
  };

  for (const op of ops) {
    const { container, id } = op;
    const place = places.get(container);
    if (!place && !isClosedList(base, container)) return { issue: 'unknown_id' };
    const after = op.op === 'place' ? op.after : null;
    if (!known.has(id) || (after !== null && !known.has(after))) return { issue: 'unknown_id' };
    if (!place || !(place.groupOf.has(id) || place.own.has(id))) return { issue: 'not_here' };

    const entry = entries.get(container) ?? { order: [], hidden: [] };
    const laid = laidOut(place, entry);
    const kept = (one: string) => keep.has(stayId(container, place, one));
    const hidden = hiddenOf(
      place,
      laid,
      entry.hidden.filter((one) => !kept(one) && !opened.has(one)),
    );
    if (op.op === 'hide') {
      if (kept(id)) return { issue: 'must_stay' };
      if (hidden.has(id)) continue;
      const lasting = lastingOf(place, laid);
      const visible = lasting.filter((one) => !hidden.has(one)).length;
      if (lasting.includes(id) && visible <= place.min) return { issue: 'must_stay' };
      if (groups?.hide(id) === false) return { issue: 'must_stay' };
    } else if (op.op === 'show') {
      if (!entry.hidden.includes(id)) continue;
      groups?.show(id);
    }

    // What is drawn although it is marked, as the last one, is not to go when another is shown or
    // comes before it: a change takes its mark. Marks of what the company keeps stay as they are.
    settle();
    const marked = entry.hidden.filter((one) => hidden.has(one) || kept(one));
    if (op.op === 'place') {
      const from = { ...entry, hidden: marked };
      const placed = placeIn(place, from, hidden, op, placings.get(container));
      if (typeof placed === 'string') return { issue: placed };
      placings.set(container, placed.placing);
      put(container, placed.entry);
    } else if (op.op === 'hide') {
      const now = marks([...marked, id]);
      if (now.length > PERSONAL_ORDER_IDS) return { issue: 'too_large' };
      put(container, { ...entry, hidden: now });
    } else put(container, { ...entry, hidden: marks(marked.filter((one) => one !== id)) });
  }

  let changed: PersonalLayout = Object.fromEntries(entries);
  if (bytesOf(changed) > PERSONAL_LIMITS.layoutBytes / 2)
    changed = cut(base, places, entries, keep);
  return bytesOf(changed) > PERSONAL_LIMITS.layoutBytes
    ? { issue: 'too_large' }
    : { layout: changed };
}

/**
 * The layout cut to the app the user has now: without containers and ids that are neither in it nor
 * the user's own and allowed there, ids twice, and hidden marks of what must stay. It draws what
 * the layout drew, but for what must stay; and cutting twice is cutting once.
 */
export function reconcileLayout(
  base: PersonalBase,
  layout: PersonalLayout,
  own: PersonalOwn,
  keep: ReadonlySet<string>,
): PersonalLayout {
  return cut(base, placesOf(base, own), new Map(Object.entries(layout)), keep);
}
