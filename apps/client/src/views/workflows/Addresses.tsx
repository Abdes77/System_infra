// The incoming addresses of one workflow (autobuild/archive/TUI04/steps/TUI04S13.md): a drawer over Settings,
// Workflows, named by `?addresses=<workflow id>`. It lists them, makes one, gives one a new secret
// and removes one. A secret lives only in the answer of the mutation that made it, which is kept no
// longer than the dialog that shows it (`SECRET_MUTATION`, `reset()`): never in a query, an address,
// a log or a toast.
//
// NOT FROM BLOCKS: module data and operations reach blocks with part 60, and a secret shown once
// must not pass through a block's cache.
import { newId } from '@erp/db/id';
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
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  toast,
} from '@erp/ui';
import { useReturnFocus } from '@erp/ui/page-parts';
import { issuesOf } from '@erp/ui/problem';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRouter, useRouterState } from '@tanstack/react-router';
import { useEffect, useId, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { api, errorCode, meQuery, queryClient } from '../../api';
import { type OwnWork, sameUser } from '../../own-api';
import { SECRET_MUTATION } from '../settings/connections';
import { CopyButton } from '../settings/email/common';
import { type PageState, PageStateView } from '../settings/parts/PageFrame';
import { type WorkflowProblem, workflowProblem } from './errors';
import { When } from './parts';
import { SecretDialog } from './SecretDialog';

type Hook = Awaited<ReturnType<typeof api.workflowHooks.list>>['items'][number];

/** The workflow whose addresses are asked for, as the list of the page names it. */
interface Workflow {
  id: string;
  key: string;
  name: string;
  triggerKind: string;
}

/** The address of the page with the drawer of `workflowId` open. */
export const addressesHref = (workflowId: string) =>
  `/settings/workflows?addresses=${encodeURIComponent(workflowId)}`;

/** A refused call, and where it is said: at an address, or at "New address". */
type Refused = { at: string; problem: WorkflowProblem };
const NEW = 'new';

const BUTTON = 'h-11 sm:h-9 aria-disabled:opacity-50';

function idTaken(error: unknown): boolean {
  return issuesOf(error).some((issue) => issue.code === 'id_taken');
}

/** Why something was refused, brought into sight; `held` when what was pressed is gone. */
function Refusal({ problem, held }: { problem: WorkflowProblem; held?: boolean }) {
  const { t } = useTranslation('workflows');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.scrollIntoView({ block: 'nearest' });
    if (held) box.current?.focus();
  }, [held]);
  return (
    <div ref={box} tabIndex={-1} data-slot="problem" className="scroll-mt-4 outline-none">
      <Alert variant="destructive">
        <AlertDescription>{t(`callErrors.${problem}`)}</AlertDescription>
      </Alert>
    </div>
  );
}

/** The buttons of an address. When they go and one had the focus, `lost` is told. */
function Actions({
  url,
  describedBy,
  busy,
  mayIssue,
  onRotate,
  onRemove,
  lost,
}: {
  url: string;
  describedBy: string;
  busy: boolean;
  mayIssue: boolean;
  onRotate: () => void;
  onRemove: () => void;
  lost: () => void;
}) {
  const { t } = useTranslation('workflows');
  const box = useRef<HTMLDivElement>(null);
  const tell = useRef(lost);
  tell.current = lost;
  useLayoutEffect(() => {
    const own = box.current;
    return () => {
      if (own?.contains(document.activeElement)) tell.current();
    };
  }, []);
  const button = (name: 'rotate' | 'remove', press: () => void) => (
    <Button
      type="button"
      variant="outline"
      data-action={name}
      className={BUTTON}
      aria-describedby={describedBy}
      aria-disabled={busy || undefined}
      onClick={() => {
        if (!busy) press();
      }}
    >
      {t(`addresses.${name}.action`)}
    </Button>
  );
  return (
    <div ref={box} className="flex flex-wrap items-center gap-2">
      <span className="max-sm:[&_button]:h-11">
        <CopyButton text={url} label={t('addresses.copyAddress')} />
      </span>
      {mayIssue ? button('rotate', onRotate) : null}
      {button('remove', onRemove)}
    </div>
  );
}

