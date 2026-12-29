// `/settings/voice` (TAS3S06b, autobuild/SPEC.md Q46.77): whether the workspace keeps voice
// recordings, and the kept recordings of the person signed in. For everyone with the feature
// `assistant.voice`; the switch only for a user who holds `customize` in a workspace with
// `settings.module`. A support session sees neither: a recording is for the person who spoke
// alone, and the server refuses it. Nothing here records or plays sound.
import { useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import {
  infiniteQueryOptions,
  type QueryClient,
  queryOptions,
  useInfiniteQuery,
  useQuery,
} from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api, errorCode, meQuery, queryClient } from '../../api';
import type { PageMe } from '../../page-chunk';
import { loadFresh } from '../../page-data';
import { NotFound } from '../not-found';

const FEATURE = 'assistant.voice';
const MODULE = 'assistant';
const KEEP = 'voice.keep_recordings';

/** Whether this user gets the switch: `settings.module.get` and `set` refuse everyone else. */
const maySwitch = (me: PageMe) =>
  me.features.includes('settings.module') && me.grants.customize === true;

// What the loader met (an answer or an error) is drawn as it is; the page asks again only when a
// person asks it to or has changed something.
const asLoaded = { refetchOnMount: false, retryOnMount: false } as const;

const settingQuery = () =>
  queryOptions({
    queryKey: ['settings-module', MODULE],
    queryFn: () => api.settings.module.get({ module: MODULE }),
  });

