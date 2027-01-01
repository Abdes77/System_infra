// A page file of the app: `{ "name", "pages": [the page, its drawers and dialogs] }` in the page
// format of the configuration, with `{ "key": "<namespace>:<path>" }` wherever that takes a map of
// languages. Here its keys become texts and its pages are checked as pages of a configuration.
import {
  CONFIG_SCHEMA_VERSION,
  type LocalizedText,
  nodesOf,
  parseConfigDoc,
  type ResolvedPage,
} from '@erp/config';

/** The app's list of its page files by name, each with the import that loads it. */
export type StandardPages = Readonly<Record<string, () => Promise<{ default: unknown }>>>;

/** So short that `x_std_<name>` is a key of a page. */
const NAME = /^[a-z][a-z0-9_]{0,33}$/;
const TEXT_KEY = /^(\w+):([\w-]+(?:\.[\w-]+)*)$/;
const FILE_MEMBERS = ['name', 'pages'];
const PAGE_MEMBERS = ['id', 'key', 'title', 'params', 'vars', 'root'];

/** The import of the page `name`; undefined for a name the app does not have. */
export const importOf = (pages: StandardPages, name: string) =>
  NAME.test(name) && Object.hasOwn(pages, name) ? pages[name] : undefined;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasOnly = (value: Record<string, unknown>, members: readonly string[]) =>
  Object.keys(value).every((member) => members.includes(member));

/** The namespace and the path of a text of the file; null for anything else. */
function textKeyOf(value: unknown): { namespace: string; path: string } | null {
  if (!isObject(value) || typeof value.key !== 'string' || Object.keys(value).length !== 1)
    return null;
  const [, namespace, path] = TEXT_KEY.exec(value.key) ?? [];
  return namespace && path ? { namespace, path } : null;
}

/** The namespaces of every text in the file. */
export function textNamespaces(file: unknown): string[] {
  const found = new Set<string>();
  const walk = (value: unknown): void => {
    const key = textKeyOf(value);
    if (key) found.add(key.namespace);
    else if (typeof value === 'object' && value !== null) Object.values(value).forEach(walk);
  };
  walk(file);
  return [...found];
}

/** The text of a key in the languages a page is drawn with; undefined while it is not known. */
export type TextOf = (namespace: string, path: string) => LocalizedText | undefined;

/** The title of the page in the file, as far as its text is known already. */
export function titleOf(file: unknown, textOf: TextOf): LocalizedText | undefined {
  const first = isObject(file) && Array.isArray(file.pages) ? file.pages[0] : undefined;
  const key = isObject(first) ? textKeyOf(first.title) : null;
  return key ? textOf(key.namespace, key.path) : undefined;
}

/** A copy of `value` with every key as its text; throws for a key that has none. */
function withTexts(value: unknown, textOf: TextOf): unknown {
  const key = textKeyOf(value);
  if (key) {
    const text = textOf(key.namespace, key.path);
    if (!text) throw new Error(`the catalog has no text ${key.namespace}:${key.path}`);
    return text;
  }
  if (Array.isArray(value)) return value.map((item) => withTexts(item, textOf));
  if (!isObject(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([name, inner]) => [name, withTexts(inner, textOf)]),
  );
}

/** The page of the file first, then its drawers and dialogs. */
export type FilePages = readonly [ResolvedPage, ...ResolvedPage[]];

/**
 * The pages of the file `name`; throws when it does not hold to the format. What would only look as
 * if it did something is refused too: `roles` and `feature`, which the resolver of a configuration
 * reads and nobody here does.
 */
export function pagesOf(file: unknown, name: string, textOf: TextOf): FilePages {
  if (!isObject(file) || !hasOnly(file, FILE_MEMBERS) || file.name !== name)
    throw new Error('the file is not { "name", "pages" } with its own name');
  if (!Array.isArray(file.pages) || file.pages.length === 0) throw new Error('no page in the file');
  const objects = file.pages.map((page: unknown) => {
    if (!isObject(page) || !hasOnly(page, PAGE_MEMBERS))
      throw new Error(`a page has other members than ${PAGE_MEMBERS.join(', ')}`);
    const { id, key, ...body } = page;
    return { id, kind: 'page', key, rev: 1, body: withTexts(body, textOf) };
  });
  const doc = parseConfigDoc({ schemaVersion: CONFIG_SCHEMA_VERSION, objects });
  const pages = doc.objects.map(({ id, key, body }) => ({
    ...(body as Omit<ResolvedPage, 'id' | 'key'>),
    id,
    key,
  }));
  for (const page of pages) {
    const limited = nodesOf(page.root).find((node) => node.roles !== undefined);
    if (limited) throw new Error(`block ${limited.id} names roles`);
  }
  return pages as unknown as FilePages;
}
