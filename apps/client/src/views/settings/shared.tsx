// `/settings/shared` (TAS5S28): everything the person signed in shared, newest first, whether its
// mails went out, and "Take back". It follows its own entry in Settings (`assistant.share`), so it
// has no check of its own. The page never says more than the server answered: a row changes only
// after an answer, a take back that failed says that it is not certain, and a mail that may be out
// is never called "not sent". The reading, the states and the take back stand apart from the
// drawing, so that part 60 can make a view and an operation of them. Titles and addresses are other
// people's words: plain text, never logged and never in the address of the page.
import { useTranslation } from '@erp/i18n';
import { ownCache } from '@erp/runtime';
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  inAppHref,
} from '@erp/ui';
import {
  type InfiniteData,
  infiniteQueryOptions,
  type QueryClient,
  useInfiniteQuery,
  useMutation,
} from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { api, errorCode, queryClient } from '../../api';
import type { PageMe } from '../../page-chunk';
import { loadFresh } from '../../page-data';
import { PageFrame, type PageState } from './parts/PageFrame';
import { useReturnFocus } from './parts/return-focus';

type Listing = Awaited<ReturnType<typeof api.screens.sharedList>>;
type Share = Listing['items'][number];

// ---------- the reading ----------

const KEY = ['shared-list'] as const;
/** A share that began its mails less than this ago is watched closely. */
const YOUNG_MS = 2 * 60_000;

/** While a share on the screen is still sending: 5 s for a young one, else 60 s. */
function nextRound(query: { state: { data?: InfiniteData<Listing> | undefined } }): number | false {
  const sending = (query.state.data?.pages ?? [])
    .flatMap((p) => p.items)
    .filter((s) => s.state === 'sending');
  if (sending.length === 0) return false;
  const newest = Math.max(...sending.map((s) => Date.parse(s.createdAt)));
  return Date.now() - newest < YOUNG_MS ? 5_000 : 60_000;
}

const listQuery = () =>
  infiniteQueryOptions({
    queryKey: KEY,
    queryFn: ({ pageParam }) => api.screens.sharedList(pageParam ? { cursor: pageParam } : {}),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: 0,
    // Without a connection it fails at once, and the page says so.
    networkMode: 'always',
  });

/** The route's loader: the first page, asked anew at every visit. */
export async function loadData(me: PageMe, client: QueryClient): Promise<void> {
  if (!me.features.includes('assistant.share')) return;
  // What an earlier visit loaded is dropped, so that one page is asked for and nothing old is drawn.
  client.removeQueries({ queryKey: KEY, exact: true, type: 'inactive' });
  await loadFresh(KEY, () => client.prefetchInfiniteQuery(listQuery()));
}

/** The list in the app's own query client, where the loader put it. */
function useOwnShares() {
  const listing = useInfiniteQuery(
    {
      ...listQuery(),
      refetchOnMount: false,
      retryOnMount: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      // Asks nothing while the page is hidden.
      refetchInterval: nextRound,
    },
    queryClient,
  );
  const [moreFailed, setMoreFailed] = useState(false);
  const items = listing.data?.pages.flatMap((p) => p.items) ?? [];

  async function more(): Promise<void> {
    if (listing.isFetchingNextPage) return;
    setMoreFailed(false);
    // Never rejects: the failure is in the result.
    const result = await listing.fetchNextPage();
    setMoreFailed(result.isFetchNextPageError);
  }

  return { listing, items, more, moreFailed };
}

// ---------- the take back ----------

/** What the status line of the page says after a take back. */
type Note = { id: string } & (
  | { kind: 'taken'; alreadySent: number }
  | { kind: 'gone' }
  | { kind: 'failed'; share: Share['kind'] }
);

/**
 * The failures of other shares: they stay said until their own share is asked about again. One may
 * come while the confirmation of the next share covers the page, and what comes of that one must
 * not take it away unread: its link may still work.
 */
const othersFailed = (notes: readonly Note[], id: string) =>
  notes.filter((n) => n.kind === 'failed' && n.id !== id);

const takenBack = (
  data: InfiniteData<Listing> | undefined,
  id: string,
  revokedAt: string,
): InfiniteData<Listing> | undefined =>
  data && {
    ...data,
    pages: data.pages.map((p) => ({
      ...p,
      items: p.items.map((s) => (s.id === id ? { ...s, state: 'taken_back', revokedAt } : s)),
    })),
  };

