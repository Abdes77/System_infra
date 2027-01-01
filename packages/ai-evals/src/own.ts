// Reads by an id the caller chose (suite, persona, profile, scenario, fact, criterion): such an id
// may be the name of a property of `Object.prototype` and must behave like any other. Internal; not
// exported by the package.
import { z } from 'zod';

/** `record[key]` when `key` is the record's own; undefined otherwise. */
export function own<T>(record: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

/** `z.record(z.string(), value)` that keeps a key named `__proto__`, which `z.record` drops. */
export function recordOf<T>(value: z.ZodType<T>) {
  return z
    .preprocess(
      (input) =>
        input !== null && typeof input === 'object' && !Array.isArray(input)
          ? new Map(Object.entries(input))
          : input,
      z.map(z.string(), value),
    )
    .transform((map) => Object.fromEntries(map) as Record<string, T>);
}
