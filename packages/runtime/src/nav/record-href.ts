// Where a record is shown: what a search result and a notification lead to. It is part of the
// runtime's chunk, which both the shell and pages loaded later take it from.
import type { ResolvedConfig } from '@erp/config';
import { recordPageOf } from '../render/record-page.ts';

/**
 * The address of the page that shows a record of `typeId` (`recordPageOf`). Null when the workspace
 * has no such page.
 */
export function detailHref(
  pages: ResolvedConfig['pages'],
  typeId: string,
  id: string,
): string | null {
  const page = recordPageOf(pages, typeId);
  if (!page) return null;
  return `/p/${encodeURIComponent(page.pageId)}?${encodeURIComponent(page.param)}=${encodeURIComponent(id)}`;
}