/** The confirmation and the call behind it. `onTaken` is told of a share the server took back. */
function useTakeBack({ onTaken }: { onTaken: (id: string, wasOpen: boolean) => void }) {
  /** The share the confirmation asks about; kept while it fades out. */
  const [asked, setAsked] = useState<Share | null>(null);
  const [open, setOpen] = useState(false);
  /** Counts the failures, so that each is said anew; 0 while there is none to say. */
  const [failures, setFailures] = useState(0);
  const [busy, setBusy] = useState<readonly string[]>([]);
  const [notes, setNotes] = useState<readonly Note[]>([]);
  /** The share whose confirmation is open now, for an answer that comes later. */
  const openFor = useRef<string | null>(null);
  const running = useRef(new Set<string>());

  const say = (note: Note) => setNotes((old) => [note, ...othersFailed(old, note.id)]);

  function close(): void {
    openFor.current = null;
    setOpen(false);
  }

  /** The call is over; false when it is no longer this person's business. */
  function ended(id: string, mine: boolean): boolean {
    running.current.delete(id);
    setBusy([...running.current]);
    if (!mine && openFor.current === id) close();
    return mine;
  }

  const call = useMutation(
    {
      mutationFn: (share: Share) => api.screens.sharedRevoke({ id: share.id }),
      // A press that waited for a connection would leave the link working without a word.
      networkMode: 'always',
      // An answer that comes after somebody else signed in is not theirs.
      onMutate: () => ownCache(queryClient),
      onSuccess: async (answer, share, cache) => {
        // A round under way would write the old state back.
        await cache.cancelQueries({ queryKey: KEY });
        cache.setQueryData<InfiniteData<Listing>>(KEY, (old) =>
          takenBack(old, share.id, answer.revokedAt),
        );
        // The addresses that waited are cancelled now; the next round's failure is the list's.
        void cache.invalidateQueries({ queryKey: KEY });
        if (!ended(share.id, cache.mine())) return;
        const wasOpen = openFor.current === share.id;
        say({ kind: 'taken', id: share.id, alreadySent: answer.alreadySent });
        onTaken(share.id, wasOpen);
        if (wasOpen) close();
      },
      onError: async (error, share, cache) => {
        const gone = errorCode(error) === 'NOT_FOUND';
        if (gone) {
          await cache?.cancelQueries({ queryKey: KEY });
          void cache?.invalidateQueries({ queryKey: KEY });
        }
        if (!ended(share.id, cache?.mine() ?? false)) return;
        const wasOpen = openFor.current === share.id;
        if (gone) {
          say({ kind: 'gone', id: share.id });
          if (wasOpen) close();
        } else if (wasOpen) setFailures((n) => n + 1);
        else say({ kind: 'failed', id: share.id, share: share.kind });
      },
    },
    queryClient,
  );

  return {
    asked,
    open,
    failures,
    notes,
    busy,
    ask(share: Share): void {
      openFor.current = share.id;
      setAsked(share);
      setOpen(true);
      setFailures(0);
      setNotes((old) => othersFailed(old, share.id));
    },
    close,
    confirm(): void {
      if (!asked || running.current.has(asked.id)) return;
      running.current.add(asked.id);
      setBusy([...running.current]);
      setFailures(0);
      setNotes((old) => othersFailed(old, asked.id));
      call.mutate(asked);
    },
  };
}

// ---------- the drawing ----------

/** A finger needs more than the height of a button on a desk. */
const TOUCH = 'max-md:min-h-[2.75rem]';
const FOCUSED = 'rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50';

