// The one value check (design part 37, M6): size first, then the schema. A value over
// MAX_VALUE_BYTES never reaches the schema, so a huge value costs no parsing.
import { canonicalJson } from '@erp/workflow/canonical';
import type { SettingDeclaration } from './define.ts';

/** The largest stored value: UTF-8 bytes of `canonicalJson(value)`. */
export const MAX_VALUE_BYTES = 16384;

/** One thing wrong with a value: where, and a zod issue code or `too_large`. */
export interface SettingProblem {
  path: (string | number)[];
  code: string;
}

export type SettingCheck<T> = { ok: true; value: T } | { ok: false; problems: SettingProblem[] };

const encoder = new TextEncoder();

/** Bytes of the canonical JSON of `value`, or null when `value` is not plain JSON. */
function jsonBytes(value: unknown): number | null {
  try {
    return encoder.encode(canonicalJson(value)).length;
  } catch {
    return null;
  }
}

/**
 * Checks `value` against a declaration: not plain JSON is `invalid_type`, over MAX_VALUE_BYTES
 * is `too_large` (the schema does not run), then the schema. On success `value` is the tidied
 * value (trimmed text, sorted multiple choice) that should be stored.
 */
export function validateSetting<T>(
  declaration: Pick<SettingDeclaration<T>, 'schema'>,
  value: unknown,
): SettingCheck<T> {
  const bytes = jsonBytes(value);
  if (bytes === null) return { ok: false, problems: [{ path: [], code: 'invalid_type' }] };
  if (bytes > MAX_VALUE_BYTES) return { ok: false, problems: [{ path: [], code: 'too_large' }] };
  const parsed = declaration.schema.safeParse(value);
  if (!parsed.success) {
    return {
      ok: false,
      problems: parsed.error.issues.map((issue) => ({
        path: issue.path.filter(
          (part): part is string | number => typeof part === 'string' || typeof part === 'number',
        ),
        code: issue.code,
      })),
    };
  }
  return { ok: true, value: parsed.data };
}

function pathText(path: readonly (string | number)[]): string {
  return path.map((part) => (typeof part === 'number' ? `#${part + 1}` : part)).join(' > ');
}

/**
 * One line naming the first problem by its place in the value and its code, plus a count of the
 * others: `monday > #1 > close: too_small (and 1 more)`. Never contains the value; safe to log.
 */
export function summarizeProblems(problems: readonly SettingProblem[]): string {
  const first = problems[0];
  if (first === undefined) return 'The value is not valid.';
  const where = first.path.length === 0 ? '' : `${pathText(first.path)}: `;
  const more = problems.length > 1 ? ` (and ${problems.length - 1} more)` : '';
  return `${where}${first.code}${more}`;
}
