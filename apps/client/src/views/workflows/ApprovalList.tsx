// `/approvals`: the approvals the workflows ask of this person, "Open" and "Decided"
// (autobuild/SPEC.md section 4.2). Every member with `workflows.approvals` has it; without the
// feature the screen is not drawn at all (the entry of `me.shell`, `screens.tsx`).
import { TABLE_HEAD_CLASS } from '@erp/blocks';
import { useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
  Button,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@erp/ui';
import { useRouter, useRouterState } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { NotFound } from '../not-found';
import { usePhone } from '../settings/parts/controls';
import { PageFrame, PageStateView } from '../settings/parts/PageFrame';
import {
  type ApprovalFilter,
  type ApprovalItem,
  useApprovals,
  useNoApprovals,
} from './approvals-data';
import { AppLink, RecordLink, StatusBadge, When } from './parts';

const TABS: readonly ApprovalFilter[] = ['open', 'decided'];

/** What a history entry says when a decision led to it. */
export const DECIDED_STATE = { approvalDecided: true };

export const approvalHref = (id: string) => `/approvals/${encodeURIComponent(id)}`;

/** Past its time, in words, while it still waits. */
export function Due({ item }: { item: Pick<ApprovalItem, 'dueAt' | 'state'> }) {
  const { t } = useTranslation('workflows');
  if (item.dueAt === null) return null;
  const late = item.state === 'open' && Date.parse(item.dueAt) < Date.now();
  return (
    <span className={late ? 'text-destructive' : undefined}>
      <When iso={item.dueAt} />
      {late ? <strong data-slot="overdue"> {t('approvals.overdue')}</strong> : null}
    </span>
  );
}

function Title({ item }: { item: ApprovalItem }) {
  const { t } = useTranslation('workflows');
  return (
    <AppLink href={approvalHref(item.id)} className="font-semibold">
      {item.title || t('approvals.untitled')}
    </AppLink>
  );
}

function Mine({ item }: { item: ApprovalItem }) {
  const { t } = useTranslation('workflows');
  return item.myDecision ? t(`approvals.decision.${item.myDecision}`) : null;
}

function Cards({ items, decided }: { items: ApprovalItem[]; decided: boolean }) {
  const { t } = useTranslation('workflows');
  return (
    <ul className="flex flex-col gap-3">
      {items.map((item) => (
        <li
          key={item.id}
          data-approval={item.id}
          className="flex flex-col gap-1 rounded-xl border bg-card p-4 text-card-foreground"
        >
          <div className="flex items-start justify-between gap-3">
            <Title item={item} />
            {decided ? <StatusBadge status={item.state} /> : null}
          </div>
          <p className="flex flex-wrap gap-x-3 text-sm text-muted-foreground">
            {item.workflowName ? <span>{item.workflowName}</span> : null}
            <span>
              {t('approvals.columns.asked')} <When iso={item.createdAt} />
            </span>
            {item.dueAt ? (
              <span>
                {t('approvals.columns.due')} <Due item={item} />
              </span>
            ) : null}
            {decided && item.myDecision ? (
              <span>
                {t('approvals.columns.mine')}: <Mine item={item} />
              </span>
            ) : null}
          </p>
          {item.record ? (
            <p className="text-sm">
              <RecordLink record={item.record} />
            </p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function Rows({ items, decided }: { items: ApprovalItem[]; decided: boolean }) {
  const { t } = useTranslation('workflows');
  const columns = [
    'title',
    'workflow',
    'record',
    'asked',
    'due',
    ...(decided ? (['state', 'mine'] as const) : []),
  ] as const;
  return (
    <div className="rounded-xl border bg-card p-6 text-card-foreground">
      <Table>
        <TableHeader>
          <TableRow>
            {columns.map((column) => (
              <TableHead key={column} className={TABLE_HEAD_CLASS}>
                {t(`approvals.columns.${column}`)}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item) => (
            <TableRow key={item.id} data-approval={item.id}>
              <TableCell className="p-3 whitespace-normal">
                <Title item={item} />
              </TableCell>
              <TableCell className="p-3 whitespace-normal">{item.workflowName}</TableCell>
              <TableCell className="p-3 whitespace-normal">
                <RecordLink record={item.record} />
              </TableCell>
              <TableCell className="p-3">
                <When iso={item.createdAt} />
              </TableCell>
              <TableCell className="p-3">
                <Due item={item} />
              </TableCell>
              {decided ? (
                <>
                  <TableCell className="p-3">
                    <StatusBadge status={item.state} />
                  </TableCell>
                  <TableCell className="p-3">
                    <Mine item={item} />
                  </TableCell>
                </>
              ) : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function List({ filter }: { filter: ApprovalFilter }) {
  const { t } = useTranslation('workflows');
  const phone = usePhone();
  const list = useApprovals(filter);
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  const box = useRef<HTMLDivElement>(null);
  /** How many rows there were when the last "Load more" was pressed. */
  const pressed = useRef<number | null>(null);
  const View = phone ? Cards : Rows;

  // The button goes with the last page and would take the focus with it: on to the first new row.
  useEffect(() => {
    if (pressed.current === null || items.length <= pressed.current) return;
    const first = items[pressed.current];
    pressed.current = null;
    if (list.hasNextPage || !first) return;
    box.current?.querySelector<HTMLElement>(`[data-approval="${first.id}"] a`)?.focus();
  });

  return (
    <PageStateView
      state={
        !list.data
          ? list.isError && !list.isFetching
            ? { kind: 'error', onRetry: () => void list.refetch() }
            : { kind: 'loading' }
          : items.length === 0 && !list.hasNextPage
            ? { kind: 'empty', text: t(`approvals.empty.${filter}`) }
            : { kind: 'ready' }
      }
    >
      <div ref={box} className="flex flex-col items-start gap-4">
        <div className="w-full">
          <View items={items} decided={filter === 'decided'} />
        </div>
        {list.isFetchNextPageError ? (
          <Alert variant="destructive">
            <AlertDescription>{t('approvals.loadMoreFailed')}</AlertDescription>
          </Alert>
        ) : null}
        {list.hasNextPage ? (
          <Button
            type="button"
            variant="outline"
            aria-disabled={list.isFetchingNextPage || undefined}
            className="max-sm:h-11 aria-disabled:opacity-50"
            onClick={() => {
              if (list.isFetchingNextPage) return;
              pressed.current = items.length;
              void list.fetchNextPage();
            }}
          >
            {t('approvals.loadMore')}
          </Button>
        ) : null}
      </div>
    </PageStateView>
  );
}

export function ApprovalList() {
  const { t } = useTranslation('workflows');
  const router = useRouter();
  const tab = useRouterState({
    select: (state): ApprovalFilter =>
      (state.location.search as { tab?: unknown }).tab === 'decided' ? 'decided' : 'open',
  });
  const none = useNoApprovals(tab);
  const afterDecision = useRouterState({
    select: (state) =>
      (state.location.state as { approvalDecided?: unknown }).approvalDecided === true,
  });
  const frame = useRef<HTMLDivElement>(null);

  // After a decision the person is back here: the focus is on the heading of the list.
  useEffect(() => {
    if (afterDecision) frame.current?.querySelector<HTMLElement>('h1')?.focus();
  }, [afterDecision]);

  // The workspace no longer has approvals.
  if (none) return <NotFound />;
  return (
    <div ref={frame} data-slot="approvals-page">
      <PageFrame
        title={t('approvals.title')}
        titleSlot="approvals-title"
        help={t('approvals.help')}
      >
        <Tabs
          value={tab}
          onValueChange={(next) =>
            router.history.replace(next === 'decided' ? '/approvals?tab=decided' : '/approvals')
          }
          className="gap-4"
        >
          <TabsList aria-label={t('approvals.tabs.label')} className="max-sm:h-12!">
            {TABS.map((id) => (
              <TabsTrigger key={id} value={id}>
                {t(`approvals.tabs.${id}`)}
              </TabsTrigger>
            ))}
          </TabsList>
          {TABS.map((id) => (
            <TabsContent key={id} value={id}>
              <List filter={id} />
            </TabsContent>
          ))}
        </Tabs>
      </PageFrame>
    </div>
  );
}
