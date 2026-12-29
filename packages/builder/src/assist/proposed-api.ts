// What the preview of a proposal is drawn from. The configuration is worked out in the browser
// (`resolveProposed`) over the server's own answer for this person; every other call, so every
// record, goes to the preview client as it is: the server decides what may be read and refuses
// each write.
import type { BlockNode, ResolvedConfig } from '@erp/config';
import { openablePages } from '@erp/runtime';
import type { PreviewApi } from '../preview/Preview.tsx';
import type { ProposedChange } from './changes.ts';
import { type Entry, isObject } from './objects.ts';

/** `api` that answers `config.resolved` with `config`; it is an oRPC proxy and cannot be spread. */
export function proposedApi(api: PreviewApi, config: () => Promise<ResolvedConfig>): PreviewApi {
  const own: PreviewApi['config'] = {
    resolved: async () => ({ version: 0, config: await config() }),
  };
  return new Proxy(api, {
    get: (from, key) => (key === 'config' ? own : Reflect.get(from, key)),
  });
}

/**
 * What stands in for the fields a block needs one of (list; form and detail), when none is left. No
 * field of a page: `id` is no secret, and the block says that it is not available before it looks.
 */
const NEEDED = { columns: [{ field: 'id' }], sections: [{ fields: ['id'] }] };

/**
 * `config` with every block of a record type the person may not read in a shape the block takes. The
 * fields of such a type are hidden, and a block that names no other lost them all; it would say that
 * its settings are of an old version. A type the proposal adds is always one: no role reads it yet.
 * Nothing that was taken out comes back.
 */
export function withUnread(config: ResolvedConfig): ResolvedConfig {
  const readable = new Set(config.recordTypes.map((type) => type.id));
  const visit = (node: BlockNode): BlockNode => {
    const { settings, children, slots } = node;
    let own: unknown = settings;
    if (
      isObject(settings) &&
      typeof settings.typeId === 'string' &&
      !readable.has(settings.typeId)
    ) {
      const emptied = Object.entries(NEEDED).filter(([member]) => {
        const left = settings[member];
        return Array.isArray(left) && left.length === 0;
      });
      own = { ...settings, ...Object.fromEntries(emptied) };
    }
    return {
      ...node,
      settings: own as BlockNode['settings'],
      ...(children ? { children: children.map(visit) } : {}),
      ...(slots
        ? {
            slots: Object.fromEntries(
              Object.entries(slots).map(([name, list]) => [name, list.map(visit)]),
            ),
          }
        : {}),
    };
  };
  return { ...config, pages: config.pages.map((page) => ({ ...page, root: visit(page.root) })) };
}

/** The pages the proposal adds or changes that are there after it, in its order, each once. */
export function proposedPages(
  changes: readonly ProposedChange[],
  after: ReadonlyMap<string, Entry>,
): Entry[] {
  const ids = new Set(changes.map((change) => change.id));
  return [...ids].flatMap((id) => {
    const entry = after.get(id);
    return entry?.kind === 'page' ? [entry] : [];
  });
}

/**
 * Whether something opens the page for anybody: a menu item, a role's home page, or a button of a
 * page that opens. Judged on the proposal itself, not on what this person sees of it.
 */
export function isOpened(objects: ReadonlyMap<string, Entry>, pageId: string): boolean {
  const all = [...objects.values()];
  const starts = all.flatMap(({ kind, body }) =>
    kind === 'nav_item' ? [body.pageId] : kind === 'role' ? [body.homePageId] : [],
  );
  const linked = {
    navigation: starts.map((id) => ({ pageId: id, children: [] })),
    pages: all.flatMap(({ id, kind, body }) =>
      kind === 'page' && isObject(body.root) ? [{ id, root: body.root }] : [],
    ),
  };
  try {
    return openablePages(linked as unknown as ResolvedConfig).has(pageId);
  } catch {
    // An action of a shape this build cannot read: nothing is claimed.
    return true;
  }
}
