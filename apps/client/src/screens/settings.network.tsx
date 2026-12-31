// `/settings/network`: the list of networks from which the people of the workspace may work
// (QU02.9; autobuild/steps/TUI02S13.md). Only for a user who holds `manageMembers`. The server
// decides everything: what may be saved, and whether an address lies in a range; the page only
// shows its answer. Three situations: the plan has the key (the list can be changed); it does not
// but a list is stored (it can be read and removed); a support session (it can be removed, with a
// reason). A list is warned about before it begins to apply. Data comes only from
// `api.signin.networkGet` and `networkSet`.
import { useTranslation } from '@erp/i18n';
import { ownCache } from '@erp/runtime';
import {
  Alert,
  AlertDescription,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Textarea,
} from '@erp/ui';
import { type QueryClient, queryOptions, useMutation, useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { XIcon } from 'lucide-react';
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { api, errorCode, meQuery, queryClient, signOut } from '../api';
import { chunkPending, type PageMe } from '../page-chunk';
import { loadFresh } from '../page-data';
import { NotFound } from '../views/not-found';
import { PageFrame, type PageState } from '../views/settings/parts/PageFrame';
import { issuesOf } from '../views/settings/parts/problem';
import { useReturnFocus } from '../views/settings/parts/return-focus';

/** The page follows the right of the members page: it also opens for a list kept without the key. */
export const entry = 'members';

export const Pending = chunkPending('access', 'network.loading');

const KEY = ['network', 'list'] as const;

const listQuery = () => queryOptions({ queryKey: KEY, queryFn: () => api.signin.networkGet() });

type List = Awaited<ReturnType<typeof api.signin.networkGet>>;

export async function loadData(me: PageMe, client: QueryClient): Promise<void> {
  if (me.grants.manageMembers !== true) return;
  await loadFresh(KEY, () => client.prefetchQuery(listQuery()));
}

export default function NetworkPage() {
  const { t } = useTranslation('access');
  const me = useQuery(meQuery(), queryClient);
  const allowed = me.data?.grants.manageMembers === true;
  const list = useQuery(
    {
      ...listQuery(),
      enabled: allowed,
      refetchOnMount: false,
      refetchOnReconnect: false,
      retryOnMount: false,
    },
    queryClient,
  );

  if (!me.data) return null;
  // Without the key and without a list the workspace has no such page; nor has a person who lost the
  // right since `me` was read.
  const code = errorCode(list.error);
  if (!allowed || code === 'NOT_FOUND' || code === 'FORBIDDEN') return <NotFound />;

  const state: PageState = list.data
    ? { kind: 'ready' }
    : list.isError
      ? { kind: 'error', text: t('network.loadFailed'), onRetry: () => void list.refetch() }
      : { kind: 'loading' };
  return (
    <PageFrame title={t('network.title')} help={t('network.help')} state={state}>
      {list.data ? (
        <Networks
          initial={list.data}
          support={me.data.support !== null}
          reread={() => list.refetch()}
        />
      ) : null}
    </PageFrame>
  );
}

type Row = { id: number; text: string };

/** What a refusal says that stands above the buttons; a row's and the reason's stand beside them. */
type Problem =
  | 'too_many_ranges'
  | 'would_lock_out'
  | 'editing_locked'
  | 'conflict'
  | 'signIn'
  | 'forbidden'
  | 'readOnly'
  | 'loadFailed'
  | 'failed';

interface Refusal {
  problem?: Problem;
  rows: ReadonlySet<number>;
  reason?: 'required' | 'too_long';
}

const NOTHING: Refusal = { rows: new Set() };

/** `sent`: the ids of the rows that were sent, in order; a refusal counts by their place. */
function refusalOf(error: unknown, sent: readonly number[]): Refusal {
  const code = errorCode(error);
  const rows = new Set<number>();
  if (code === 'CONFLICT') return { problem: 'conflict', rows };
  if (code === 'SIGNIN_REQUIRED') return { problem: 'signIn', rows };
  if (code === 'FORBIDDEN') return { problem: 'forbidden', rows };
  if (code === 'TENANT_READ_ONLY' || code === 'TENANT_LOCKED') return { problem: 'readOnly', rows };
  const refusal: Refusal = { rows };
  for (const issue of issuesOf(error)) {
    const at = /^cidrs\.(\d+)$/.exec(issue.path);
    const row = at ? sent[Number(at[1])] : undefined;
    if (issue.code === 'invalid_cidr' && row !== undefined) rows.add(row);
    else if (
      issue.path === 'cidrs' &&
      (issue.code === 'too_many_ranges' ||
        issue.code === 'would_lock_out' ||
        issue.code === 'editing_locked')
    ) {
      refusal.problem = issue.code;
    } else if (
      issue.path === 'reason' &&
      (issue.code === 'required' || issue.code === 'too_long')
    ) {
      refusal.reason = issue.code;
    }
  }
  if (!refusal.problem && !refusal.reason && rows.size === 0) refusal.problem = 'failed';
  return refusal;
}

type Question = 'apply' | 'empty' | 'discard';

function Networks({
  initial,
  support,
  reread,
}: {
  initial: List;
  support: boolean;
  reread: () => Promise<{ data: List | undefined; error: unknown }>;
}) {
  const { t } = useTranslation(['access', 'common', 'auth']);
  const router = useRouter();
  const nextId = useRef(0);
  const rowsOf = (cidrs: readonly string[]): Row[] =>
    cidrs.map((text) => ({ id: nextId.current++, text }));

  /** The list as the server holds it, as far as this page knows. */
  const [base, setBase] = useState(initial);
  const [rows, setRows] = useState<Row[]>(() => rowsOf(initial.cidrs));
  const [reason, setReason] = useState('');
  const [refusal, setRefusal] = useState<Refusal>(NOTHING);
  const [done, setDone] = useState<'saved' | 'removed' | 'reloaded' | null>(null);
  /** What was asked last; it stays the text of the dialog while that closes. */
  const [question, setQuestion] = useState<Question>('apply');
  const [asking, setAsking] = useState(false);
  const ask = (next: Question) => {
    setQuestion(next);
    setAsking(true);
  };
  const returnFocus = useReturnFocus();

  const inputs = useRef(new Map<number, HTMLInputElement>());
  const addButton = useRef<HTMLButtonElement>(null);
  /** The row (or, with `null`, the "Add a range" button) that takes the focus after a change. */
  const [focusOn, setFocusOn] = useState<{ row: number | null } | null>(null);
  useEffect(() => {
    if (!focusOn) return;
    if (focusOn.row === null) addButton.current?.focus();
    else inputs.current.get(focusOn.row)?.focus();
    setFocusOn(null);
  }, [focusOn]);

  const card = useRef<HTMLDivElement>(null);
  // The button that was pressed may be gone with the answer, and the focus with it: it goes on here.
  useEffect(() => {
    if (done && document.activeElement === document.body) card.current?.focus();
  }, [done]);

  const mode = support ? 'support' : base.editable ? 'edit' : 'kept';
  const filled = rows.map((r) => ({ id: r.id, text: r.text.trim() })).filter((r) => r.text !== '');
  const changed = filled.map((r) => r.text).join('\n') !== base.cidrs.join('\n');

  const save = useMutation({
    mutationFn: ({ cidrs, version }: { cidrs: string[]; version: number; sent: number[] }) =>
      api.signin.networkSet({
        cidrs,
        // Absent means "no list yet".
        ...(base.active ? { version } : {}),
        ...(support ? { reason } : {}),
      }),
    // An answer that comes after somebody else signed in is not theirs.
    onMutate: () => ownCache(queryClient),
    onSuccess: (result, _sent, cache) => {
      const next = { ...base, ...result, active: result.cidrs.length > 0 };
      setBase(next);
      setRows(rowsOf(result.cidrs));
      setReason('');
      setDone(result.cidrs.length > 0 ? 'saved' : 'removed');
      cache.setQueryData(KEY, next);
    },
    onError: async (error, input) => {
      const found = refusalOf(error, input.sent);
      // Read again first: for whoever lost the right meanwhile the page is not found (above).
      if (found.problem === 'forbidden') await reread();
      setRefusal(found);
      // The key went off meanwhile: the page is read again, and what was typed stays to be seen.
      if (found.problem === 'editing_locked') {
        const read = await reread();
        if (read.data) setBase(read.data);
      }
    },
  });

  const send = (values: readonly { id: number; text: string }[]) => {
    setRefusal(NOTHING);
    setDone(null);
    save.mutate({
      cidrs: values.map((v) => v.text),
      version: base.version,
      sent: values.map((v) => v.id),
    });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (save.isPending) return;
    // What the last press was answered with is over.
    setRefusal(NOTHING);
    setDone(null);
    if (mode !== 'edit') return ask('empty');
    if (filled.length === 0) {
      if (base.active) return ask('empty');
      return send(filled);
    }
    if (base.address === null) return;
    const sent = new Set(filled.map((r) => r.text));
    // Warning first: the list begins to apply, or a network is no longer in it.
    if (!base.active || base.cidrs.some((range) => !sent.has(range))) return ask('apply');
    send(filled);
  };

  const reload = async () => {
    const read = await reread();
    if (!read.data || read.error) {
      // A list that is gone without the key makes the whole page "not found" (above).
      return setRefusal({ problem: 'loadFailed', rows: new Set() });
    }
    setBase(read.data);
    setRows(rowsOf(read.data.cidrs));
    setRefusal(NOTHING);
    setDone('reloaded');
  };

  const confirm = () => {
    setAsking(false);
    if (question === 'discard') void reload();
    else if (question === 'empty') send([]);
    else send(filled);
  };

  const addRow = (text = '') => {
    const id = nextId.current++;
    setRows((now) => [...now, { id, text }]);
    setFocusOn({ row: id });
    setDone(null);
  };

  const addAddress = () => {
    if (base.address === null) return;
    const range = `${base.address}/${base.address.includes(':') ? 128 : 32}`;
    const there = rows.find((r) => r.text.trim() === range);
    if (there) return setFocusOn({ row: there.id });
    const free = rows.find((r) => r.text.trim() === '');
    if (!free) return addRow(range);
    setRows((now) => now.map((r) => (r.id === free.id ? { ...r, text: range } : r)));
    setFocusOn({ row: free.id });
    setDone(null);
  };

  const remove = (id: number) => {
    const at = rows.findIndex((r) => r.id === id);
    const rest = rows.filter((r) => r.id !== id);
    setRows(rest);
    // The row that took its place, else the one before it, else the way to add one.
    setFocusOn({ row: (rest[at] ?? rest[at - 1])?.id ?? null });
    setDone(null);
  };

  const onRowKey = (event: KeyboardEvent, at: number) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const next = rows[at + 1];
    if (next) setFocusOn({ row: next.id });
    else addRow();
  };

  const edit = (id: number, text: string) => {
    setRows((now) => now.map((r) => (r.id === id ? { ...r, text } : r)));
    setRefusal((now) => {
      if (!now.rows.has(id)) return now;
      const left = new Set(now.rows);
      left.delete(id);
      return { ...now, rows: left };
    });
    setDone(null);
  };

  const signInAgain = async () => {
    if (await signOut()) await router.navigate({ to: '/login' });
  };

  const addressUnknown = base.address === null && filled.length > 0;
  const problemText = (problem: Problem) => {
    if (problem === 'signIn') return t('network.problem.signIn');
    if (problem === 'would_lock_out' && base.address === null) return t('network.noAddress');
    return t(`network.problem.${problem}`, { address: base.address ?? '' });
  };

  const addressLine = (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-4">
      <p className="min-w-0 text-sm wrap-anywhere">
        {base.address === null ? (
          t('network.noAddress')
        ) : (
          <>
            {t('network.address')}{' '}
            <bdi data-slot="network-address" className="font-semibold">
              {base.address}
            </bdi>
          </>
        )}
      </p>
      {mode === 'edit' && base.address !== null ? (
        <Button type="button" variant="outline" onClick={addAddress}>
          {t('network.addMine')}
        </Button>
      ) : null}
    </div>
  );

  const storedList = base.active ? (
    <ul aria-label={t('network.ranges')} className="flex flex-col gap-1 text-sm">
      {base.cidrs.map((range) => (
        <li key={range}>
          <bdi className="wrap-anywhere">{range}</bdi>
        </li>
      ))}
    </ul>
  ) : null;

  const submitButton = (label: string, disabled = false) => (
    <Button
      type="submit"
      aria-disabled={save.isPending || undefined}
      className="aria-disabled:opacity-50"
      disabled={disabled}
    >
      {save.isPending ? t('network.saving') : label}
    </Button>
  );

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6">
      {addressLine}

      <div
        ref={card}
        tabIndex={-1}
        className="flex flex-col gap-4 rounded-lg border bg-card p-4 outline-none"
      >
        {base.active ? null : <p className="text-sm">{t('network.anywhere')}</p>}

        {mode === 'edit' ? (
          <>
            {rows.length > 0 ? (
              <ul aria-label={t('network.ranges')} className="flex flex-col gap-3">
                {rows.map((row, at) => {
                  const bad = refusal.rows.has(row.id);
                  const id = `network-range-${row.id}`;
                  return (
                    <li key={row.id} className="flex flex-col gap-1">
                      <Label htmlFor={id}>{t('network.range', { n: at + 1 })}</Label>
                      <div className="flex items-center gap-2">
                        <Input
                          id={id}
                          ref={(node) => {
                            if (node) inputs.current.set(row.id, node);
                            else inputs.current.delete(row.id);
                          }}
                          dir="ltr"
                          className="h-9 min-w-0 flex-1"
                          autoComplete="off"
                          spellCheck={false}
                          readOnly={save.isPending}
                          value={row.text}
                          aria-invalid={bad || undefined}
                          aria-describedby={bad ? `${id}-error network-hint` : 'network-hint'}
                          onChange={(event) => edit(row.id, event.target.value)}
                          onKeyDown={(event) => onRowKey(event, at)}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          aria-label={t('network.remove', { n: at + 1 })}
                          onClick={() => remove(row.id)}
                        >
                          <XIcon aria-hidden />
                        </Button>
                      </div>
                      {bad ? (
                        <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
                          {t('network.problem.invalid_cidr')}
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : null}
            <p id="network-hint" className="text-sm text-muted-foreground">
              {t('network.hint')}
            </p>
            <div>
              <Button ref={addButton} type="button" variant="outline" onClick={() => addRow()}>
                {t('network.add')}
              </Button>
            </div>
          </>
        ) : (
          <>
            {storedList}
            {mode === 'kept' && base.active ? <p className="text-sm">{t('network.kept')}</p> : null}
            {mode === 'kept' && refusal.problem === 'editing_locked' && filled.length > 0 ? (
              <div data-slot="network-typed" className="flex flex-col gap-1 text-sm">
                <p className="text-muted-foreground">{t('network.typed')}</p>
                <ul>
                  {filled.map((r) => (
                    <li key={r.id}>
                      <bdi className="wrap-anywhere">{r.text}</bdi>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {mode === 'support' && base.active ? (
              <div className="flex flex-col gap-1">
                <Label htmlFor="network-reason">{t('network.reason')}</Label>
                <Textarea
                  id="network-reason"
                  aria-required
                  readOnly={save.isPending}
                  value={reason}
                  aria-invalid={refusal.reason !== undefined || undefined}
                  aria-describedby={
                    refusal.reason
                      ? 'network-reason-error network-reason-hint'
                      : 'network-reason-hint'
                  }
                  onChange={(event) => setReason(event.target.value)}
                />
                <p id="network-reason-hint" className="text-sm text-muted-foreground">
                  {t('network.reasonHint')}
                </p>
                {refusal.reason ? (
                  <p id="network-reason-error" role="alert" className="text-sm text-destructive">
                    {t(`network.problem.reason_${refusal.reason}`)}
                  </p>
                ) : null}
              </div>
            ) : null}
          </>
        )}

        {refusal.problem ? (
          <Alert variant="destructive" data-slot="network-problem">
            <AlertDescription>
              <p>{problemText(refusal.problem)}</p>
              {refusal.problem === 'conflict' ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => (changed ? ask('discard') : void reload())}
                >
                  {t('network.load')}
                </Button>
              ) : null}
              {refusal.problem === 'signIn' ? (
                <Button type="button" variant="outline" onClick={() => void signInAgain()}>
                  {t('network.signInAgain')}
                </Button>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : null}

        <p role="status" className="text-sm">
          {done ? t(`network.done.${done}`) : null}
        </p>

        {mode === 'edit' ? (
          <div className="flex flex-col items-end gap-1">
            {addressUnknown ? (
              <p className="text-sm text-muted-foreground">{t('network.noAddressSave')}</p>
            ) : null}
            {submitButton(t('common:save'), addressUnknown)}
          </div>
        ) : base.active ? (
          <div className="flex justify-end">{submitButton(t('network.removeList'))}</div>
        ) : null}
      </div>

      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent
          closeLabel={t('common:close')}
          className="max-h-[calc(100dvh-2rem)] grid-cols-1 overflow-y-auto bg-card"
          onOpenAutoFocus={returnFocus.onOpenAutoFocus}
          onCloseAutoFocus={returnFocus.onCloseAutoFocus}
        >
          <DialogHeader>
            <DialogTitle>{t(`network.ask.${question}.title`)}</DialogTitle>
            <DialogDescription>
              {t(`network.ask.${question}.text`)}
              {question === 'empty' && mode === 'kept' ? ` ${t('network.ask.noNewList')}` : null}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAsking(false)}>
              {t('common:cancel')}
            </Button>
            <Button type="button" onClick={confirm}>
              {t(`network.ask.${question}.confirm`)}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  );
}
