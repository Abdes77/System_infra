// The pages an administrator sets the inbox up with (QU18.17): their addresses, their labels and
// who may open them, for the pages' titles, their own checks and the links between them. The shell
// has the same as entries of its own (`packages/server/src/procedures/inbox.ts` and
// `knowledge.ts`; a test compares them), and each page is a file of `apps/client/src/screens/`,
// which hands it its entry and this table.

/** One page: its address, its label in the catalog, and the feature and right it needs. */
export interface SetupPage {
  readonly path: string;
  readonly labelKey: string;
  readonly feature: string;
  readonly right: 'customize';
}

/** What every page of the table is drawn with. */
export interface SetupPageProps {
  /** The page's own entry; also what its `loadData` gets as its third argument. */
  entry: SetupPage;
  /** Every page of the table, for the links between them. */
  pages: readonly SetupPage[];
}

export const SETUP_PAGES = [
  {
    path: '/settings/channels',
    labelKey: 'channels:menu.channels',
    feature: 'inbox.core',
    right: 'customize',
  },
  {
    path: '/settings/ai-replies',
    labelKey: 'channels:menu.ai',
    feature: 'inbox.ai.reply',
    right: 'customize',
  },
  {
    path: '/settings/knowledge',
    labelKey: 'channels:menu.knowledge',
    feature: 'knowledge.core',
    right: 'customize',
  },
] as const satisfies readonly SetupPage[];
