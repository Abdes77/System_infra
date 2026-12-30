// Where a record is shown: what a search result and a notification lead to. It is part of the
// runtime's chunk, which both the shell and pages loaded later take it from.
import type { ResolvedConfig } from '@erp/config';

/** The nodes of a page tree (blocks and everything inside their settings and slots), deepest last. */
function* nodes(value: unknown): Generator<Record<string, unknown>> {
  if (Array.isArray(value)) {
    for (const item of value) yield* nodes(item);
  } else if (typeof value === 'object' && value !== null) {
    yield value as Record<string, unknown>;
    for (const item of Object.values(value)) yield* nodes(item);
  }
}

/**
 * The address of the page that shows a record of `typeId`: a page with a `detail` block of that
 * type whose `recordId` is a parameter of the page. Null when the workspace has no such page.
 */
export function detailHref(
  pages: ResolvedConfig['pages'],
  typeId: string,
  id: string,
): string | null {
  for (const page of pages) {
    for (const node of nodes(page.root)) {
      if (node.type !== 'detail') continue;
      const settings = node.settings as
        | { typeId?: unknown; recordId?: { var?: unknown } }
        | undefined;
      const variable = settings?.recordId?.var;
      if (settings?.typeId !== typeId || typeof variable !== 'string') continue;
      const name = variable.startsWith('page.') ? variable.slice(5) : '';
      if (name === '' || !page.params.some((p) => p.name === name)) continue;
      return `/p/${encodeURIComponent(page.id)}?${encodeURIComponent(name)}=${encodeURIComponent(id)}`;
    }
  }
  return null;
}
