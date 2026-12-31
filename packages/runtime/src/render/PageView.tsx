// `/p/<pageId>`: the page's title as the `h1` and its block tree, with the parameters from the
// query string. A page id that does not open (not in the configuration, or neither linked by the
// navigation nor named by an action of a page that opens) is "not found".
import type { ResolvedPage } from '@erp/config';
import { text, useTranslation } from '@erp/i18n';
import { PageHeader } from '@erp/ui';
import { usePersonal } from '../personal/usePersonal.ts';
import { BlockTree } from './BlockTree.tsx';
import { type RuntimeShared, useRuntime } from './context.tsx';
import { pageIdOf, readParams } from './location.ts';
import { OpenPageProvider } from './OpenPageProvider.tsx';

/** A page that does not exist, or that the user cannot open; text from the `shell` catalog. */
export function PageNotFound() {
  const { t } = useTranslation('shell');
  return (
    <section role="alert" data-slot="page-not-found" className="flex flex-col gap-2">
      <PageHeader title={t('notFoundTitle')} />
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
  const { personalRoot } = usePersonal();
  const { i18n } = useTranslation();
  const page = openablePage(rt, pageId ?? pageIdOf(rt.location.pathname));
  if (!page) return <PageNotFound />;
  const params = readParams(page.params, rt.location.query);
  return (
    <OpenPageProvider key={page.id} page={page} params={params}>
      <article
        data-slot="page"
        data-page-id={page.id}
        // A block under another block stands apart from it, whatever gap the upper one has.
        className="flex flex-col gap-4 [&_[data-block-id]>[data-block-id]]:mt-4"
      >
        <PageHeader title={text(page.title, i18n.language)} />
        <BlockTree node={personalRoot(page)} />
      </article>
    </OpenPageProvider>
  );
}
