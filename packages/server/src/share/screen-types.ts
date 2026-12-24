// What sharing asks of a screen `checkScreen` made: which record types it names, and whether a
// `jsonb` column can hold it (docs/design/part-46.md, step TAS5S10r).
import type { ScreenBlockType, ScreenDoc } from '@erp/api-contract/screen';
import type { BlockNode } from '@erp/config';
import { SCREEN_REFS } from '../assistant/screen-refs.ts';

const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

/** What stands at a path of `SCREEN_REFS` (`sources[].typeId`): one value for each entry. */
function valuesAt(settings: unknown, path: string): unknown[] {
  let found = [settings];
  for (const step of path.split('.')) {
    const isList = step.endsWith('[]');
    const name = isList ? step.slice(0, -2) : step;
    found = found.flatMap((at) => {
      const value = isObject(at) ? at[name] : undefined;
      if (!isList) return [value];
      return Array.isArray(value) ? value : [];
    });
  }
  return found;
}

/** The ids of the record types the blocks of a screen name, each once, sorted. */
export function screenTypeIds(screen: Pick<ScreenDoc, 'root'>): string[] {
  const ids = new Set<string>();
  const stack: BlockNode[] = [screen.root];
  for (let node = stack.pop(); node; node = stack.pop()) {
    stack.push(...(node.children ?? []), ...Object.values(node.slots ?? {}).flat());
    if (!Object.hasOwn(SCREEN_REFS, node.type)) continue;
    for (const [path, ref] of Object.entries(SCREEN_REFS[node.type as ScreenBlockType])) {
      if (ref.is !== 'type') continue;
      for (const id of valuesAt(node.settings, path)) if (typeof id === 'string') ids.add(id);
    }
  }
  return [...ids].sort();
}

/**
 * Whether `jsonb` can hold a JSON value: no text in it, the names of members included, has a zero
 * character or half of a surrogate pair. PostgreSQL refuses both, and `checkScreen` does not.
 */
export function jsonbHolds(value: unknown): boolean {
  if (typeof value === 'string') return !value.includes('\0') && !/\p{Cs}/u.test(value);
  if (Array.isArray(value)) return value.every(jsonbHolds);
  if (isObject(value)) return Object.entries(value).every((entry) => entry.every(jsonbHolds));
  return true;
}
