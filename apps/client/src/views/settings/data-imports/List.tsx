// The person's own imports, last touched first (Q40.720): start one, open it, rename it, close it or
// delete it. Closing and deleting ask first, and the server refuses both while something is at work.
import { TABLE_HEAD_CLASS } from '@erp/blocks';
import { useTranslation } from '@erp/i18n';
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
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { errorCode, queryClient } from '../../../api';
import type { OwnWork } from '../../../own-api';
import { usePhone } from '../parts/controls';
import { FormDrawer } from '../parts/FormDrawer';
import { PageFrame, type PageState } from '../parts/PageFrame';
import { issuesOf } from '../parts/problem';
import { useReturnFocus } from '../parts/return-focus';
import {
  chosen,
  type OptionField,
  OptionFields,
  type OptionValues,
  useStartValues,
} from './Options';
import { FRESH_MS, LIST_KEY, type Listed, listQuery, openQuery, PAGE, projectKey } from './queries';
import { dayWords, kindWords, runWords } from './Runs';
import { refusalFrom, said } from './refusals';

type Action = 'rename' | 'close' | 'remove';
const LINK_CLASS =
  'rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50';
const NAME_MAX = 100;

/** As the server judges a name: 1 to 100 characters without the spaces around it, no control one. */
export const isName = (name: string): boolean => {
  const { length } = [...name.trim()];
  return length >= 1 && length <= NAME_MAX && !/\p{Cc}/u.test(name.trim());
};

const openSearch = (id: string) => ({ project: id }) as never;

function NameField({
  value,
  isWrong,
  onChange,
}: {
  value: string;
  /** Said once a name was refused, not while the person types the first one. */
  isWrong: boolean;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation('dataImports');
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{t('name')}</Label>
      <Input
        id={id}
        name="import-name"
        autoComplete="off"
        value={value}
        aria-invalid={isWrong || undefined}
        aria-describedby={`${id}-hint`}
        onChange={(event) => onChange(event.target.value)}
      />
      <p
        id={`${id}-hint`}
        className={isWrong ? 'text-[13px] text-destructive' : 'text-[13px] text-muted-foreground'}
      >
        {t(isWrong ? 'nameInvalid' : 'nameHint')}
      </p>
    </div>
  );
}