function Address({
  hook,
  busy,
  mayIssue,
  problem,
  onRotate,
  onRemove,
}: {
  hook: Hook;
  busy: boolean;
  /** Whether the person may have a new secret: who holds one starts the workflow as its role. */
  mayIssue: boolean;
  problem: WorkflowProblem | undefined;
  onRotate: () => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation('workflows');
  const url = useId();
  const card = useRef<HTMLLIElement>(null);
  const lostFocus = useRef(false);
  // After the rows have been put in their order: a removed one moves to the end.
  useEffect(() => {
    if (!lostFocus.current) return;
    lostFocus.current = false;
    card.current?.focus();
  });
  // The button that had the focus is gone although the others stay: the right to press it went.
  const focused = useRef<Element | null>(null);
  useLayoutEffect(() => {
    if (!focused.current || focused.current.isConnected) return;
    focused.current = null;
    if (document.activeElement === document.body) card.current?.focus();
  });
  return (
    <li
      ref={card}
      onFocus={(event) => {
        focused.current = event.target;
      }}
      onBlur={(event) => {
        // A browser may also say so when the button is taken away: then nothing else has the focus.
        if (event.relatedTarget) focused.current = null;
      }}
      tabIndex={-1}
      data-hook={hook.id}
      aria-labelledby={url}
      className="flex min-w-0 flex-col gap-2 rounded-xl border bg-card p-4 text-card-foreground"
    >
      <div className="flex items-start justify-between gap-3">
        <code id={url} dir="ltr" data-slot="url" className="min-w-0 text-sm break-all">
          {hook.url}
        </code>
        {hook.disabled ? <Badge variant="outline">{t('addresses.removedMark')}</Badge> : null}
      </div>
      <p className="m-0 text-[13px] text-muted-foreground">
        {t('addresses.made')} <When iso={hook.createdAt} />
      </p>
      {hook.rotatedAt ? (
        <p className="m-0 text-[13px] text-muted-foreground">
          {t('addresses.changed')} <When iso={hook.rotatedAt} />
        </p>
      ) : null}
      {hook.disabled ? null : (
        <Actions
          url={hook.url}
          describedBy={url}
          busy={busy}
          mayIssue={mayIssue}
          onRotate={onRotate}
          onRemove={onRemove}
          lost={() => {
            lostFocus.current = true;
          }}
        />
      )}
      {problem ? <Refusal problem={problem} /> : null}
    </li>
  );
}

type Asked = { what: 'rotate' | 'remove'; id: string };

function Question({
  asked,
  url,
  onClose,
  onConfirm,
}: {
  asked: Asked;
  url: string;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation(['workflows', 'common']);
  // The button may have gone with the right to press it: then to its address.
  const focus = useReturnFocus(
    () =>
      [...document.querySelectorAll<HTMLElement>('[data-hook]')].find(
        (card) => card.getAttribute('data-hook') === asked.id,
      ) ?? null,
  );
  const button = 'h-11 sm:h-9';
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        closeLabel={t('common:close')}
        className="max-h-[calc(100dvh-2rem)] grid-cols-[minmax(0,1fr)] overflow-y-auto bg-card"
        {...focus}
      >
        <DialogHeader>
          <DialogTitle>{t(`addresses.${asked.what}.title`)}</DialogTitle>
          <DialogDescription className="wrap-anywhere">
            {t(`addresses.${asked.what}.text`, { url })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" className={button} onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button
            type="button"
            variant="destructive"
            data-action="confirm"
            className={button}
            onClick={onConfirm}
          >
            {t(`addresses.${asked.what}.action`)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type Send = { at: string; url: string };

/**
 * What the drawer sends. One thing at a time, until the list has been read again. Nothing is sent in
 * the name of another person who has signed in since, and after an answer nothing is said, read or
 * shown to him.
 */
function useSends(work: OwnWork, userId: string, workflowId: string) {
  const { t } = useTranslation('workflows');
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<Refused | null>(null);
  // False once the drawer is gone: nobody is left to be shown a secret.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const start = (): boolean => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setRefused(null);
    return true;
  };
  const release = () => {
    running.current = false;
    setBusy(false);
  };
  /** The addresses, and the workflows: one that was unpublished is gone from them. */
  const readAgain = () =>
    Promise.all([
      work.cache.invalidateQueries({ queryKey: ['workflowHooks', workflowId], exact: true }),
      work.cache.invalidateQueries({ queryKey: ['workflows'], exact: true }),
    ]);

  const create = async () => {
    const make = () => work.api.workflowHooks.create({ id: newId(), workflowId });
    try {
      return await make();
    } catch (error) {
      if (!idTaken(error) || !open.current) throw error;
      return await make();
    }
  };

  const secret = useMutation(
    {
      ...SECRET_MUTATION,
      mutationFn: async ({ at, url }: Send) => {
        if (!(await sameUser(work, userId))) return null;
        const answer =
          at === NEW
            ? await create()
            : { url, ...(await work.api.workflowHooks.rotate({ id: at })) };
        // A secret for a drawer that was closed, or for somebody who has left, is not kept at all.
        if (!open.current || !work.cache.mine()) return null;
        return { url: answer.url, secret: answer.secret };
      },
      onError: (error, { at }) => {
        if (work.cache.mine()) setRefused({ at, problem: workflowProblem(error) });
      },
      onSettled: () => {
        if (work.cache.mine()) void readAgain().finally(release);
      },
    },
    queryClient,
  );

  // Leaving for another site may keep this page as it stands, and "back" would show it again with the
  // secret: it is taken from the page before that. A secret still on its way is not shown either.
  const { reset } = secret;
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const leave = () => {
      reset();
      // `reset` tells the page a moment later, which is too late here.
      flushSync(redraw);
    };
    window.addEventListener('pagehide', leave);
    return () => window.removeEventListener('pagehide', leave);
  }, [reset]);

  const send = (what: Send) => {
    if (start()) secret.mutate(what);
  };

  const remove = async (id: string) => {
    if (!start()) return;
    try {
      if (!(await sameUser(work, userId))) return;
      await work.api.workflowHooks.remove({ id });
      if (!work.cache.mine()) return;
      toast.success(t('addresses.removed'));
    } catch (error) {
      if (!work.cache.mine()) return;
      setRefused({ at: id, problem: workflowProblem(error) });
    }
    await readAgain();
    release();
  };

  return {
    create: () => send({ at: NEW, url: '' }),
    rotate: (hook: Hook) => send({ at: hook.id, url: hook.url }),
    remove,
    busy,
    refused,
    made: secret.data ?? null,
    forget: reset,
  };
}

function Hooks({
  workflowId,
  workflow,
  work,
  userId,
}: {
  workflowId: string;
  workflow: Workflow | undefined;
  work: OwnWork;
  userId: string;
}) {
  const { t } = useTranslation('workflows');
  const hooks = useQuery(
    {
      queryKey: ['workflowHooks', workflowId],
      queryFn: () => api.workflowHooks.list({ workflowId }),
      enabled: workflow !== undefined,
      refetchOnMount: 'always',
      refetchOnWindowFocus: 'always',
    },
    queryClient,
  );
  // Who is signed in is asked whenever the tab is seen again: it may be somebody else by then, who
  // signed in in another tab. With the change feed on the shell itself asks every five minutes only.
  useQuery({ ...meQuery(), refetchOnMount: false, refetchOnWindowFocus: 'always' }, queryClient);
  const { create, rotate, remove, busy, refused, made, forget } = useSends(
    work,
    userId,
    workflowId,
  );
  const [asked, setAsked] = useState<Asked | null>(null);
  const items = hooks.data?.items ?? [];
  const mayIssue = hooks.data?.mayIssue === true;
  const question = items.find(
    (hook) => hook.id === asked?.id && !hook.disabled && (mayIssue || asked.what === 'remove'),
  );
  // Removed meanwhile by somebody else, or the right has gone: the question is not asked again.
  useEffect(() => {
    if (asked && !question) setAsked(null);
  }, [asked, question]);

  const code = errorCode(hooks.error);
  const closed = code === 'NOT_FOUND' || code === 'FORBIDDEN';
  const state: PageState = hooks.isError
    ? {
        kind: 'error',
        onRetry: () => void hooks.refetch(),
        ...(hooks.data ? { text: t('addresses.stale') } : {}),
      }
    : !hooks.data
      ? { kind: 'loading' }
      : items.length === 0
        ? { kind: 'empty', text: t('addresses.none') }
        : { kind: 'ready' };
  // Removed ones last; the server's order, oldest first, stays within each.
  const sorted = [...items].sort((a, b) => Number(a.disabled) - Number(b.disabled));
  // A refusal of an address that is shown stands there; any other stands at the top.
  const shown = state.kind === 'ready' && items.some((hook) => hook.id === refused?.at);

  let body = null;
  if (!workflow) {
    body = <p className="m-0 text-sm text-muted-foreground">{t('addresses.gone')}</p>;
  } else if (closed) {
    body = <Refusal problem={workflowProblem(hooks.error)} />;
  } else {
    body = (
      <>
        {hooks.data ? (
          <div className="flex flex-col items-start gap-2">
            <p className="m-0 text-sm text-muted-foreground">
              {t(mayIssue ? 'addresses.once' : 'addresses.notYours')}
            </p>
            {mayIssue ? (
              <Button
                type="button"
                data-action="new-address"
                className={BUTTON}
                aria-disabled={busy || undefined}
                onClick={() => {
                  if (!busy) create();
                }}
              >
                {t('addresses.new')}
              </Button>
            ) : null}
          </div>
        ) : null}
        <span role="status" className="text-[13px] text-muted-foreground">
          {busy ? t('addresses.working') : ''}
        </span>
      </>
    );
  }

  return (
    <>
      {body}
      {refused && !shown ? (
        <Refusal problem={refused.problem} held={!workflow || !mayIssue} />
      ) : null}
      {workflow && !closed ? (
        <PageStateView state={state}>
          <ul className="flex flex-col gap-3">
            {sorted.map((hook) => (
              <Address
                key={hook.id}
                hook={hook}
                busy={busy}
                mayIssue={mayIssue}
                problem={refused?.at === hook.id ? refused.problem : undefined}
                onRotate={() => setAsked({ what: 'rotate', id: hook.id })}
                onRemove={() => setAsked({ what: 'remove', id: hook.id })}
              />
            ))}
          </ul>
        </PageStateView>
      ) : null}
      {asked && question ? (
        <Question
          asked={asked}
          url={question.url}
          onClose={() => setAsked(null)}
          onConfirm={() => {
            setAsked(null);
            if (asked.what === 'rotate') rotate(question);
            else void remove(question.id);
          }}
        />
      ) : null}
      {made && work.cache.mine() ? (
        <SecretDialog url={made.url} secret={made.secret} onDone={forget} />
      ) : null}
    </>
  );
}

/** The button of the workflow's row that opened the drawer, else the page's title. */
function focusOpener(workflowId: string): void {
  const row = [...document.querySelectorAll('[data-workflow]')].find(
    (found) => found.getAttribute('data-workflow') === workflowId,
  );
  const menu = row?.querySelector<HTMLElement>('[data-slot="workflow-menu"]');
  (menu ?? document.querySelector<HTMLElement>('[data-slot="workflows-title"]'))?.focus();
}

/** The drawer of the workflow the address names, when it names one. */
export function Addresses({
  workflows,
  enabled,
  work,
  userId,
}: {
  workflows: Workflow[];
  /** Whether the workspace has the feature `workflows.incoming`. */
  enabled: boolean;
  work: OwnWork;
  /** Who opened the page. */
  userId: string;
}) {
  const { t } = useTranslation(['workflows', 'common']);
  const router = useRouter();
  const asked = useRouterState({
    select: (state) => (state.location.search as { addresses?: unknown }).addresses,
  });
  if (typeof asked !== 'string' || asked === '') return null;
  const workflow = workflows.find((w) => w.id === asked && w.triggerKind === 'webhook');
  return (
    <Sheet
      key={asked}
      open
      onOpenChange={(open) => {
        if (!open) router.history.replace('/settings/workflows');
      }}
    >
      <SheetContent
        side="end"
        closeLabel={t('common:close')}
        className="w-full gap-0 sm:max-w-[480px]"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          focusOpener(asked);
        }}
      >
        {/* The sheet keeps its own slot, by which others know a drawer. */}
        <div data-slot="addresses" className="flex min-h-0 min-w-0 flex-1 flex-col">
          <SheetHeader className="border-b p-6 pe-12">
            <SheetTitle className="text-lg font-bold wrap-anywhere">
              {workflow
                ? t('addresses.title', { name: workflow.name || workflow.key })
                : t('addresses.action')}
            </SheetTitle>
            <SheetDescription>{t('addresses.help')}</SheetDescription>
          </SheetHeader>
          <div className="flex min-h-0 flex-col gap-4 overflow-y-auto p-6">
            {enabled ? (
              <Hooks workflowId={asked} workflow={workflow} work={work} userId={userId} />
            ) : (
              <p className="m-0 text-sm text-muted-foreground">{t('addresses.off')}</p>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