export function SharedListPage() {
  const { t } = useTranslation(['sharing', 'common']);
  const { listing, items, more, moreFailed } = useOwnShares();
  const list = useRef<HTMLUListElement>(null);
  /** The row the focus goes to when the confirmation closes. */
  const toRow = useRef<string | null>(null);
  const returnFocus = useReturnFocus();
  /** How many rows there were when more were asked for. */
  const [moreFrom, setMoreFrom] = useState<number | null>(null);

  const row = (id: string) => list.current?.querySelector<HTMLElement>(`[data-share="${id}"]`);
  const take = useTakeBack({
    onTaken: (id, wasOpen) => {
      if (wasOpen) {
        toRow.current = id;
        return;
      }
      // A person who went elsewhere meanwhile stays.
      const { activeElement } = document;
      if (activeElement === document.body || row(id)?.contains(activeElement)) row(id)?.focus();
    },
  });

  const count = items.length;
  // The last page takes the button "Show more" away: the focus goes on with the first new row.
  useEffect(() => {
    if (moreFrom === null || (count <= moreFrom && listing.hasNextPage)) return;
    setMoreFrom(null);
    if (document.activeElement && document.activeElement !== document.body) return;
    const rows = list.current?.children;
    (rows?.[Math.min(moreFrom, rows.length - 1)] as HTMLElement | undefined)?.focus();
  }, [moreFrom, count, listing.hasNextPage]);

  let state: PageState = { kind: 'ready' };
  if (!listing.data) {
    if (!listing.isError) state = { kind: 'loading' };
    else if (errorCode(listing.error) === 'FORBIDDEN') {
      state = { kind: 'empty', text: t('own.private') };
    } else state = { kind: 'error', onRetry: () => void listing.refetch() };
  } else if (count === 0 && !listing.hasNextPage) state = { kind: 'empty', text: t('own.empty') };

  const { notes, asked } = take;
  const said = new Set<string>();
  for (const note of notes) {
    if (note.kind === 'gone') said.add(t('own.gone'));
    else if (note.kind === 'failed') {
      said.add(t(note.share === 'link' ? 'own.failedLink' : 'own.failedCopy'));
    } else {
      said.add(t('own.done'));
      if (note.alreadySent > 0) said.add(t('own.mailsOut', { count: note.alreadySent }));
      const noted = items.find((s) => s.id === note.id);
      if (noted?.recipients.some((r) => r.state === 'unconfirmed')) said.add(t('own.unsure'));
    }
  }
  const taking = asked !== null && take.busy.includes(asked.id);

  return (
    <PageFrame title={t('own.title')} help={t('own.help')} state={state}>
      <div className="flex flex-col gap-4">
        <p role="status" className="min-h-5 text-sm">
          {[...said].join(' ')}
        </p>
        <ul ref={list} aria-label={t('own.title')} className="flex flex-col gap-3">
          {items.map((share) => (
            <Row key={share.id} share={share} onTakeBack={() => take.ask(share)} />
          ))}
        </ul>
        {listing.hasNextPage ? (
          <div className="flex flex-col items-start gap-3">
            {moreFailed ? (
              <Alert variant="destructive">
                <AlertDescription>{t('own.moreFailed')}</AlertDescription>
              </Alert>
            ) : null}
            <Button
              type="button"
              variant="outline"
              aria-disabled={listing.isFetchingNextPage || undefined}
              className={`aria-disabled:opacity-50 ${TOUCH}`}
              onClick={() => {
                if (listing.isFetchingNextPage) return;
                setMoreFrom(count);
                // Never rejects: the failure is said above the button.
                void more();
              }}
            >
              {t('own.more')}
            </Button>
          </div>
        ) : null}
      </div>
      <Dialog open={take.open} onOpenChange={(next) => (next ? null : take.close())}>
        <DialogContent
          closeLabel={t('common:close')}
          className="max-h-[calc(100dvh-2rem)] grid-cols-1 overflow-y-auto bg-card"
          onOpenAutoFocus={returnFocus.onOpenAutoFocus}
          onCloseAutoFocus={(event) => {
            const id = toRow.current;
            toRow.current = null;
            if (id === null) return returnFocus.onCloseAutoFocus(event);
            event.preventDefault();
            row(id)?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('own.confirmTitle')}</DialogTitle>
            <p dir="auto" className="font-semibold wrap-anywhere">
              {asked?.title}
            </p>
            <DialogDescription>
              {t(asked?.kind === 'copy' ? 'own.confirmCopy' : 'own.confirmLink')}
            </DialogDescription>
          </DialogHeader>
          {take.failures > 0 ? (
            // A new failure is a new alert, so that it is said again.
            <Alert key={take.failures} variant="destructive">
              <AlertDescription>
                {t(asked?.kind === 'copy' ? 'own.failedCopy' : 'own.failedLink')}
              </AlertDescription>
            </Alert>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" className={TOUCH} onClick={take.close}>
              {t('common:cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              data-slot="take-back-confirm"
              aria-disabled={taking || undefined}
              className={`aria-disabled:opacity-50 ${TOUCH}`}
              onClick={take.confirm}
            >
              {t('own.takeBack')}
            </Button>
          </DialogFooter>
          <span role="status" className="sr-only">
            {taking ? t('own.taking') : ''}
          </span>
        </DialogContent>
      </Dialog>
    </PageFrame>
  );
}

/** The state of a share in words; a mail that may be out is never called "not sent". */
function stateKey({ state, recipients }: Share): string {
  const mayBeOut =
    (state === 'not_sent' || state === 'partly_sent') &&
    recipients.some((r) => r.state === 'unconfirmed');
  return mayBeOut ? 'own.unconfirmed' : `own.state.${state}`;
}

function variantOf(key: string): 'destructive' | 'outline' | 'secondary' {
  if (/\.(not_sent|partly_sent|rights_changed)$/.test(key)) return 'destructive';
  return /\.(taken_back|expired)$/.test(key) ? 'outline' : 'secondary';
}

function Row({ share, onTakeBack }: { share: Share; onTakeBack: () => void }) {
  const { t, i18n } = useTranslation('sharing');
  const router = useRouter();
  const date = (iso: string, timeStyle?: 'short') =>
    new Intl.DateTimeFormat(i18n.language, {
      dateStyle: timeStyle ? 'medium' : 'long',
      timeStyle,
    }).format(new Date(iso));
  const { title, kind, path, state, recipients } = share;
  const live = state !== 'taken_back' && state !== 'expired';
  const words = stateKey(share);
  return (
    <li
      data-share={share.id}
      data-state={state}
      tabIndex={-1}
      className={`flex min-w-0 flex-col gap-2 border bg-card p-4 text-card-foreground ${FOCUSED}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="min-w-0 grow text-base font-semibold wrap-anywhere">
          <span dir="auto">{title}</span>
        </h2>
        <Badge
          variant={variantOf(words)}
          data-slot="share-state"
          className="max-w-full shrink text-start whitespace-normal"
        >
          {t(words)}
        </Badge>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
        <span>{t(kind === 'link' ? 'own.link' : 'own.copy')}</span>
        <span>{t('own.when', { date: date(share.createdAt, 'short') })}</span>
        <span>
          {/* A link that was taken back cannot be opened until then. */}
          {t(kind === 'link' && state !== 'taken_back' ? 'own.until' : 'own.copyUntil', {
            date: date(share.expiresAt),
          })}
        </span>
      </div>
      {recipients.length > 0 ? (
        <ul aria-label={t('own.addresses')} className="flex flex-col gap-1 text-sm">
          {recipients.map((r, i) => (
            <li key={i} data-recipient={r.state} className="flex flex-wrap gap-x-3">
              <span dir="ltr" className="min-w-0 wrap-anywhere">
                {r.address}
              </span>
              <span className="text-muted-foreground">{t(`own.recipient.${r.state}`)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {live ? (
        <div className="flex flex-wrap items-center gap-2">
          {path === null ? null : (
            <>
              <CopyAddress path={path} title={title} />
              <Button asChild variant="outline" size="sm" className={TOUCH}>
                <a
                  href={path}
                  aria-label={t('own.openNamed', { title })}
                  onClick={(event) => {
                    const to = inAppHref(event);
                    if (to === null) return;
                    event.preventDefault();
                    router.history.push(to);
                  }}
                >
                  {t('own.open')}
                </a>
              </Button>
            </>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-slot="take-back"
            aria-label={t('own.takeBackNamed', { title })}
            className={TOUCH}
            onClick={onTakeBack}
          >
            {t('own.takeBack')}
          </Button>
        </div>
      ) : null}
    </li>
  );
}

/** Copies the full address of a link; without a clipboard it stands there, selected. */
function CopyAddress({ path, title }: { path: string; title: string }) {
  const { t } = useTranslation('sharing');
  const [copied, setCopied] = useState<'copied' | 'selected' | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const address = new URL(path, window.location.origin).href;

  useEffect(() => {
    if (copied !== 'selected') return;
    field.current?.focus();
    field.current?.select();
  }, [copied]);

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(address);
      setCopied('copied');
    } catch {
      // No clipboard, or not allowed: the person copies what is selected.
      setCopied('selected');
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label={t('own.copyAddressNamed', { title })}
        className={TOUCH}
        // Never rejects: a failure is said beside the button.
        onClick={() => void copy()}
      >
        {t('own.copyAddress')}
      </Button>
      <span role="status" className="text-xs">
        {copied === null ? '' : t(copied === 'copied' ? 'form.copied' : 'form.notCopied')}
      </span>
      {copied === 'selected' ? (
        <Input
          ref={field}
          readOnly
          dir="ltr"
          value={address}
          aria-label={t('form.address')}
          className="basis-full"
        />
      ) : null}
    </>
  );
}
