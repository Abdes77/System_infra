// `/shared/<id>`: a screen a colleague shared (docs/ARCHITECTURE.md, "Screens made of blocks"),
// cut by the server to what the viewer may see. The frame around it is this file; what stands in
// it is blocks, drawn by `AnswerScreen` and read with the viewer's own rights. The page reads no
// record, and calls `screens.sharedGet` once at each visit. Whatever the reason, a "no" is one
// text, without the title or the name. Both are other people's words: plain text, never logged.
import { useTranslation } from '@erp/i18n';
import { AnswerScreen, ShareScreen } from '@erp/runtime';
import { Alert, AlertDescription, Button, inAppHref, Skeleton } from '@erp/ui';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { useParams, useRouter } from '@tanstack/react-router';
import { type ReactNode, type Ref, Suspense, useEffect, useId, useRef, useState } from 'react';
import { api, errorCode, meQuery, queryClient } from '../api';
import { sharedNext } from '../next-path';
import { NotFound } from './not-found';

/**
 * Asked once at each visit and never by itself again: every answer has new block ids, so a second
 * one would throw away the open tabs and the focus. Nothing stays behind for the next visit, when
 * the share may be taken back.
 */
const sharedQuery = (id: string) =>
  queryOptions({
    queryKey: ['shared-screen', id],
    queryFn: () => api.screens.sharedGet({ id }),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchInterval: false,
    // Without a connection it fails at once, and the page says so.
    networkMode: 'always',
  });

export function SharedScreenPage() {
  const { shareId = '' }: { shareId?: string } = useParams({ strict: false });
  const me = useQuery(meQuery(), queryClient).data;
  if (!me) return null;
  const on = ['assistant.screens', 'assistant.share'].every((key) => me.features.includes(key));
  if (!on) return <NotFound />;
  // The slash behind the id: one inside it (`%2F` in the address) is no id either.
  if (sharedNext(`/shared/${shareId}/`) === undefined) return <Refused />;
  // The server refuses to share in a read-only workspace and to a support session, where `mine` may
  // be true all the same.
  const mayShare = me.stage !== 'restricted' && !me.support;
  // The list of one's own shares refuses a support session, and works in a read-only workspace.
  return <SharedScreen key={shareId} id={shareId} mayShare={mayShare} mayList={!me.support} />;
}

/** Its width never follows what stands in it: a wide block scrolls in its own box. */
function Frame({ titleId, children }: { titleId: string; children: ReactNode }) {
  return (
    <section
      aria-labelledby={titleId}
      data-slot="shared-screen"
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

type Heading = { heading?: Ref<HTMLHeadingElement> };

/** The one "no": an unknown id, one taken back or expired, and an address that is no id at all. */
function Refused({ heading }: Heading) {
  const { t } = useTranslation('sharing');
  const titleId = useId();
  return (
    <Frame titleId={titleId}>
      <Alert>
        <h1
          id={titleId}
          ref={heading}
          tabIndex={-1}
          className="col-start-2 text-base font-semibold outline-none"
        >
          {t('page.refused')}
        </h1>
        <AlertDescription>{t('page.refusedHelp')}</AlertDescription>
      </Alert>
    </Frame>
  );
}

/** The page of the person's own shares. */
const OWN_SHARES = '/settings/shared';

function SharedScreen({
  id,
  mayShare,
  mayList,
}: {
  id: string;
  mayShare: boolean;
  mayList: boolean;
}) {
  const { t, i18n } = useTranslation(['sharing', 'common']);
  const titleId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const shared = useQuery(sharedQuery(id), queryClient);
  // "Try again" was pressed: the failure stays in place while it loads, so the button keeps the
  // focus.
  const [retried, setRetried] = useState(false);
  const refused = shared.isError && errorCode(shared.error) === 'NOT_FOUND';
  const failed = !refused && (shared.isError || (retried && shared.isPending));

  useEffect(() => {
    if (!retried || failed) return;
    setRetried(false);
    // The button is gone and took the focus with it. A person who went elsewhere meanwhile stays.
    const { activeElement } = document;
    if (activeElement === null || activeElement === document.body) heading.current?.focus();
  }, [retried, failed]);

  // Before the data: the cache keeps the last answer beside a new error.
  if (refused) return <Refused heading={heading} />;
  if (failed) {
    const waiting = shared.isFetching;
    return (
      <Frame titleId={titleId}>
        <div className="flex flex-col items-start gap-3">
          {/* A new failure is a new alert, so that it is said again. */}
          <Alert key={shared.errorUpdateCount} variant="destructive">
            <h1 id={titleId} className="col-start-2 text-base font-semibold">
              {t('page.failed')}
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
              void shared.refetch();
            }}
          >
            {t('common:tryAgain')}
          </Button>
          <span role="status" className="sr-only">
            {waiting ? t('page.loading') : ''}
          </span>
        </div>
      </Frame>
    );
  }
  if (!shared.data) {
    return (
      <Frame titleId={titleId}>
        <Waiting>
          <h1 id={titleId} className="sr-only">
            {t('page.loading')}
          </h1>
        </Waiting>
      </Frame>
    );
  }

  const { title, owner, mine, screen, removed, expiresAt } = shared.data;
  const until = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'long' }).format(
    new Date(expiresAt),
  );
  return (
    <Frame titleId={titleId}>
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2 md:min-h-[2.25rem]">
          <h1
            id={titleId}
            ref={heading}
            tabIndex={-1}
            className="min-w-0 grow text-[1.625rem] leading-8 font-bold tracking-tight wrap-anywhere outline-none"
          >
            <span dir="auto">{title}</span>
          </h1>
          {mine && mayList ? <OwnSharesLink /> : null}
          {/* The owner's alone: what a colleague shared on would outlive the first share. */}
          {mine && screen && mayShare ? (
            <Suspense fallback={null}>
              <ShareScreen key={id} screen={screen} ownSharesHref={OWN_SHARES} />
            </Suspense>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <p className="min-w-0 wrap-anywhere">
            {mine ? t('page.mine') : <SharedBy name={owner.name} />}
          </p>
          {screen ? <p>{t('page.until', { date: until })}</p> : null}
        </div>
      </div>
      {screen === null || removed > 0 ? (
        <Alert role="status">
          <AlertDescription>
            {screen === null ? t('page.nothing') : t('page.removed', { count: removed })}
          </AlertDescription>
        </Alert>
      ) : null}
      {screen ? (
        <Suspense
          fallback={
            <Waiting>
              <span className="sr-only">{t('page.loading')}</span>
            </Waiting>
          }
        >
          <AnswerScreen screen={screen} />
        </Suspense>
      ) : null}
    </Frame>
  );
}

function OwnSharesLink() {
  const { t } = useTranslation('sharing');
  const router = useRouter();
  return (
    <a
      href={OWN_SHARES}
      className="inline-flex items-center text-sm font-medium text-primary underline underline-offset-4 max-md:min-h-[2.75rem]"
      onClick={(event) => {
        const to = inAppHref(event);
        if (to === null) return;
        event.preventDefault();
        router.history.push(to);
      }}
    >
      {t('form.ownShares')}
    </a>
  );
}

/** Stands for the name in the sentence, so that the name is an element with its own direction. */
const NAME = '\uFFFC';

function SharedBy({ name }: { name: string }) {
  const { t } = useTranslation('sharing');
  if (!name.trim()) return t('page.byColleague');
  const [before, after] = t('page.by', { name: NAME }).split(NAME);
  return (
    <>
      {before}
      <span dir="auto">{name}</span>
      {after}
    </>
  );
}
