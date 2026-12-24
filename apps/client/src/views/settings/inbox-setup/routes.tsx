// The pages an administrator sets the inbox up with, named in this one file (QU18.17): their
// addresses, their labels and who may open them. `router.tsx` makes one route per entry and hands
// each page its entry and the table, from which the pages link to each other; so moving them to
// another shell changes this file only. The table is part of the app's first load, the pages are
// not: each is a chunk of its own, reached through `pages.ts`. A page takes only types from here:
// importing a value would force this file and `page-chunk.tsx` out of the entry into a chunk, and
// the first load grows (K6).
import { useTranslation } from '@erp/i18n';
import { Skeleton } from '@erp/ui';
import type { ReactElement } from 'react';
import { pageChunk } from '../../../page-chunk';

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

interface SetupPageEntry extends SetupPage {
  readonly page: ((props: SetupPageProps) => ReactElement | null) & {
    load: (entry: SetupPage) => Promise<void>;
  };
}

export const SETUP_PAGES = [
  {
    path: '/settings/channels',
    labelKey: 'channels:menu.channels',
    feature: 'inbox.core',
    right: 'customize',
    page: pageChunk(
      () => import('./pages').then((p) => p.channels()),
      (m) => m.ChannelsPage,
    ),
  },
  {
    path: '/settings/ai-replies',
    labelKey: 'channels:menu.ai',
    feature: 'inbox.ai.reply',
    right: 'customize',
    page: pageChunk(
      () => import('./pages').then((p) => p.ai()),
      (m) => m.AiPage,
    ),
  },
  {
    path: '/settings/knowledge',
    labelKey: 'channels:menu.knowledge',
    feature: 'knowledge.core',
    right: 'customize',
    page: pageChunk(
      () => import('./pages').then((p) => p.knowledge()),
      (m) => m.KnowledgePage,
    ),
  },
] as const satisfies readonly SetupPageEntry[];

/** The pages' loading state as their routes' pending view: `parts/loading.tsx`, drawn alike. */
export function SetupPending() {
  const { t } = useTranslation('channels');
  return (
    <div role="status" data-slot="setup-loading" className="flex flex-col gap-3">
      <span className="sr-only">{t('loading')}</span>
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}