/** Renames, closes or deletes one import, after its question. */
function ActionDialog({
  open,
  action,
  project,
  work,
  onClose,
  onDone,
}: {
  open: boolean;
  action: Action;
  project: Listed;
  work: OwnWork;
  onClose: () => void;
  onDone: (action: Action, name: string) => void;
}) {
  const { t } = useTranslation(['dataImports', 'common', 'billing', 'limits']);
  const [name, setName] = useState(project.name);
  const [isWrong, setIsWrong] = useState(false);
  const focus = useReturnFocus();
  const isDone = useRef(false);
  const { projects } = work.api.intake;
  const change = useMutation(
    {
      mutationFn: async () => {
        const projectId = project.id;
        if (action === 'remove') await projects.remove({ projectId });
        else if (action === 'close') await projects.update({ projectId, state: 'closed' });
        else await projects.update({ projectId, name: name.trim() });
      },
      onSettled: async () => {
        await Promise.all([
          work.cache.invalidateQueries({ queryKey: LIST_KEY }),
          work.cache.invalidateQueries({ queryKey: projectKey(project.id), exact: true }),
        ]);
      },
      onSuccess: () => {
        isDone.current = true;
        onDone(action, action === 'rename' ? name.trim() : project.name);
      },
    },
    queryClient,
  );
  const blocked = action === 'rename' ? null : project.activeRun;
  const close = () => {
    if (!change.isPending) onClose();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    // A dialog stands in the tree of the drawer it was opened from.
    event.stopPropagation();
    if (change.isPending) return;
    if (action === 'rename') {
      setIsWrong(!isName(name));
      if (!isName(name)) return;
      if (name.trim() === project.name) return onClose();
    }
    change.mutate();
  };
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : close())}>
      <DialogContent
        closeLabel={t('common:close')}
        className="bg-card"
        onOpenAutoFocus={focus.onOpenAutoFocus}
        onCloseAutoFocus={(event) => {
          // The page says what was done, and takes the focus there.
          if (isDone.current) event.preventDefault();
          else focus.onCloseAutoFocus(event);
        }}
      >
        <form noValidate onSubmit={submit} className="flex min-w-0 flex-col gap-4">
          <DialogHeader className="px-6 sm:ps-0">
            <DialogTitle className="leading-snug wrap-anywhere">
              {t(`ask.${action}.title`, { name: project.name })}
            </DialogTitle>
            <DialogDescription>
              {blocked
                ? t(`ask.atWork.${action}`, { what: kindWords(blocked, t) })
                : t(`ask.${action}.text`)}
            </DialogDescription>
          </DialogHeader>
          {action === 'rename' ? (
            <NameField value={name} isWrong={isWrong} onChange={setName} />
          ) : null}
          {change.error && errorCode(change.error) !== 'UNAUTHENTICATED' ? (
            <Alert variant="destructive">
              <AlertDescription>{said(refusalFrom(change.error), t)}</AlertDescription>
            </Alert>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              aria-disabled={change.isPending || undefined}
              className="aria-disabled:opacity-50"
              onClick={close}
            >
              {t('common:cancel')}
            </Button>
            {blocked ? (
              <Button asChild>
                <Link to={PAGE} search={openSearch(project.id)}>
                  {t('openIt')}
                </Link>
              </Button>
            ) : (
              <Button
                type="submit"
                variant={action === 'remove' ? 'destructive' : 'default'}
                aria-disabled={change.isPending || undefined}
                className="aria-disabled:opacity-50"
              >
                {t(`ask.${action}.do`)}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The person's own open imports, to close one of them when the workspace has no room for another. */
function OpenOnes({ work, onAsk }: { work: OwnWork; onAsk: (project: Listed) => void }) {
  const { t } = useTranslation(['dataImports', 'common']);
  const titleId = useId();
  const box = useRef<HTMLElement>(null);
  const open = useQuery(openQuery(work), queryClient);
  const count = open.data?.length;
  // Into view as it appears: below the fields it may stand outside what is seen of the drawer.
  useEffect(() => box.current?.focus(), []);
  // One that was closed took the focus with it.
  useEffect(() => {
    const at = document.activeElement;
    if (count !== undefined && (at === null || at === document.body)) box.current?.focus();
  }, [count]);
  return (
    <section
      ref={box}
      tabIndex={-1}
      aria-labelledby={titleId}
      data-slot="open-imports"
      className="flex flex-col gap-2 outline-none"
    >
      <h3 id={titleId} className="text-sm font-bold">
        {t('tooMany.title')}
      </h3>
      {open.data ? (
        <>
          <p className="text-[13px] text-muted-foreground">
            {t(open.data.length === 0 ? 'tooMany.none' : 'tooMany.text')}
          </p>
          <ul className="flex flex-col divide-y rounded-lg border empty:hidden">
            {open.data.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="min-w-0 text-sm wrap-anywhere">{p.name}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-label={`${t('close')}: ${p.name}`}
                  onClick={() => onAsk(p)}
                >
                  {t('close')}
                </Button>
              </li>
            ))}
          </ul>
        </>
      ) : open.isError ? (
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm text-destructive">{t('tooMany.failed')}</p>
          <Button type="button" size="sm" variant="outline" onClick={() => void open.refetch()}>
            {t('common:tryAgain')}
          </Button>
        </div>
      ) : (
        <p role="status" className="text-sm text-muted-foreground">
          {t('tooMany.loading')}
        </p>
      )}
    </section>
  );
}

/** "Start a new import": its name and its options; then its first step opens. */
function NewImport({
  open,
  work,
  onClose,
  onAsk,
}: {
  open: boolean;
  work: OwnWork;
  onClose: () => void;
  onAsk: (project: Listed) => void;
}) {
  const { t } = useTranslation(['dataImports', 'billing', 'limits']);
  const navigate = useNavigate();
  const start = useStartValues();
  const [name, setName] = useState('');
  const [isWrong, setIsWrong] = useState(false);
  /** What the person chose; everything else follows the values of the start. */
  const [touched, setTouched] = useState<Partial<OptionValues>>({});
  const values = { ...start.values, ...touched };
  const create = useMutation(
    {
      mutationFn: () =>
        work.api.intake.projects.create({ name: name.trim(), options: chosen(values) }),
      onSuccess: () => {
        void work.cache.invalidateQueries({ queryKey: LIST_KEY });
      },
    },
    queryClient,
  );
  // Given with the call, so it is dropped when the person has left the list before the answer came.
  const opens = ({ projectId }: { projectId: string }) => {
    void navigate({ to: PAGE, search: { project: projectId, step: 'files' } as never });
  };
  const zoneFrom = start.hasCompany ? 'settings.fromCompany' : 'settings.fromBrowser';
  const isFull = issuesOf(create.error)[0]?.code === 'too_many_projects';
  const isOther = errorCode(create.error) === 'UNAUTHENTICATED';
  return (
    <FormDrawer
      open={open}
      title={t('new.title')}
      description={t('new.text')}
      dirty={(name !== '' || Object.keys(touched).length > 0) && !create.isSuccess}
      saving={create.isPending}
      saveLabel={t('new.do')}
      problem={create.error && !isOther ? said(refusalFrom(create.error), t) : undefined}
      onSubmit={() => {
        setIsWrong(!isName(name));
        if (isName(name)) create.mutate(undefined, { onSuccess: opens });
      }}
      onClose={onClose}
    >
      <NameField value={name} isWrong={isWrong} onChange={setName} />
      <OptionFields
        values={values}
        zoneHint={t(values.zone === start.values.zone ? zoneFrom : 'settings.zoneHint')}
        onChange={(field: OptionField, value) => setTouched((v) => ({ ...v, [field]: value }))}
      />
      {isFull ? <OpenOnes work={work} onAsk={onAsk} /> : null}
    </FormDrawer>
  );
}

export function List({ work }: { work: OwnWork }) {
  const { t, i18n } = useTranslation('dataImports');
  const listing = useInfiniteQuery(
    { ...listQuery(), staleTime: FRESH_MS, retryOnMount: false },
    queryClient,
  );
  const projects = listing.data?.pages.flatMap((p) => p.projects);
  const phone = usePhone();
  const [moreFailed, setMoreFailed] = useState(false);
  // Both are kept after closing, so that each keeps its words while it goes; `n` starts it anew.
  const [drawer, setDrawer] = useState({ n: 0, open: false });
  const [asked, setAsked] = useState<{
    n: number;
    open: boolean;
    action: Action;
    project: Listed;
  }>();
  const [notice, setNotice] = useState<string | null>(null);
  const noticeBox = useRef<HTMLParagraphElement>(null);
  const isAsking = asked?.open === true;

  useEffect(() => {
    // An open dialog keeps the focus; the page takes it once that is gone.
    if (notice !== null && !isAsking && !drawer.open) noticeBox.current?.focus();
  }, [notice, isAsking, drawer.open]);

  const ask = (action: Action, project: Listed) => {
    setNotice(null);
    setAsked((a) => ({ n: (a?.n ?? 0) + 1, open: true, action, project }));
  };
  const closeAsked = () => setAsked((a) => (a ? { ...a, open: false } : a));
  const start = (
    <Button
      type="button"
      onClick={() => {
        setNotice(null);
        setDrawer(({ n }) => ({ n: n + 1, open: true }));
      }}
    >
      {t('start')}
    </Button>
  );
  const isEmpty = projects?.length === 0;
  const state: PageState = projects
    ? isEmpty
      ? { kind: 'empty', text: t('empty'), action: start }
      : { kind: 'ready' }
    : listing.isError
      ? { kind: 'error', text: t('loadFailed'), onRetry: () => void listing.refetch() }
      : { kind: 'loading' };

  const last = (p: Listed) => {
    const run = p.activeRun ?? p.lastRun;
    return run ? runWords(run, t) : t('nothingDone');
  };
  const link = (p: Listed) => (
    <Link to={PAGE} search={openSearch(p.id)} className={`${LINK_CLASS} font-bold wrap-anywhere`}>
      {p.name}
    </Link>
  );
  const badge = (p: Listed) => (
    <Badge variant={p.state === 'open' ? 'default' : 'outline'}>{t(`state.${p.state}`)}</Badge>
  );
  const actions = (p: Listed) => (
    <div className={phone ? 'flex flex-wrap gap-2' : 'flex gap-2'}>
      {(['rename', 'close', 'remove'] as const)
        .filter((action) => action !== 'close' || p.state === 'open')
        .map((action) => (
          <Button
            key={action}
            type="button"
            size="sm"
            variant="outline"
            aria-label={`${t(action)}: ${p.name}`}
            onClick={() => ask(action, p)}
          >
            {t(action)}
          </Button>
        ))}
    </div>
  );

  return (
    <div data-slot="data-imports">
      <PageFrame
        title={t('title')}
        help={t('help')}
        action={projects && !isEmpty ? start : undefined}
        state={state}
      >
        <div className="flex flex-col items-start gap-4">
          {listing.isRefetchError ? (
            <Alert variant="destructive">
              <AlertDescription>{t('refreshFailed')}</AlertDescription>
            </Alert>
          ) : null}
          {phone ? (
            <ul className="flex w-full flex-col gap-2.5">
              {projects?.map((p) => (
                <li
                  key={p.id}
                  data-import={p.id}
                  className="flex flex-col gap-2 rounded-xl border bg-card px-4 py-3.5 text-card-foreground"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="min-w-0 text-base">{link(p)}</span>
                    {badge(p)}
                  </div>
                  <p className="text-sm">{last(p)}</p>
                  <p className="text-[13px] text-muted-foreground">
                    {dayWords(p.touchedAt, i18n.language)}
                  </p>
                  {actions(p)}
                </li>
              ))}
            </ul>
          ) : (
            <div className="w-full overflow-hidden rounded-xl border bg-card text-card-foreground">
              <Table aria-label={t('title')}>
                <TableHeader>
                  <TableRow>
                    {(['name', 'state', 'last', 'day', 'actions'] as const).map((c) => (
                      <TableHead key={c} className={TABLE_HEAD_CLASS}>
                        {t(`columns.${c}`)}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {projects?.map((p) => (
                    <TableRow key={p.id} data-import={p.id}>
                      <th
                        scope="row"
                        className="min-w-40 px-3 py-2 text-start align-middle text-sm"
                      >
                        {link(p)}
                      </th>
                      <TableCell className="px-3">{badge(p)}</TableCell>
                      <TableCell className="min-w-36 px-3 whitespace-normal">{last(p)}</TableCell>
                      <TableCell className="px-3">{dayWords(p.touchedAt, i18n.language)}</TableCell>
                      <TableCell className="px-3">{actions(p)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          {listing.hasNextPage ? (
            <Button
              type="button"
              variant="outline"
              aria-disabled={listing.isFetchingNextPage || undefined}
              className="aria-disabled:opacity-50"
              onClick={() => {
                if (listing.isFetchingNextPage) return;
                setMoreFailed(false);
                void listing.fetchNextPage().then((r) => setMoreFailed(r.isFetchNextPageError));
              }}
            >
              {t('more')}
            </Button>
          ) : null}
          {moreFailed ? (
            <p role="alert" className="text-sm text-destructive">
              {t('moreFailed')}
            </p>
          ) : null}
        </div>
      </PageFrame>

      <p
        ref={noticeBox}
        role="status"
        tabIndex={-1}
        className="mt-4 max-w-[936px] text-sm outline-none wrap-anywhere"
      >
        {notice}
      </p>

      {drawer.n > 0 ? (
        <NewImport
          key={drawer.n}
          open={drawer.open}
          work={work}
          onClose={() => setDrawer(({ n }) => ({ n, open: false }))}
          onAsk={(project) => ask('close', project)}
        />
      ) : null}
      {asked ? (
        <ActionDialog
          key={`ask-${asked.n}`}
          open={asked.open}
          action={asked.action}
          project={asked.project}
          work={work}
          onClose={closeAsked}
          onDone={(action, name) => {
            closeAsked();
            setNotice(t(`done.${action}`, { name }));
          }}
        />
      ) : null}
    </div>
  );
}
