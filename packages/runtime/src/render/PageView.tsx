// `/p/<pageId>`: the page's title as the `h1` and its block tree, with the parameters from the
// query string. A page id that does not open (not in the configuration, or neither linked by the
// navigation nor named by an action of a page that opens) is "not found".
import type { ResolvedPage } from '@erp/config';
import { text, useTranslation } from '@erp/i18n';
import { BlockTree } from './BlockTree.tsx';
import { type RuntimeShared, useRuntime } from './context.tsx';
import { pageIdOf, readParams } from './location.ts';
import { OpenPageProvider } from './OpenPageProvider.tsx';

/** The title of a page, as the mock-ups measure it: 26 px on a line of 32. */
const TITLE = 'text-[1.625rem] leading-8 font-bold tracking-tight';

/** A page that does not exist, or that the user cannot open; text from the `shell` catalog. */
export function PageNotFound() {
  const { t } = useTranslation('shell');
  return (
    <section role="alert" data-slot="page-not-found" className="flex flex-col gap-2">
      <h1 className={TITLE}>{t('notFoundTitle')}</h1>
      <p className="text-muted-foreground">{t('notFoundText')}</p>
    </section>
  );
}

/** The page with this id when it opens for the user; undefined otherwise. */
export function openablePage(
  rt: Pick<RuntimeShared, 'config' | 'openable'>,
  pageId: string | null,
): ResolvedPage | undefined {
  if (!pageId || !rt.openable.has(pageId)) return undefined;
  return rt.config.pages.find((p) => p.id === pageId);
}

export interface PageViewProps {
  /** The page to show; by default the one of the address (`/p/<pageId>`). */
  pageId?: string;
}

export function PageView({ pageId }: PageViewProps) {
  const rt = useRuntime('PageView');
  const { i18n } = useTranslation();
  const page = openablePage(rt, pageId ?? pageIdOf(rt.location.pathname));
  if (!page) return <PageNotFound />;
  const params = readParams(page.params, rt.location.query);
  return (
    <OpenPageProvider key={page.id} page={page} params={params}>
      <article data-slot="page" data-page-id={page.id} className="flex flex-col gap-4">
        <h1 className={TITLE}>{text(page.title, i18n.language)}</h1>
        <BlockTree node={page.root} />
      </article>
    </OpenPageProvider>
  );
}
