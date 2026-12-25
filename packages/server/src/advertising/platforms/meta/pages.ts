// Which operations need the token of a Page (Q41.1551, 1), for the binding and for every later call.
import { PAGE_TOKEN_EXTRAS, PAGE_TOKEN_OPERATIONS } from '@erp/ads-wire-meta';

/** The wire's own two lists, and `listLeads`: Meta gives the leads of a form to its Page only. */
export const PAGE_OPERATIONS: ReadonlySet<string> = new Set([
  ...PAGE_TOKEN_OPERATIONS,
  ...PAGE_TOKEN_EXTRAS,
  'listLeads',
]);

/** Q41.1551, 1: the code when such an operation has no Page, else null. */
export function pageRefusal(
  operation: string,
  pageId: string | null | undefined,
): 'page_missing' | null {
  return PAGE_OPERATIONS.has(operation) && !pageId ? 'page_missing' : null;
}
