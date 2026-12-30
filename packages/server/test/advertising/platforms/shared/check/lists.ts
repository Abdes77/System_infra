// What a speaker must hear of a fixture: its input after the three lists. It is worked out from the input
// alone, never from the request and never with code of the wire or the speaker.
import { isDeepStrictEqual } from 'node:util';
import type { WireContext } from '../../../../../src/advertising/transport/wire-types.ts';
import type { HearingLists, HearingSubject } from '../speaker-check.ts';
import { type Branch, depthOf, isBranch, messageOf, spotsOf } from './values.ts';

/** A value a list takes away or puts another in place of: it must not stand in the request. */
export interface Gone {
  list: keyof HearingLists;
  key: string;
  path: string;
  value: unknown;
}
export interface Expected {
  wanted: unknown;
  /** The paths of `unheard` that took something away here. */
  unheard: { key: string; path: string }[];
  gone: Gone[];
  /** Which entries did something here, by `usedKey`. */
  used: Set<string>;
  problems: string[];
}
export const usedKey = (list: keyof HearingLists, key: string, ...at: number[]): string =>
  [list, key, ...at].join(' ');

/** Each object of a copy to the one of the fixture it came from, and each of the fixture's to itself. */
type Origins = WeakMap<object, unknown>;

/**
 * A copy to write into. What a rule leaves out (undefined) is not in it. An object nobody knows, because
 * a rule made it, came from what stood at its place (`at`); in a list of another length nobody can say.
 */
function copied(value: unknown, at: unknown, origins: Origins): unknown {
  if (!isBranch(value)) return value;
  if (value === at) origins.set(value, value);
  const given = origins.get(value) ?? at;
  const samePlaces =
    isBranch(given) &&
    Array.isArray(given) === Array.isArray(value) &&
    (!Array.isArray(value) || value.length === given.length);
  const parts = Object.entries(value).flatMap(([name, part]) => {
    const copy = copied(part, samePlaces ? given[name] : undefined, origins);
    return copy === undefined ? [] : [[name, copy] as const];
  });
  const copy = Array.isArray(value) ? parts.map(([, part]) => part) : Object.fromEntries(parts);
  if (given !== undefined) origins.set(copy, given);
  return copy;
}

const hasOwnRule = (rules: HearingSubject['rules'], name: string) => Object.hasOwn(rules, name);

/** The entries for the operation, then those for this fixture alone; a shorter path first. */
function entriesFor<Entry>(
  list: Readonly<Record<string, readonly Entry[]>>,
  keys: readonly string[],
  pathOf: (entry: Entry) => string,
) {
  return keys
    .flatMap((key) =>
      (Object.hasOwn(list, key) ? (list[key] ?? []) : []).map((entry, at) => ({
        key,
        at,
        entry,
        path: pathOf(entry),
      })),
    )
    .sort((a, b) => depthOf(a.path) - depthOf(b.path));
}

