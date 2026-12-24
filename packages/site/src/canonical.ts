// The one text of a document. The server takes the hash of a tenant's yes from it, so the form is
// for ever: a change here would make every stored yes say something else. `changes`' promise "what
// you did not ask for stays the same, byte for byte" is meant in this text too.
//
// The form is that of `canonicalJson` (@erp/workflow/canonical): JSON without white space; the
// members of every object sorted by the default string order (UTF-16 units) at every depth; the
// items of a list in their order; strings and numbers as `JSON.stringify` writes them (`-0` is `0`);
// a member that is `undefined` is left out. Nothing is normalised: two texts that look alike and are
// written differently in Unicode give two texts. A value that is not JSON is a `TypeError`.
import { canonicalJson } from '@erp/workflow/canonical';
import type { SiteDoc } from './doc.ts';

export function canonicalSite(doc: SiteDoc): string {
  return canonicalJson(doc);
}
