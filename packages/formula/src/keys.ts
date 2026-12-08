// The key of a rollup: the checker (`Need.key`) and the interpreter (`ctx.rollup(key)`) both use
// it, so a rollup is looked up under the same text it was asked for.

type RollupKeyInput = {
  fn: string;
  typeId: string;
  fieldId: string;
  measure?: string | undefined;
  where?: unknown;
};

/** Sets an own data member, also for a key such as `__proto__`, which assignment would turn into
 * a change of the copy's prototype. */
function copyMember(out: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(out, key, { value, enumerable: true, writable: true, configurable: true });
}

/** A copy of `value` without any `at` member of an object, at any depth. */
function withoutAt(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutAt);
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) if (k !== 'at') copyMember(out, k, withoutAt(v));
    return out;
  }
  return value;
}

export function rollupKey(node: RollupKeyInput): string {
  return JSON.stringify([
    node.fn,
    node.typeId,
    node.fieldId,
    node.measure ?? null,
    node.where === undefined ? null : withoutAt(node.where),
  ]);
}
