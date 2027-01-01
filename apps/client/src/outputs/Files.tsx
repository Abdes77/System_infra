// The list of the person's own files: newest first, 20 at a time, read again while a file is in
// the making. What may be downloaded or attached is the server's answer; nothing of it is worked
// out here. The list lives in the app's query client under the user's id.
import { useOutputs } from '@erp/blocks';
import type { ResolvedRecordType } from '@erp/config';
import { useTranslation } from '@erp/i18n';
import { ownCache, toDataError } from '@erp/runtime';
import {
  Badge,
  Button,
  Skeleton,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import {
  focusManager,
  type InfiniteData,
  infiniteQueryOptions,
  useInfiniteQuery,
  useQuery,
} from '@tanstack/react-query';
import { type ComponentType, type MouseEvent, useEffect, useRef, useState } from 'react';
import { isRefusal, readAfterRefusal } from '../../../../packages/runtime/src/data/refusal';
import { api, configQuery, meQuery, queryClient } from '../api';
import type { AttachDialogProps } from './AttachDialog.tsx';

/** The dialog, once its code was asked for and came. */
let AttachDialog: ComponentType<AttachDialogProps> | undefined;

/** How many files one page of the list holds. */
export const FILES_PAGE = 20;
/** How often the list is read again while a file is waiting or being made, and for how long. */
export const FILES_POLL_MS = 2_000;
export const FILES_POLL_FOR_MS = 120_000;

/** The longest time `setTimeout` can wait (a longer one would end at once). */
const LONGEST_WAIT_MS = 2 ** 31 - 1;

type Page = Awaited<ReturnType<typeof api.print.outputList>>;
export type FileRow = Page['items'][number];

export const filesQuery = (userId: string) =>
  infiniteQueryOptions({
    queryKey: ['outputs', userId],
    initialPageParam: null as string | null,
    queryFn: (context) =>
      readAfterRefusal(context, () =>
        api.print.outputList({
          limit: FILES_PAGE,
          ...(context.pageParam === null ? {} : { cursor: context.pageParam }),
        }),
      ),
    getNextPageParam: (last: Page) => last.nextCursor,
    // The loader has just read it (it reads anew on every visit); the page asks once, not twice.
    staleTime: 30_000,
    retryOnMount: false,
  });

const isWorking = (data: InfiniteData<Page> | undefined): boolean =>
  data?.pages.some((page) =>
    page.items.some((item) => item.state === 'queued' || item.state === 'running'),
  ) === true;

/** The record types that have an attachment field the person may write. */
export function attachTypes(types: readonly ResolvedRecordType[]): ResolvedRecordType[] {
  return types.filter(
    (type) =>
      type.access.update.allow &&
      type.fields.some((field) => field.type === 'attachment' && !field.readonly),
  );
}

/** The files of whoever is signed in; another user gets a list of their own, drawn anew. */
export function Files() {
  const me = useQuery(meQuery(), queryClient);
  if (!me.data) return null;
  return <FileList key={me.data.user.id} userId={me.data.user.id} features={me.data.features} />;
}

/** A time (UTC text of the API) as the reader's language writes it, in their zone. */
function when(iso: string, language: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(
    date,
  );
}

/** Bytes in kB, from one million on in MB. */
function sizeText(bytes: number, language: string): string {
  const mega = bytes >= 1_000_000;
  return new Intl.NumberFormat(language, {
    style: 'unit',
    unit: mega ? 'megabyte' : 'kilobyte',
    maximumFractionDigits: mega ? 1 : 0,
  }).format(mega ? bytes / 1_000_000 : Math.max(1, bytes / 1_000));
}

/** The catalog key of why a file could not be made; a report's codes have texts of their own. */
function failureKey(file: FileRow, exists: (key: string) => boolean): string {
  const texts = file.source === 'report' ? 'reports:error' : 'print:error';
  const key = `${texts}.${file.error}`;
  return file.error && exists(key) ? key : `${texts}.renderer_failed`;
}

const TOUCH = 'max-sm:h-11';
const HEAD = 'h-10 px-3 text-xs font-bold tracking-[0.06em] text-muted-foreground uppercase';
const CELL =
  'px-3 py-2 text-sm max-sm:flex max-sm:justify-between max-sm:gap-3 max-sm:px-0 max-sm:py-1 max-sm:whitespace-normal';

/** The column's name in front of a value on the phone; a reader has it from the column header. */
function PhoneName({ text }: { text: string }) {
  return (
    <span aria-hidden="true" className="shrink-0 text-muted-foreground sm:hidden">
      {text}
    </span>
  );
}

function FileList({ userId, features }: { userId: string; features: readonly string[] }) {
  const { t, i18n } = useTranslation(['print', 'reports']);
  const [cache] = useState(() => ownCache(queryClient));
  const outputs = useOutputs();
  const config = useQuery(configQuery(), queryClient);
  /** The two minutes of reading again are over. */
  const [waitedOut, setWaitedOut] = useState(false);
  const list = useInfiniteQuery(
    {
      ...filesQuery(userId),
      refetchInterval: (query) =>
        !waitedOut && !isRefusal(query.state.error) && isWorking(query.state.data)
          ? FILES_POLL_MS
          : false,
    },
    queryClient,
  );
  const refused = isRefusal(list.error);
  const data = refused ? undefined : list.data;
  const rows = data?.pages.flatMap((page) => page.items) ?? [];
  const working = isWorking(data);
  // The two minutes are those of a person who looks: a hidden tab asks nothing, so its time does not
  // count, and who comes back gets them anew.
  useEffect(() => {
    if (!working) {
      setWaitedOut(false);
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const watch = (seen: boolean) => {
      clearTimeout(timer);
      if (!seen) return;
      setWaitedOut(false);
      timer = setTimeout(() => setWaitedOut(true), FILES_POLL_FOR_MS);
    };
    watch(focusManager.isFocused());
    const stop = focusManager.subscribe(watch);
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [working]);
  // A file whose time ends while the page is open: the list is read again then, and the server says
  // what is left of it, a second after it. Later than that by this device's clock it is not waited
  // for again.
  const { refetch } = list;
  const ends = Math.min(
    ...rows
      .filter((file) => file.state === 'done')
      .map((file) => Date.parse(file.expiresAt))
      .filter((at) => at + 1_000 > Date.now()),
  );
  useEffect(() => {
    const wait = ends - Date.now() + 1_000;
    if (!Number.isFinite(wait) || wait > LONGEST_WAIT_MS) return;
    const timer = setTimeout(() => void refetch(), wait);
    return () => clearTimeout(timer);
  }, [ends, refetch]);

  /** The catalog key of the last failed download. */
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [attached, setAttached] = useState<readonly string[]>([]);
  const [attaching, setAttaching] = useState<FileRow | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const region = useRef<HTMLElement>(null);

  const types = attachTypes(config.data?.config.recordTypes ?? []);
  const mayAttach = features.includes('files.attachments') && types.length > 0;

  const download = async (id: string) => {
    if (!outputs || !cache.mine()) return;
    setProblem(null);
    setBusy(id);
    try {
      await outputs.download(id);
    } catch (error) {
      if (!cache.mine()) return;
      const failure = toDataError(error);
      const code = failure.issues?.[0]?.code ?? failure.code;
      if (code === 'FORBIDDEN' || code === 'NOT_FOUND') {
        setProblem('files.notAvailable');
        void list.refetch();
      } else if (code === 'print_stale') setProblem('files.stale');
      else if (['print_not_ready', 'print_unavailable', 'print_preview'].includes(code)) {
        setProblem(`error.${code}`);
        // Its time may have ended: the list says so.
        if (code === 'print_not_ready') void list.refetch();
      } else setProblem('files.downloadFailed');
    } finally {
      setBusy(null);
    }
  };

  /** Opens the dialog; without its code (no network, a newer build) the page says so and stays. */
  const attach = async (file: FileRow) => {
    setProblem(null);
    try {
      AttachDialog ??= (await import('./AttachDialog.tsx')).default;
      setAttaching(file);
    } catch {
      setProblem('common:serviceUnavailable');
    }
  };

  const retry = () => void (list.isFetchNextPageError ? list.fetchNextPage() : list.refetch());

  const columns = ['title', 'kind', 'state', 'asked', 'keptUntil', 'size', 'actions'] as const;
  const name = (column: (typeof columns)[number]) => t(`files.columns.${column}`);

  return (
    <section className="flex flex-col gap-4" aria-labelledby="files-title">
      <div className="flex flex-col gap-1">
        <h1 id="files-title" className="text-[26px] leading-8 font-bold">
          {t('myFiles')}
        </h1>
        <p className="text-sm text-muted-foreground">{t('files.intro')}</p>
      </div>
      {/* The regions stay in the page, so a reader hears what is put into them. */}
      <p role="alert" className="text-sm text-destructive empty:hidden">
        {problem === null ? null : t(problem)}
      </p>
      <p role="status" className="sr-only">
        {attached.length > 0 ? t('files.attached') : null}
      </p>
      {list.isError ? (
        <div className="flex flex-col items-start gap-2">
          <p role="alert" className="text-sm text-destructive">
            {t('files.loadFailed')}
          </p>
          <Button type="button" variant="outline" className={TOUCH} onClick={retry}>
            {t('files.tryAgain')}
          </Button>
        </div>
      ) : null}
      {!list.data && !list.isError ? (
        <div role="status" data-slot="files-loading" className="flex flex-col gap-2">
          <span className="sr-only">{t('files.loading')}</span>
          {[0, 1, 2].map((n) => (
            <Skeleton key={n} className="h-12 w-full rounded-xl" />
          ))}
        </div>
      ) : null}
      {data && rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('files.empty')}</p>
      ) : null}
      {rows.length > 0 ? (
        <section
          ref={region}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region is reached by keyboard
          tabIndex={0}
          aria-labelledby="files-caption"
          className="overflow-x-auto rounded-xl border bg-card outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 max-sm:border-0 max-sm:bg-transparent"
        >
          {/* biome-ignore lint/a11y/noRedundantRoles: the rows are cards on the phone, and a table drawn with `display: block` loses the role */}
          <table role="table" className="w-full max-sm:block">
            <caption id="files-caption" className="sr-only">
              {t('files.caption')}
            </caption>
            <TableHeader role="rowgroup" className="bg-background max-sm:sr-only">
              <TableRow role="row">
                {columns.map((column) => (
                  <TableHead
                    key={column}
                    role="columnheader"
                    className={column === 'actions' ? `${HEAD} text-end` : HEAD}
                  >
                    {name(column)}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody role="rowgroup" className="max-sm:flex max-sm:flex-col max-sm:gap-3">
              {rows.map((file) => {
                const isAttached = file.attached || attached.includes(file.id);
                const title = file.title || t('files.untitled');
                return (
                  <TableRow
                    role="row"
                    key={file.id}
                    data-output={file.id}
                    className="max-sm:block max-sm:rounded-xl max-sm:border! max-sm:bg-card max-sm:p-4"
                  >
                    <th
                      // biome-ignore lint/a11y/noRedundantRoles: lost under `display: block`
                      role="rowheader"
                      scope="row"
                      className="px-3 py-2 text-start text-sm font-bold break-words max-sm:block max-sm:px-0"
                    >
                      {title}
                    </th>
                    <TableCell role="cell" className={CELL}>
                      <PhoneName text={name('kind')} />
                      <span>
                        {t('files.kindLine', {
                          kind: t(`files.kind.${file.source}`),
                          format: t(`files.format.${file.format}`),
                        })}
                      </span>
                    </TableCell>
                    <TableCell role="cell" className={CELL}>
                      <PhoneName text={name('state')} />
                      <span className="flex flex-col items-start gap-1 max-sm:items-end">
                        {/* The time of an attached file ends here only: it stays with the record. */}
                        {isAttached && file.state === 'expired' ? null : (
                          <Badge variant="secondary" className="font-semibold">
                            {t(`state.${file.state}`)}
                          </Badge>
                        )}
                        {isAttached ? (
                          <Badge variant="outline" className="font-semibold">
                            {t('files.attached')}
                          </Badge>
                        ) : null}
                        {file.state === 'failed' ? (
                          <span className="text-xs whitespace-normal">
                            {t(failureKey(file, (key) => i18n.exists(key)))}
                          </span>
                        ) : null}
                      </span>
                    </TableCell>
                    <TableCell role="cell" className={CELL}>
                      <PhoneName text={name('asked')} />
                      <span>{when(file.createdAt, i18n.language)}</span>
                    </TableCell>
                    <TableCell role="cell" className={CELL}>
                      <PhoneName text={name('keptUntil')} />
                      <span>
                        {isAttached ? t('files.withRecord') : when(file.expiresAt, i18n.language)}
                      </span>
                    </TableCell>
                    <TableCell role="cell" className={`${CELL} tabular-nums`}>
                      <PhoneName text={name('size')} />
                      <span>{file.size === null ? '' : sizeText(file.size, i18n.language)}</span>
                    </TableCell>
                    <TableCell
                      role="cell"
                      className="px-3 py-2 max-sm:block max-sm:px-0 max-sm:whitespace-normal"
                    >
                      {file.state === 'done' ? (
                        <div className="flex flex-wrap justify-end gap-2 max-sm:justify-start">
                          {outputs ? (
                            <Button
                              type="button"
                              variant="outline"
                              className={TOUCH}
                              disabled={busy === file.id}
                              aria-label={t('files.downloadNamed', { title })}
                              onClick={() => void download(file.id)}
                            >
                              {t('files.download')}
                            </Button>
                          ) : null}
                          {mayAttach && file.source === 'print' && !isAttached ? (
                            <Button
                              type="button"
                              variant="outline"
                              className={TOUCH}
                              aria-label={t('files.attachNamed', { title })}
                              onClick={(event: MouseEvent<HTMLButtonElement>) => {
                                opener.current = event.currentTarget;
                                void attach(file);
                              }}
                            >
                              {t('attach')}
                            </Button>
                          ) : null}
                        </div>
                      ) : null}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </table>
        </section>
      ) : null}
      {data && list.hasNextPage ? (
        <div>
          <Button
            type="button"
            variant="outline"
            className={TOUCH}
            disabled={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
          >
            {t('files.more')}
          </Button>
        </div>
      ) : null}
      {attaching && AttachDialog ? (
        <AttachDialog
          outputId={attaching.id}
          types={types}
          onAttached={() => {
            setAttached((ids) => [...ids, attaching.id]);
            // Closed while it was sent, another file's dialog may stand open by now.
            setAttaching((now) => (now?.id === attaching.id ? null : now));
            void list.refetch();
          }}
          onChanged={() => void list.refetch()}
          onClose={() => setAttaching(null)}
          onReturnFocus={() => {
            // The button is gone once the file is attached: the list takes the focus then.
            const button = opener.current;
            (button?.isConnected ? button : region.current)?.focus();
          }}
        />
      ) : null}
    </section>
  );
}
