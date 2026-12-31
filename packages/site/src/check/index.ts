// Whether an unknown value is a site that may go online: the gate before the owner's yes. What it
// accepts is shown to strangers, and its writer is an attacker.
import { type SiteDoc, siteDocSchema } from '../doc.ts';
import type { PartDef } from '../part.ts';
import { PARTS } from '../parts/index.ts';
import { freeze, jsonCopy } from './copy.ts';
import { inOrder, type SiteProblem } from './problems.ts';
import { judge, type SiteCheckOptions } from './rules.ts';
import { shapeProblems } from './shape.ts';

export { SITE_PROBLEM_CODES, type SiteProblem } from './problems.ts';
export type { SiteCheckOptions } from './rules.ts';

export type SiteCheckResult =
  | { ok: true; doc: SiteDoc; notes: SiteProblem[] }
  | { ok: false; problems: SiteProblem[] };

const refused = (code: string, path = ''): SiteCheckResult => ({
  ok: false,
  problems: [{ path, code }],
});

function check(
  value: unknown,
  parts: ReadonlyMap<string, PartDef<unknown>>,
  options: SiteCheckOptions,
): SiteCheckResult {
  const read = jsonCopy(value);
  if ('code' in read) return refused(read.code);
  const { copy } = read;

  // A document of another version has another shape: refused on the version alone.
  if (typeof copy === 'object' && copy !== null && Object.hasOwn(copy, 'format')) {
    if ((copy as { format: unknown }).format !== 1) return refused('bad_version', 'format');
  }
  // The rules read a document of the right shape, so a wrong shape is named alone.
  const shape = shapeProblems(siteDocSchema, copy);
  if (shape.length > 0) return { ok: false, problems: inOrder(copy, shape) };

  const doc = copy as SiteDoc;
  const { problems, notes } = judge(doc, parts, options);
  if (problems.length > 0) return { ok: false, problems: inOrder(doc, problems) };
  freeze(doc);
  return { ok: true, doc, notes: inOrder(doc, notes) };
}

/** `checkSite` over other parts than ours, for the tests; not exported by the package. */
export function createSiteCheck(
  parts: readonly PartDef<unknown>[],
): (doc: unknown, options: SiteCheckOptions) => SiteCheckResult {
  const known = new Map(parts.map((part) => [part.key, part]));
  return (doc, options) => {
    try {
      return check(doc, known, options);
    } catch {
      return refused('not_json');
    }
  };
}

/**
 * Whether `doc` may go online, with at most 200 problems in the order of the document. Never
 * throws. The accepted `doc` is a frozen plain copy: show, store and hash that one and not the
 * value that was given. `notes` refuse nothing.
 */
export const checkSite = createSiteCheck(PARTS);
