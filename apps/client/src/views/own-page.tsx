// `/my/<id>`: a page the member made for themselves (docs/design/part-47.md), cut by the server to
// what they may see now. The frame around it is this file; what stands in it is blocks, drawn by
// `AnswerScreen`, which shows and does not act. The page calls `personal.pages.get` once at each
// visit and saves nothing. Its title is the member's own text: plain, never logged.
import { useTranslation } from '@erp/i18n';
import { AnswerScreen } from '@erp/runtime';
import { Alert, AlertDescription, Button, Skeleton } from '@erp/ui';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { type ReactNode, Suspense, useEffect, useId, useRef, useState } from 'react';
import { errorCode, meQuery, queryClient } from '../api';
import { type OwnWork, ownWork } from '../own-api';
import { NotFound } from './not-found';

const PAGE_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/**
 * Asked once at each visit and never by itself again: every answer has new block ids, so a second
 * one would throw away the open tabs and the focus. The key names the user, so that the next one
 * never waits for what was asked for the one before.
 */
const ownPageQuery = (userId: string, id: string, work: OwnWork) =>
  queryOptions({
    queryKey: ['own-page', userId, id],
    queryFn: () => work.api.personal.pages.get({ id }),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchInterval: false,
    // Without a connection it fails at once, and the page says so.
    networkMode: 'always',
  });

export function OwnPage() {
  const { pageId = '' }: { pageId?: string } = useParams({ strict: false });
  const me = useQuery(meQuery(), queryClient).data;
  if (!me) return null;
  if (!me.features.includes('personal.pages') || !PAGE_ID.test(pageId)) return <NotFound />;
  return <OpenOwnPage key={`${me.user.id} ${pageId}`} userId={me.user.id} id={pageId} />;
}

/** Its width never follows what stands in it: a wide block scrolls in its own box. */
function Frame({ titleId, children }: { titleId: string; children: ReactNode }) {
  return (
    <section
      aria-labelledby={titleId}
      data-slot="own-page"
      className="flex w-full min-w-0 flex-col gap-6 [contain:inline-size]"
    >
      {children}
    </section>
  );
}

function Waiting({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="flex flex-col gap-4">
      {children}
      <Skeleton className="h-8 w-1/2" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-48 w-full" />
    </div>
  );
}

function OpenOwnPage({ userId, id }: { userId: string; id: string }) {
  const { t } = useTranslation(['common', 'sharing']);
  const titleId = useId();
  // What takes the focus when "Try again" is gone: the title, or the "not found" view.
  const heading = useRef<HTMLHeadingElement & HTMLDivElement>(null);
  const [work] = useState(ownWork);
  const page = useQuery(ownPageQuery(userId, id, work), queryClient);
  // "Try again" was pressed: the failure stays in place while it loads, so the button keeps the
  // focus.
  const [retried, setRetried] = useState(false);
  const missing = page.isError && errorCode(page.error) === 'NOT_FOUND';
  const failed = !missing && (page.isError || (retried && page.isPending));

  useEffect(() => {
    if (!retried || failed) return;
    setRetried(false);
    // The button is gone and took the focus with it. A person who went elsewhere meanwhile stays.
    const { activeElement } = document;
    if (activeElement === null || activeElement === document.body) heading.current?.focus();
  }, [retried, failed]);

  const notFound = (
    <div ref={heading} tabIndex={-1} className="outline-none">
      <NotFound />
    </div>
  );
  // Before the data: the cache keeps the last answer beside a new error.
  if (missing) return notFound;
  if (failed) {
    const waiting = page.isFetching;
    return (
      <Frame titleId={titleId}>
        <div className="flex flex-col items-start gap-3">
          {/* A new failure is a new alert, so that it is said again. */}
          <Alert key={page.errorUpdateCount} variant="destructive">
            <h1 id={titleId} className="col-start-2 text-base font-semibold">
              {t('loadFailed')}
            </h1>
          </Alert>
          <Button
            type="button"
            variant="outline"
            aria-disabled={waiting || undefined}
            className="aria-disabled:opacity-50 max-md:min-h-[2.75rem]"
            onClick={() => {
              if (waiting) return;
              setRetried(true);
              // Never rejects: the failure is the query's own state.
              void page.refetch();
            }}
          >
            {t('tryAgain')}
          </Button>
          <span role="status" className="sr-only">
            {waiting ? t('loading') : ''}
          </span>
        </div>
      </Frame>
    );
  }
  if (!page.data) {
    return (
      <Frame titleId={titleId}>
        <Waiting>
          <h1 id={titleId} className="sr-only">
            {t('loading')}
          </h1>
        </Waiting>
      </Frame>
    );
  }

  const { title, screen, removed } = page.data;
  if (screen === null) return notFound;
  return (
    <Frame titleId={titleId}>
      <h1
        id={titleId}
        ref={heading}
        tabIndex={-1}
        className="min-w-0 text-[1.625rem] leading-8 font-bold tracking-tight wrap-anywhere outline-none"
      >
        <span dir="auto">{title}</span>
      </h1>
      {removed > 0 ? (
        <Alert role="status">
          <AlertDescription>{t('sharing:page.removed', { count: removed })}</AlertDescription>
        </Alert>
      ) : null}
      <Suspense
        fallback={
          <Waiting>
            <span className="sr-only">{t('loading')}</span>
          </Waiting>
        }
      >
        <AnswerScreen screen={screen} />
      </Suspense>
    </Frame>
  );
}
