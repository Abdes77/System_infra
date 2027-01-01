// What the server found wrong with a value, by the key of its setting and the place inside it
// (`hours.0.from`). `VALIDATION` names a place as text, the contract's own refusal (`BAD_REQUEST`)
// as a list.
import type { SettingsAccess } from '@erp/blocks';
import { PROBLEM_CODES } from '@erp/ui/setting-field';
import { errorCodeOf } from '../errors.ts';

export type Problem = SettingsAccess['problems'][number];

/** An issue as it came: where (the parts of its path), and its code. */
interface Issue {
  at: readonly string[];
  code: unknown;
}

function partsOf(path: unknown): string[] {
  if (typeof path === 'string') return path === '' ? [] : path.split('.');
  if (!Array.isArray(path)) return [];
  return path.map((part: unknown) =>
    String(typeof part === 'object' && part !== null ? (part as { key?: unknown }).key : part),
  );
}

function issuesOf(error: unknown): Issue[] {
  const issues = (error as { data?: { issues?: unknown } | null } | null)?.data?.issues;
  if (!Array.isArray(issues)) return [];
  return issues.map((issue: { path?: unknown; code?: unknown } | null) => ({
    at: partsOf(issue?.path),
    code: issue?.code,
  }));
}

/** A code the field has words for. */
const codeOf = (code: unknown): string =>
  (PROBLEM_CODES as readonly unknown[]).includes(code) ? (code as string) : 'invalid_value';

const at = (key: string, inside: readonly string[], code: string): Problem => ({
  path: [key, ...inside].join('.'),
  code,
});

/** Each once: several issues without a place say the same of their setting. */
const once = (problems: readonly Problem[]): Problem[] => [
  ...new Map(problems.map((problem) => [`${problem.path} ${problem.code}`, problem])).values(),
];

/** Of a write of one setting of the registry, whose value stands at `value` in the input. */
export function problemsOfValue(error: unknown, key: string): Problem[] {
  // The contract refuses one thing of a value before the store sees it: its size.
  const tooLarge = errorCodeOf(error) === 'BAD_REQUEST';
  return once(
    issuesOf(error).map(({ at: [root, ...inside], code }) => {
      if (root !== 'value') return at(key, [], 'invalid_value');
      return tooLarge ? at(key, [], 'too_large') : at(key, inside, codeOf(code));
    }),
  );
}

/**
 * Of a whole form, whose values stand in the input where `places` says (`write.paths`). An issue that
 * meets no setting belongs to the one there is, or, where there are several, to none of them.
 */
export function problemsOfForm(
  error: unknown,
  places: Readonly<Record<string, string>>,
): Problem[] {
  const settings = Object.entries(places)
    .map(([key, place]) => ({ key, place: place.split('.') }))
    // A place may lie inside another one: the nearest is meant.
    .sort((a, b) => b.place.length - a.place.length);
  return once(
    issuesOf(error).flatMap(({ at: path, code }) => {
      const met = settings.find(({ place }) => place.every((part, i) => path[i] === part));
      if (met) return [at(met.key, path.slice(met.place.length), codeOf(code))];
      const [only, ...others] = settings;
      return only && others.length === 0 ? [at(only.key, [], 'invalid_value')] : [];
    }),
  );
}
