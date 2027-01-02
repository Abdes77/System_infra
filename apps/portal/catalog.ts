// The built-in texts the portal shows (QU23.3). The catalog file of `@erp/i18n` holds the texts of
// every app, the staff's and the builder's too; a portal is open to anybody, so its catalog file is
// cut down to this list (`locales` of vite.config.ts), without the names of the blocks' settings, which
// only the builder shows. A step that shows another text adds its group here, or its own name.

/** The namespaces (`portal`), groups (`records.list`) and texts (`common.save`) the portal shows. */
export const PORTAL_CATALOG: readonly string[] = [
  'portal',
  'common.language',
  'common.save',
  'common.saving',
  'common.cancel',
  'common.close',
  'common.loading',
  'common.tryAgain',
  'common.greeting',
  'common.serviceUnavailable',
  'common.sidebarTitle',
  'common.sidebarDescription',
  'limits.rate',
  // What the page runtime and the frame show.
  'shell.notFoundTitle',
  'shell.notFoundText',
  'shell.blockUnknown',
  'shell.blockMigrate',
  'shell.blockLoad',
  'shell.blockRender',
  'shell.navigation.waiting',
  'shell.toggleSidebar',
  // Named by the head of a record's page, whose code the page runtime brings along; the portal draws
  // the page's own title instead (`ownTitle`), so it is never read out.
  'common.breadcrumb',
  // What the blocks of the portal show (`registerPortalBlocks`), and what a button's workflow says.
  'records.count',
  'records.newRecord',
  'records.field',
  'records.user',
  'records.unit',
  'records.issue',
  'records.list',
  'records.board',
  'records.form',
  'records.files',
  'records.detail',
  'records.figure',
  'records.chart',
  'records.computed',
  'records.view',
  'records.screen',
  'formula.error',
  'money.unknownEntity',
  'money.converted',
  'money.convertedSpoken',
  'money.rateFrom',
  'money.currency',
  'money.currencyOption',
  'money.totals',
  'workflows.started',
  'workflows.startErrors',
];

type Texts = { [key: string]: string | Texts };

/** The names of a block's settings (`records.list.settings`): the builder alone shows them. */
const BUILDER_GROUP = 'settings';

const withoutSettings = (texts: Texts): Texts =>
  Object.fromEntries(
    Object.entries(texts)
      .filter(([name, entry]) => name !== BUILDER_GROUP || typeof entry === 'string')
      .map(([name, entry]) => [name, typeof entry === 'string' ? entry : withoutSettings(entry)]),
  );

/** `all`, one language's catalog, with nothing but the entries `names`; an unknown name throws. */
export function cutCatalog(all: Texts, names: readonly string[] = PORTAL_CATALOG): Texts {
  const cut: Texts = {};
  for (const name of names) {
    const groups = name.split('.');
    const last = groups.pop() as string;
    let from = all;
    let into = cut;
    const entryOf = (key: string): string | Texts => {
      const entry = Object.hasOwn(from, key) ? from[key] : undefined;
      if (entry === undefined) throw new Error(`apps/portal/catalog.ts: no texts under "${name}"`);
      return entry;
    };
    for (const group of groups) {
      const texts = entryOf(group);
      if (typeof texts === 'string')
        throw new Error(`apps/portal/catalog.ts: "${name}" goes on after a text`);
      const kept = into[group];
      const inner = typeof kept === 'object' ? kept : {};
      into[group] = inner;
      from = texts;
      into = inner;
    }
    const entry = entryOf(last);
    into[last] = typeof entry === 'string' ? entry : withoutSettings(entry);
  }
  return cut;
}
