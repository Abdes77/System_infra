// What a schema refuses, as codes of ours: of the document and of the content of a part.
import type { z } from 'zod';
import type { Found, Path, ProblemCode } from './problems.ts';

/** The messages the schemas of this package give (`doc.ts`, `fields.ts`, a part); each is a code. */
const MESSAGES = new Set<string>([
  'bad_text',
  'bad_color',
  'bad_language',
  'bad_value',
  'text_too_long',
  'too_many',
  'form_question_forbidden',
] satisfies ProblemCode[]);

const toPath = (path: readonly PropertyKey[]): Path =>
  path.map((step) => (typeof step === 'number' ? step : String(step)));

/** The value at a path; undefined, which JSON does not have, when nothing is there. */
function at(root: unknown, path: Path): unknown {
  let node = root;
  for (const step of path) {
    if (typeof node !== 'object' || node === null || !Object.hasOwn(node, step)) return undefined;
    node = (node as Record<string | number, unknown>)[step];
  }
  return node;
}

function problemsOf(root: unknown, issue: z.core.$ZodIssue, above: Path): Found[] {
  const path = [...above, ...toPath(issue.path)];
  if (issue.code === 'unrecognized_keys') {
    return issue.keys.map((key) => ({ path: [...path, key], code: 'unknown_member' }));
  }
  if (at(root, path) === undefined) return [{ path, code: 'missing' }];
  if (MESSAGES.has(issue.message)) return [{ path, code: issue.message as ProblemCode }];
  if (issue.code === 'invalid_union') {
    // None of several shapes fits: named is what is wrong with the one that fits best.
    const best = issue.errors.reduce<readonly z.core.$ZodIssue[]>(
      (least, option) => (least.length === 0 || option.length < least.length ? option : least),
      [],
    );
    if (best.length > 0) return best.flatMap((inner) => problemsOf(root, inner, path));
  }
  const tooLong = issue.code === 'too_big' && issue.origin === 'array';
  return [{ path, code: tooLong ? 'too_many' : 'bad_value' }];
}

/** Every problem `schema` has with a JSON value; the paths start in the value. */
export function shapeProblems(schema: z.ZodType, value: unknown): Found[] {
  const result = schema.safeParse(value);
  return result.success ? [] : result.error.issues.flatMap((i) => problemsOf(value, i, []));
}

/** The same for the content of a part, where a picture without `alt` has its own code. */
export function contentProblems(schema: z.ZodType, content: unknown): Found[] {
  return shapeProblems(schema, content).map((found) => {
    const isAlt = found.code === 'missing' && found.path.at(-1) === 'alt';
    const picture = isAlt ? at(content, [...found.path.slice(0, -1), 'image']) : undefined;
    return picture === undefined ? found : { ...found, code: 'image_alt_missing' };
  });
}
