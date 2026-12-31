// How two values of a lead's record compare, for the merge, the assessment's write and the marks.

/** Whether a stored value is none. */
export const isEmpty = (value: unknown) => value === undefined || value === null || value === '';

/** Two stored values, objects compared whatever the order of their keys (`jsonb` keeps its own). */
export function same(a: unknown, b: unknown): boolean {
  const text = (value: unknown) =>
    JSON.stringify(value, (_key, v) =>
      typeof v === 'object' && v !== null && !Array.isArray(v)
        ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1)))
        : v,
    );
  return text(a) === text(b);
}