const recordingsQuery = () =>
  infiniteQueryOptions({
    queryKey: ['voice-recordings'],
    queryFn: ({ pageParam }) => api.voice.recordingList(pageParam ? { cursor: pageParam } : {}),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

type Recording = Awaited<ReturnType<typeof api.voice.recordingList>>['recordings'][number];

/** Classes of a heading that takes the focus when the button that had it is gone. */
const FOCUSED = 'rounded-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50';

export function VoicePage() {
  const { t } = useTranslation('assistant');
  const me = useQuery(meQuery());

  if (!me.data) return null;
  if (!me.data.features.includes(FEATURE)) return <NotFound />;

  return (
    <section className="flex max-w-4xl flex-col gap-6" aria-labelledby="voice-title">
      <div className="flex flex-col gap-1">
        <h1 id="voice-title" className="text-xl font-semibold">
          {t('voice.page.title')}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t(me.data.support ? 'voice.page.support' : 'voice.page.intro')}
        </p>
      </div>
      {me.data.support ? null : (
        <>
          {maySwitch(me.data) ? <KeepingCard /> : null}
          <Recordings />
        </>
      )}
    </section>
  );
}

/** A part that could not be loaded, with the button that loads it again. */
function LoadFailed({ text, onRetry }: { text: string; onRetry: () => void }) {
  const { t } = useTranslation('assistant');
  return (
    <Alert variant="destructive">
      <AlertDescription className="flex flex-col items-start gap-2">
        <p>{text}</p>
        <Button type="button" size="sm" variant="outline" onClick={onRetry}>
          {t('voice.page.retry')}
        </Button>
      </AlertDescription>
    </Alert>
  );
}

// ---------- the switch ----------

function KeepingCard() {
  const { t } = useTranslation('assistant');
  // The shell's page runtime has a query client of its own: the answers are read from the app's
  // client, where the loader put them.
  const view = useQuery({ ...settingQuery(), ...asLoaded }, queryClient);
  const heading = useRef<HTMLHeadingElement>(null);
  const saving = useRef(false);
  /** The value being saved; the stored one is shown when there is none. */
  const [wanted, setWanted] = useState<boolean | null>(null);
  const [note, setNote] = useState<'saved' | 'saveFailed' | 'conflict' | null>(null);
  const setting = view.data?.settings.find((s) => s.key === KEEP);

  async function save(value: boolean): Promise<void> {
    if (saving.current || !setting) return;
    saving.current = true;
    setWanted(value);
    setNote(null);
    let result: typeof note = 'saved';
    try {
      const { version } = await api.settings.module.set({
        module: MODULE,
        key: KEEP,
        value,
        expectedVersion: setting.tenantVersion,
      });
      // Should the read below fail, the page still shows what is stored now.
      queryClient.setQueryData(settingQuery().queryKey, (old) =>
        old
          ? {
              ...old,
              settings: old.settings.map((s) =>
                s.key === KEEP ? { ...s, value, tenantVersion: version } : s,
              ),
            }
          : old,
      );
    } catch (error) {
      result = errorCode(error) === 'CONFLICT' ? 'conflict' : 'saveFailed';
    }
    // `keeping` of the list follows the setting.
    void queryClient.invalidateQueries({ queryKey: recordingsQuery().queryKey });
    const { queryKey } = settingQuery();
    await queryClient.invalidateQueries({ queryKey });
    // "You now see the newest value" is said only when it was read.
    if (result === 'conflict' && queryClient.getQueryState(queryKey)?.status === 'error') {
      result = 'saveFailed';
    }
    saving.current = false;
    setWanted(null);
    setNote(result);
  }

  const failed = view.isError || (view.data !== undefined && !setting);
  return (
    <Card data-slot="voice-keeping">
      <CardHeader>
        <CardTitle>
          <h2 ref={heading} tabIndex={-1} className={FOCUSED}>
            {t('voice.page.settingHeading')}
          </h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {failed ? (
          <LoadFailed
            text={t('voice.page.settingLoadFailed')}
            onRetry={() => {
              // The button goes with the message.
              heading.current?.focus();
              void view.refetch();
            }}
          />
        ) : null}
        {setting ? (
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <Label htmlFor="voice-keep">{t(setting.labelKey)}</Label>
              <div id="voice-keep-help" className="flex flex-col gap-1">
                {setting.helpKey ? (
                  <p className="text-sm text-muted-foreground">{t(setting.helpKey)}</p>
                ) : null}
                <p className="text-sm text-muted-foreground">{t('voice.page.switchingOff')}</p>
              </div>
            </div>
            <Switch
              id="voice-keep"
              aria-describedby="voice-keep-help"
              // Never `disabled` while it saves: that would drop the keyboard focus.
              aria-busy={wanted !== null}
              checked={wanted ?? setting.value === true}
              onCheckedChange={(checked) => void save(checked)}
            />
          </div>
        ) : null}
        {note === 'saveFailed' || note === 'conflict' ? (
          <Alert variant="destructive">
            <AlertDescription>{t(`voice.page.${note}`)}</AlertDescription>
          </Alert>
        ) : null}
        <p role="status" className="min-h-5 text-sm text-muted-foreground">
          {view.isPending ? t('voice.page.settingLoading') : ''}
          {wanted !== null ? t('voice.page.saving') : ''}
          {note === 'saved' ? t('voice.page.saved') : ''}
        </p>
      </CardContent>
    </Card>
  );
}

// ---------- the recordings ----------

/** The name of a language in the reader's language; a code nobody knows is shown as it is. */
function languageName(code: string, reader: string): string {
  try {
    return new Intl.DisplayNames([reader], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** A time as `format` writes it; a dash for one that is none, which would end the whole page. */
function written(format: Intl.DateTimeFormat, time: string): string {
  const at = new Date(time);
  return Number.isNaN(at.getTime()) ? '–' : format.format(at);
}

type RecordingsNote =
  | { kind: 'removed' | 'gone' | 'removeFailed' }
  | { kind: 'more'; shown: number };

function Recordings() {
  const { t, i18n } = useTranslation('assistant');
  const listing = useInfiniteQuery({ ...recordingsQuery(), ...asLoaded }, queryClient);
  const heading = useRef<HTMLHeadingElement>(null);
  const rows = useRef<HTMLTableSectionElement>(null);
  const [note, setNote] = useState<RecordingsNote | null>(null);
  /** The recording the dialog asks about; kept while the dialog fades out. */
  const [asked, setAsked] = useState<Recording | null>(null);
  const [asking, setAsking] = useState(false);
  const [removing, setRemoving] = useState(false);
  const inHand = useRef(false);
  /** Where the focus goes when the dialog closes: the row's button, or null when it is gone. */
  const back = useRef<HTMLButtonElement | null>(null);
  /** How many rows there were when more were asked for. */
  const [moreFrom, setMoreFrom] = useState<number | null>(null);

  const pages = listing.data?.pages ?? [];
  const items = pages.flatMap((p) => p.recordings);
  const count = items.length;
  const keeping = pages.at(-1)?.keeping;

  // The last page takes the button "Load more" away: the focus goes on with the first new row, or
  // to the heading when that page came empty (its recordings were removed or ended meanwhile).
  useEffect(() => {
    if (moreFrom === null || (count <= moreFrom && listing.hasNextPage)) return;
    setMoreFrom(null);
    const lost = !document.activeElement || document.activeElement === document.body;
    if (!lost) return;
    const row = rows.current?.children[moreFrom] as HTMLElement | undefined;
    (row ?? heading.current)?.focus();
  }, [moreFrom, count, listing.hasNextPage]);

  const lang = i18n.language;
  const time = new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'medium' });
  const day = new Intl.DateTimeFormat(lang, { dateStyle: 'medium' });
  const length = new Intl.NumberFormat(lang, { style: 'unit', unit: 'second' });
  const when = (r: Recording) => written(time, r.createdAt);

  async function loadMore(): Promise<void> {
    if (listing.isFetchingNextPage) return;
    setNote(null);
    setMoreFrom(count);
    const { data, isError, hasNextPage } = await listing.fetchNextPage({ cancelRefetch: false });
    const shown = data?.pages.flatMap((p) => p.recordings).length ?? 0;
    if (!isError) setNote({ kind: 'more', shown });
    // The button stays, and the focus with it; when it goes, the effect above sees to the focus.
    if (shown <= count && hasNextPage) setMoreFrom(null);
  }

  async function remove(recording: Recording): Promise<void> {
    if (inHand.current) return;
    inHand.current = true;
    setRemoving(true);
    let kind: RecordingsNote['kind'] = 'removed';
    try {
      await api.voice.recordingRemove({ id: recording.id });
    } catch (error) {
      kind = errorCode(error) === 'NOT_FOUND' ? 'gone' : 'removeFailed';
    }
    if (kind !== 'removeFailed') {
      back.current = null;
      // The row goes at once, also when the read below fails.
      queryClient.setQueryData(recordingsQuery().queryKey, (old) =>
        old
          ? {
              ...old,
              pages: old.pages.map((p) => ({
                ...p,
                recordings: p.recordings.filter((r) => r.id !== recording.id),
              })),
            }
          : old,
      );
      void queryClient.invalidateQueries({ queryKey: recordingsQuery().queryKey });
    }
    inHand.current = false;
    setRemoving(false);
    setNote({ kind } as RecordingsNote);
    setAsking(false);
  }

  return (
    <div className="flex flex-col gap-3" data-slot="voice-recordings">
      <div className="flex flex-col gap-1">
        <h2
          id="voice-recordings-title"
          ref={heading}
          tabIndex={-1}
          className={`text-base font-semibold ${FOCUSED}`}
        >
          {t('voice.page.recordings')}
        </h2>
        {keeping === undefined ? null : (
          <p className="text-sm text-muted-foreground">
            {keeping
              ? t('voice.page.keepingOn')
              : t(count > 0 ? 'voice.page.keepingOffLeft' : 'voice.page.keepingOff')}
          </p>
        )}
      </div>

      {listing.isError ? (
        <LoadFailed
          text={t('voice.page.loadFailed')}
          onRetry={() => {
            // The button goes with the message.
            heading.current?.focus();
            void listing.refetch();
          }}
        />
      ) : null}
      {note?.kind === 'removeFailed' ? (
        <Alert variant="destructive">
          <AlertDescription>{t('voice.page.removeFailed')}</AlertDescription>
        </Alert>
      ) : null}
      {/* `aria-live` keeps it said while the dialog that hides the page is still closing. */}
      <p role="status" aria-live="polite" className="min-h-5 text-sm text-muted-foreground">
        {listing.isPending ? t('voice.page.loading') : ''}
        {listing.isFetchingNextPage ? t('voice.page.loading') : ''}
        {note?.kind === 'removed' ? t('voice.page.removed') : ''}
        {note?.kind === 'gone' ? t('voice.page.gone') : ''}
        {note?.kind === 'more' ? t('voice.page.more', { shown: note.shown }) : ''}
      </p>

      {listing.data && count === 0 && !listing.hasNextPage ? (
        <p data-slot="voice-recordings-empty" className="text-sm text-muted-foreground">
          {t('voice.page.empty')}
        </p>
      ) : null}
      {count > 0 ? (
        <Table aria-labelledby="voice-recordings-title">
          <TableHeader>
            <TableRow>
              <TableHead className="whitespace-normal">{t('voice.page.recorded')}</TableHead>
              <TableHead className="whitespace-normal">{t('voice.page.lastDay')}</TableHead>
              <TableHead>
                <span className="sr-only">{t('voice.page.remove')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody ref={rows}>
            {items.map((r) => (
              <TableRow key={r.id} tabIndex={-1} data-slot="voice-recording">
                <TableCell className="whitespace-normal">
                  <p>{when(r)}</p>
                  <p className="text-muted-foreground">
                    {length.format(r.seconds)} · <bdi>{languageName(r.lang, lang)}</bdi>
                  </p>
                </TableCell>
                <TableCell className="whitespace-normal">{written(day, r.expiresAt)}</TableCell>
                <TableCell className="text-end">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={`${t('voice.page.remove')}: ${when(r)}`}
                    onClick={(event) => {
                      back.current = event.currentTarget;
                      setNote(null);
                      setAsked(r);
                      setAsking(true);
                    }}
                  >
                    {t('voice.page.remove')}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}
      {listing.hasNextPage ? (
        <div>
          <Button
            type="button"
            variant="outline"
            aria-busy={listing.isFetchingNextPage}
            onClick={() => void loadMore()}
          >
            {t('voice.page.loadMore')}
          </Button>
        </div>
      ) : null}

      <Dialog
        open={asking}
        // While the recording is being removed the dialog waits for the answer.
        onOpenChange={(open) => {
          if (!open && !inHand.current) setAsking(false);
        }}
      >
        <DialogContent
          closeLabel={t('common:close')}
          // Right to left, `DialogContent` alone is half outside a phone's screen (its shift to the
          // middle is not mirrored).
          className="rtl:translate-x-[50%]"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const target = back.current?.isConnected ? back.current : heading.current;
            target?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('voice.page.removeTitle')}</DialogTitle>
            <DialogDescription>
              {t('voice.page.removeText', { when: asked ? when(asked) : '' })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (!inHand.current) setAsking(false);
              }}
            >
              {t('common:cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              aria-busy={removing}
              onClick={() => {
                if (asked) void remove(asked);
              }}
            >
              {t(removing ? 'voice.page.removing' : 'voice.page.remove')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/**
 * The route's data loader (`pageChunk`): what this person may see, fresh and side by side, before
 * the page shows. Recordings left from an earlier visit are dropped first, so a read that fails
 * never shows old ones, whoever they were of.
 */
export async function loadData(me: PageMe, client: QueryClient): Promise<void> {
  if (!me.features.includes(FEATURE) || me.support) return;
  const { queryKey } = recordingsQuery();
  client.removeQueries({ queryKey, exact: true, type: 'inactive' });
  await Promise.all([
    loadFresh(queryKey, () => client.prefetchInfiniteQuery(recordingsQuery())),
    maySwitch(me)
      ? loadFresh(settingQuery().queryKey, () => client.prefetchQuery(settingQuery()))
      : undefined,
  ]);
}
