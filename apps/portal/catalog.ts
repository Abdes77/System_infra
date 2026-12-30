// The built-in texts the portal shows (QU23.3). The catalog file of `@erp/i18n` holds the texts of
// every app, the staff's and the builder's too; a portal is open to anybody, so its catalog file is
// cut down to this list (`locales` of vite.config.ts). A step that shows another text adds its
// namespace, or better its group, here.

/** The namespaces (`portal`) and groups of a namespace (`shell.navigation`) the portal shows. */
export const PORTAL_CATALOG: readonly string[] = [
  'portal',
  'common',
  'limits',
  // What the page runtime and the frame show.
  'shell.notFoundTitle',
  'shell.notFoundText',
  'shell.blockUnknown',
  'shell.blockMigrate',
  'shell.blockLoad',
  'shell.blockRender',
  'shell.navigation',
  'shell.toggleSidebar',
];

type Texts = Record<string, unknown>;

/** `all`, one language's catalog, with nothing but the entries `names`; an unknown name throws. */
export function cutCatalog(all: Texts, names: readonly string[] = PORTAL_CATALOG): Texts {
  const cut: Record<string, Texts> = {};
  for (const name of names) {
    const [namespace = '', group, ...deeper] = name.split('.');
    const texts = all[namespace] as Texts | undefined;
    const known = Object.hasOwn(all, namespace) && (!group || Object.hasOwn(texts ?? {}, group));
    if (!known || deeper.length > 0)
      throw new Error(`apps/portal/catalog.ts: no texts under "${name}"`);
    cut[namespace] = { ...cut[namespace], ...(group ? { [group]: texts?.[group] } : texts) };
  }
  return cut;
}
