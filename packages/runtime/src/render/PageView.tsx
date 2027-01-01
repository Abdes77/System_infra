// `/p/<pageId>`: the page's title as the `h1` and its block tree, with the parameters from the
// query string. A page that shows one record (`RecordHead.tsx`) has that record's name as its title,
// the way back above it and its status beside it. A page id that does not open (not in the
// configuration, or neither linked by the navigation nor named by an action of a page that opens)
// is "not found".
import type { ResolvedPage } from '@erp/config';
import { text, useTranslation } from '@erp/i18n';
import { PageHeader } from '@erp/ui';
import { type ComponentType, lazy, Suspense, useState } from 'react';
import { usePersonal } from '../personal/usePersonal.ts';
import { BlockTree } from './BlockTree.tsx';
import { type RuntimeShared, useRuntime } from './context.tsx';
import { pageIdOf, type RouteParams, readParams } from './location.ts';
import { OpenPageProvider } from './OpenPageProvider.tsx';
import type { RecordHeadProps } from './RecordHead.tsx';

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
  /** The page itself in place of an id: one that is not in the configuration (`StandardPage`). */
  page?: ResolvedPage;
  /** What the route gives; it wins over the query, name by name. */
  params?: RouteParams;
  /**
   * The page's own title also on the page of a record: `AppRuntime` without content, the preview,
   * and the customer portal (its pages and the page behind a public link).
   */
  ownTitle?: boolean;
}

type Head = ComponentType<RecordHeadProps>;
/** The head of a record's page once its code is here: it is drawn without a wait then. */
let loadedHead: Head | undefined;

/** Loads the code of a record's head, for a page with parameters that opens; never rejects. */
export const loadRecordHead = (): Promise<void> =>
  import('./RecordHead.tsx').then(
    (chunk) => {
      loadedHead = chunk.default;
    },
    // The page opens all the same, with its own title.
    () => {},
  );

const LateHead = lazy(async () => {
  await loadRecordHead();
  return { default: loadedHead ?? OwnTitle };
});

/** The head as every other page has it. */
const OwnTitle: Head = ({ title }) => <PageHeader title={title} />;

function LoadedHead(props: RecordHeadProps) {
  // One component for as long as the page is open: its buttons stand in it.
  const [Shown] = useState<Head>(() => loadedHead ?? LateHead);
  return (
    <Suspense fallback={<OwnTitle {...props} />}>
      <Shown {...props} />
    </Suspense>
  );
}

export function PageView({
  pageId,
  page: given,
  params: fromRoute,
  ownTitle = false,
}: PageViewProps) {
  const rt = useRuntime('PageView');
  const { personalRoot } = usePersonal();
  const { i18n } = useTranslation();
  const page = given ?? openablePage(rt, pageId ?? pageIdOf(rt.location.pathname));
  if (!page) return <PageNotFound />;
  const params = readParams(page.params, rt.location.query, '', fromRoute);
  const title = text(page.title, i18n.language);
  return (
    <OpenPageProvider key={page.id} page={page} params={params}>
      <article
        data-slot="page"
        data-page-id={page.id}
        // A block under another block stands apart from it, whatever gap the upper one has.
        className="flex flex-col gap-4 [&_[data-block-id]>[data-block-id]]:mt-4"
      >
        {/* Only a parameter can make it the page of a record. */}
        {page.params.length > 0 && !ownTitle ? (
          <LoadedHead page={page} params={params} title={title} />
        ) : (
          <PageHeader title={title} />
        )}
        <BlockTree node={personalRoot(page)} />
      </article>
    </OpenPageProvider>
  );
}
