// From the release's taxonomy to the categories of the catalogue (autobuild/SPEC.md Q39.204).
// The mapping is categories.json beside this file; the keys and their names are
// packages/server/src/finder/catalogue/categories.json.
import mapping from './categories.json' with { type: 'json' };

const keyOf = (value) =>
  typeof value === 'string' && Object.hasOwn(mapping, value) ? mapping[value] : undefined;

/**
 * The category of one place: its `taxonomy.primary`, else the nearest mapped member of its
 * hierarchy (the last member is the most specific), else `basic_category`. A place that none of
 * them maps is `other` with `mapped: false`; it is counted, not dropped.
 */
export function categoryOf({ primary, hierarchy, basic } = {}) {
  const candidates = [primary, ...[...(hierarchy ?? [])].reverse(), basic];
  for (const value of candidates) {
    const key = keyOf(value);
    if (key !== undefined) return { key, mapped: true };
  }
  return { key: 'other', mapped: false };
}
