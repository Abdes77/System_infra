// What the files of `intake.map` share and no package exports: a text cut to a length, the entry of a
// map, the first item of each key, and the columns a field of the plan reads. All of it is pure.
import type { PlanField } from '@erp/intake';

/** The first `max` characters, never ending inside a surrogate pair. */
export function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  const code = text.charCodeAt(max - 1);
  return text.slice(0, code >= 0xd800 && code <= 0xdbff ? max - 1 : max);
}

/** The entry of `key`, made on first use. */
export function entryOf<K, V>(map: Map<K, V>, key: K, make: () => V): V {
  let entry = map.get(key);
  if (entry === undefined) {
    entry = make();
    map.set(key, entry);
  }
  return entry;
}

/** The first item of each key. */
export function firstBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T> {
  const out = new Map<string, T>();
  for (const item of items) if (!out.has(keyOf(item))) out.set(keyOf(item), item);
  return out;
}

/** The columns a field reads. */
export function columnsOf(from: PlanField['from']): readonly string[] {
  if ('column' in from) return [from.column];
  return 'columns' in from ? from.columns : [];
}
