// The registry of design packs (QDSN.1). Built-in packs are JSON files next to this one, imported
// statically (never a dynamic import from data); `test/design/registry.test.ts` proves each parses
// with the schema, so the browser path needs no zod.
import compactDarkTopbar from './packs/compact-dark-topbar.json' with { type: 'json' };
import defaultPack from './packs/default.json' with { type: 'json' };
import type { DesignPack } from './types.ts';

export const DEFAULT_DESIGN_PACK_KEY = 'default';

// Deep-frozen: the server shares these objects between every tenant and request, so no caller may
// change a built-in pack in place.
function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

export const BUILT_IN_DESIGN_PACKS: readonly DesignPack[] = deepFreeze([
  defaultPack as DesignPack,
  compactDarkTopbar as DesignPack,
]);

const byKey = new Map(BUILT_IN_DESIGN_PACKS.map((pack) => [pack.key, pack]));

/** The pack with this key, or undefined. */
export function designPack(key: string): DesignPack | undefined {
  return byKey.get(key);
}

/** True when the value is the key of a known pack. */
export function isDesignPackKey(value: unknown): value is string {
  return typeof value === 'string' && byKey.has(value);
}

/** Key and catalog name of every pack: `default` first, then by key. */
export function designPackList(): { key: string; nameKey: string }[] {
  return [...BUILT_IN_DESIGN_PACKS]
    .sort((a, b) => {
      if (a.key === DEFAULT_DESIGN_PACK_KEY) return -1;
      if (b.key === DEFAULT_DESIGN_PACK_KEY) return 1;
      return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
    })
    .map(({ key, nameKey }) => ({ key, nameKey }));
}