export function expectedOf(
  { operation, name, ctx }: { operation: string; name: string; ctx: WireContext },
  input: Branch,
  { lists, rules }: Pick<HearingSubject, 'lists' | 'rules'>,
): Expected {
  const keys = [operation, name];
  const origins: Origins = new WeakMap();
  const holder = { root: copied(input, input, origins) };
  const clean = () => {
    holder.root = copied(holder.root, input, origins);
  };
  const out: Expected = { wanted: null, unheard: [], gone: [], used: new Set(), problems: [] };

  // Entries of one depth all see the values of before; those of one path run one after the other.
  const changed = entriesFor(lists.changed, keys, ({ path }) => path);
  for (const depth of new Set(changed.map(({ path }) => depthOf(path)))) {
    const level = changed.filter(({ path }) => depthOf(path) === depth);
    const writes: (() => void)[] = [];
    for (const path of new Set(level.map((one) => one.path))) {
      const steps = level.filter((one) => one.path === path && hasOwnRule(rules, one.entry.rule));
      const [first] = steps;
      if (!first) continue;
      for (const { owner, key } of spotsOf(holder, path)) {
        const before = owner[key];
        let value = before;
        for (const step of steps) {
          let next = value;
          try {
            const now = Array.isArray(owner)
              ? owner.with(Number(key), value)
              : { ...owner, [key]: value };
            const at =
              path === ''
                ? { owner: value, given: input }
                : { owner: now, given: origins.get(owner) };
            next = copied(rules[step.entry.rule]?.(value, { ...at, input, ctx }), value, origins);
          } catch (error) {
            const what = `the rule ${step.entry.rule} throws at "${path}"`;
            out.problems.push(`changed: ${step.key}: ${what}: ${messageOf(error)}`);
          }
          if (!isDeepStrictEqual(next, value)) out.used.add(usedKey('changed', step.key, step.at));
          value = next;
        }
        if (isDeepStrictEqual(value, before)) continue;
        out.gone.push({ list: 'changed', key: first.key, path, value: before });
        writes.push(() => {
          owner[key] = value;
        });
      }
    }
    for (const write of writes) write();
    clean();
  }

  for (const { key, at, path, entry } of entriesFor(lists.alike, keys, (one) => one.path)) {
    for (const spot of spotsOf(holder, path)) {
      const value = spot.owner[spot.key];
      const group = entry.groups.findIndex((all) =>
        all.some((one) => isDeepStrictEqual(one, value)),
      );
      if (group < 0) continue;
      const all = entry.groups[group] ?? [];
      const place = all.findIndex((one) => isDeepStrictEqual(one, value));
      out.used.add(usedKey('alike', key, at, group, place));
      if (place > 0) out.gone.push({ list: 'alike', key, path, value });
      spot.owner[spot.key] = structuredClone(all[0]);
    }
  }

  for (const { key, at, path } of entriesFor(lists.unheard, keys, (one) => one)) {
    const spots = spotsOf(holder, path);
    if (spots.length === 0) continue;
    out.used.add(usedKey('unheard', key, at));
    out.unheard.push({ key, path });
    for (const { owner, key: member } of spots) {
      out.gone.push({ list: 'unheard', key, path, value: owner[member] });
      owner[member] = path === '' ? {} : undefined;
    }
    clean();
  }
  out.wanted = holder.root;
  return out;
}

/** The value without what stands at the path. */
export function without(root: unknown, path: string): unknown {
  const origins: Origins = new WeakMap();
  const holder = { root: copied(root, undefined, origins) };
  for (const { owner, key } of spotsOf(holder, path)) owner[key] = path === '' ? {} : undefined;
  return copied(holder.root, undefined, origins);
}

/** Entries that are wrong by themselves, and those that no fixture needs. */
export function* listProblems(
  { lists, rules }: Pick<HearingSubject, 'lists' | 'rules'>,
  known: { operations: ReadonlySet<string>; fixtures: ReadonlySet<string> },
  used: ReadonlySet<string>,
): Generator<string> {
  for (const [list, entries] of Object.entries(lists)) {
    for (const key of Object.keys(entries)) {
      if (!known.operations.has(key) && !known.fixtures.has(key)) {
        yield `${list}: ${key} is no operation and no build fixture that is held`;
      }
    }
  }
  for (const [key, paths] of Object.entries(lists.unheard)) {
    for (const [at, path] of paths.entries()) {
      if (used.has(usedKey('unheard', key, at))) continue;
      yield `unheard: ${key} names "${path}" for nothing: no input has it`;
    }
  }
  for (const [key, entries] of Object.entries(lists.changed)) {
    for (const [at, { path, rule, reason }] of entries.entries()) {
      const what = `changed: ${key} "${path}"`;
      if (!reason.trim()) yield `${what} has no reason`;
      if (!hasOwnRule(rules, rule)) yield `${what} has the unknown rule ${rule}`;
      else if (!used.has(usedKey('changed', key, at))) yield `${what} changes nothing by ${rule}`;
    }
  }
  for (const [key, entries] of Object.entries(lists.alike)) {
    for (const [at, { path, groups, reason }] of entries.entries()) {
      const what = `alike: ${key} "${path}"`;
      if (!reason.trim()) yield `${what} has no reason`;
      if (groups.length === 0) yield `${what} has no group`;
      for (const [group, values] of groups.entries()) {
        if (values.length < 2) yield `${what} has a group of less than two`;
        for (const [place, value] of values.entries()) {
          if (used.has(usedKey('alike', key, at, group, place))) continue;
          yield `${what} names ${JSON.stringify(value)}, which is in no input`;
        }
      }
    }
  }
}
