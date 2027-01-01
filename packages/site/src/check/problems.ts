// The codes of the check, and the order in which it names problems.

/** A place in a document or a content, one entry a level. */
export type Path = readonly (string | number)[];

const CODES = [
  'not_json',
  'too_large',
  'bad_version',
  'unknown_member',
  'missing',
  'too_many',
  'bad_text',
  'bad_color',
  'bad_language',
  'bad_value',
  'unknown_part',
  'unknown_variant',
  'feature_missing',
  'entitlement_missing',
  'duplicate_key',
  'duplicate_id',
  'path_duplicate',
  'path_invalid',
  'path_reserved',
  'page_unknown',
  'address_unsafe',
  'image_unknown',
  'image_alt_missing',
  'contrast_low',
  'legal_missing',
  'legal_page_missing',
  'privacy_missing',
  'text_too_long',
  'language_missing',
  'language_unknown',
  'form_question_forbidden',
] as const;
export type ProblemCode = (typeof CODES)[number];

/** What a tenant may want to know, though it refuses nothing. */
export type NoteCode =
  | 'translation_missing'
  | 'front_page_missing'
  | 'page_not_linked'
  | 'quotes_without_fact';

/**
 * Every code with which `checkSite` refuses a document. Three of them stand apart from all others:
 * `legal_missing`, `legal_page_missing` and `privacy_missing`. They say that the site is unfinished,
 * not that it is broken or unsafe: a tenant may see such a site before its legal details are there,
 * but it may not go online. With any other code nobody is shown the document.
 */
export const SITE_PROBLEM_CODES: readonly string[] = Object.freeze([...CODES]);

export interface SiteProblem {
  /** Members and positions joined with dots: `pages.0.title.sv`. Empty for the whole document. */
  path: string;
  code: string;
}

export interface Found<Code extends string = ProblemCode> {
  path: Path;
  code: Code;
}

const MOST = 200;

/**
 * The first 200 of what was found, in the order in which the document holds the places, each place
 * and code once. A place above others comes before them, a missing member after its siblings.
 */
export function inOrder(root: unknown, found: readonly Found<string>[]): SiteProblem[] {
  const ranks = new Map<object, Map<string, number>>();
  const rank = (node: object, step: string | number): number => {
    let members = ranks.get(node);
    if (!members) {
      members = new Map(Object.keys(node).map((name, i) => [name, i]));
      ranks.set(node, members);
    }
    return members.get(String(step)) ?? members.size;
  };
  const compare = (a: Path, b: Path): number => {
    let node = root;
    for (let i = 0; i < a.length && i < b.length; i++) {
      const [x, y] = [a[i] as string | number, b[i] as string | number];
      // Two places can only part inside an object or a list; below a missing member all are equal.
      if (typeof node !== 'object' || node === null) return 0;
      if (String(x) !== String(y)) return rank(node, x) - rank(node, y);
      node = Object.hasOwn(node, x) ? (node as Record<string | number, unknown>)[x] : undefined;
    }
    return a.length - b.length;
  };
  const out = new Map<string, SiteProblem>();
  for (const { path, code } of [...found].sort((a, b) => compare(a.path, b.path))) {
    const problem = { path: path.join('.'), code };
    out.set(`${code} ${problem.path}`, problem);
    if (out.size === MOST) break;
  }
  return [...out.values()];
}
