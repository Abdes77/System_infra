// The page that shows a record: the first page with a `detail` block of the record's type whose
// record comes from one of the page's own parameters. Used by the search box of the app and by the
// record opener of the blocks (`useRecordOpener`).

/** What the search reads of a page; every page of a resolved configuration fits. */
export interface RecordPageSource {
  id: string;
  params: readonly { name: string }[];
  root: unknown;
}

export interface RecordPage {
  pageId: string;
  /** The page parameter that takes the record's id. */
  param: string;
}

/** The nodes of a page tree (blocks and everything inside their settings and slots), deepest last. */
function* nodes(value: unknown): Generator<Record<string, unknown>> {
  if (Array.isArray(value)) {
    for (const item of value) yield* nodes(item);
  } else if (typeof value === 'object' && value !== null) {
    yield value as Record<string, unknown>;
    for (const item of Object.values(value)) yield* nodes(item);
  }
}

/** The first of `pages` that shows a record of `typeId`; null when none does. */
export function recordPageOf(pages: Iterable<RecordPageSource>, typeId: string): RecordPage | null {
  for (const page of pages) {
    for (const node of nodes(page.root)) {
      if (node.type !== 'detail') continue;
      const settings = node.settings as
        | { typeId?: unknown; recordId?: { var?: unknown } }
        | undefined;
      const variable = settings?.recordId?.var;
      if (settings?.typeId !== typeId || typeof variable !== 'string') continue;
      const param = variable.startsWith('page.') ? variable.slice(5) : '';
      if (param === '' || !page.params.some((p) => p.name === param)) continue;
      return { pageId: page.id, param };
    }
  }
  return null;
}
