// `/text-tests` (track TAB6): the tests of the wordings of the platform's own mails. The list, the
// form for a new test (`form.tsx`) and the dialogs that start and stop one (`dialogs.tsx`). Reading
// needs `experiments.read`; a new test, a start and a stop need `experiments.manage`. The words of a
// mail are drawn as text, never as HTML.
import type { ExperimentRow } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Badge, Button } from '@erp/ui';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { errorCode, meQuery } from '../../api';
import { EmptyState } from '../../views/shell';
import { type Move, MoveDialog } from './dialogs';
import { NewTest } from './form';
import { textTestsQuery } from './queries';

export function TextTestsPage() {
  const { t } = useTranslation('admin');
  const me = useQuery(meQuery());
  if (!me.data) return null;
  if (!me.data.permissions.includes('experiments.read')) return <Forbidden />;
  return (
    <div className="flex flex-col gap-6" data-slot="text-tests">
      <div className="flex flex-col gap-1">
        <h1 className="m-0 text-2xl font-bold">{t('textTests.title')}</h1>
        <p className="m-0 text-sm text-muted-foreground">{t('textTests.intro')}</p>
      </div>
      <Tests canManage={me.data.permissions.includes('experiments.manage')} />
    </div>
  );
}

function Forbidden() {
  const { t } = useTranslation('admin');
  return <EmptyState title={t('staffPage.forbidden')} text={t('textTests.forbidden')} />;
}

function Tests({ canManage }: { canManage: boolean }) {
  const { t, i18n } = useTranslation('admin');
  const queryClient = useQueryClient();
  const list = useInfiniteQuery({
    ...textTestsQuery(),
    refetchOnMount: false,
    retryOnMount: false,
  });
  const [adding, setAdding] = useState(false);
  const [move, setMove] = useState<Move | null>(null);
  const [notice, setNotice] = useState<'saved' | 'started' | 'stopped' | null>(null);
  const newButton = useRef<HTMLButtonElement>(null);
  const noticeLine = useRef<HTMLParagraphElement>(null);
  const cancelled = useRef(false);
  useEffect(() => {
    if (notice) noticeLine.current?.focus();
  }, [notice]);
  useEffect(() => {
    if (adding || !cancelled.current) return;
    cancelled.current = false;
    newButton.current?.focus();
  }, [adding]);

  if (errorCode(list.error) === 'FORBIDDEN') return <Forbidden />;

  const reload = () => queryClient.invalidateQueries({ queryKey: textTestsQuery().queryKey });
  const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeZone: 'UTC' });
  const when = (iso: string | null) => (iso ? date.format(new Date(iso)) : t('textTests.never'));
  const rows = (list.data?.pages ?? [])
    .flatMap((page) => page.rows)
    .filter((row): row is ExperimentRow => row.scope !== 'index');
  const open = (next: Move) => {
    setNotice(null);
    setMove(next);
  };
  const newTest = canManage ? (
    <Button
      ref={newButton}
      className="w-fit"
      onClick={() => {
        setNotice(null);
        setAdding(true);
      }}
    >
      {t('textTests.new')}
    </Button>
  ) : null;

  return (
    <>
      {notice ? (
        <p
          ref={noticeLine}
          tabIndex={-1}
          role="status"
          data-slot="text-test-notice"
          className="m-0 rounded-md border bg-card p-3 text-sm"
        >
          {t(`textTests.notice.${notice}`)}
        </p>
      ) : null}
      {adding ? (
        <NewTest
          onSaved={() => {
            setAdding(false);
            setNotice('saved');
            void reload();
          }}
          onCancel={() => {
            cancelled.current = true;
            setAdding(false);
          }}
        />
      ) : null}
      {!list.data ? (
        list.isError ? (
          <div className="flex flex-col gap-2">
            <p role="alert" className="m-0 text-sm text-destructive">
              {t('textTests.failed')}
            </p>
            <Button variant="outline" className="w-fit" onClick={() => void list.refetch()}>
              {t('textTests.retry')}
            </Button>
          </div>
        ) : (
          <p role="status" className="m-0 text-sm text-muted-foreground">
            {t('common:loading')}
          </p>
        )
      ) : rows.length === 0 ? (
        adding ? null : (
          <div
            data-slot="empty-state"
            className="flex flex-col items-center gap-3 rounded-lg border border-dashed p-8 text-center"
          >
            <p className="m-0 text-sm text-muted-foreground">{t('textTests.empty')}</p>
            {newTest}
          </div>
        )
      ) : (
        <>
          {adding ? null : newTest}
          {list.isError ? (
            <p role="alert" className="m-0 text-sm text-destructive">
              {t('textTests.failed')}
            </p>
          ) : null}
          <ul
            aria-label={t('textTests.listLabel')}
            className="m-0 list-none divide-y rounded-lg border bg-card p-0 text-card-foreground"
          >
            {rows.map((row) => (
              <li
                key={row.id}
                data-test={row.id}
                className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between"
              >
                <div className="flex min-w-0 flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium break-words">{row.name}</span>
                    <Badge variant={row.state === 'running' ? 'default' : 'secondary'}>
                      {t(`textTests.state.${row.state}`)}
                    </Badge>
                  </div>
                  <dl className="m-0 flex flex-wrap gap-x-6 gap-y-1 text-sm">
                    <Fact
                      term={t('textTests.mail')}
                      value={t(`textTests.groups.${row.subject}`, { defaultValue: row.subject })}
                    />
                    <Fact term={t('textTests.started')} value={when(row.startedAt)} />
                    <Fact
                      term={t('textTests.ended')}
                      value={
                        row.endedAt && row.outcome
                          ? t('textTests.endedWith', {
                              date: when(row.endedAt),
                              outcome: t(`textTests.outcome.${row.outcome}`),
                            })
                          : when(row.endedAt)
                      }
                    />
                  </dl>
                </div>
                {canManage && row.state !== 'ended' ? (
                  <div className="flex shrink-0 gap-2">
                    {row.state === 'draft' ? (
                      <Button
                        size="sm"
                        aria-label={t('textTests.start.button', { name: row.name })}
                        onClick={(e) => open({ kind: 'start', test: row, opener: e.currentTarget })}
                      >
                        {t('textTests.start.confirm')}
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="outline"
                      aria-label={t('textTests.stop.button', { name: row.name })}
                      onClick={(e) => open({ kind: 'stop', test: row, opener: e.currentTarget })}
                    >
                      {t('textTests.stop.confirm')}
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
          {list.hasNextPage ? (
            <Button
              variant="outline"
              className="w-fit"
              aria-disabled={list.isFetchingNextPage || undefined}
              aria-busy={list.isFetchingNextPage}
              onClick={() => {
                if (!list.isFetchingNextPage) void list.fetchNextPage();
              }}
            >
              {t('textTests.more')}
            </Button>
          ) : null}
        </>
      )}
      {move ? (
        <MoveDialog
          key={`${move.kind}-${move.test.id}`}
          move={move}
          onClose={() => setMove(null)}
          onDone={async (kind) => {
            await reload();
            // The button that opened the dialog is gone: the notice takes the focus.
            setMove(null);
            setNotice(kind === 'start' ? 'started' : 'stopped');
          }}
          onReload={async () => {
            await reload();
            setMove(null);
          }}
        />
      ) : null}
    </>
  );
}

function Fact({ term, value }: { term: string; value: string }) {
  return (
    <div className="flex gap-1">
      <dt className="text-muted-foreground">{term}</dt>
      <dd className="m-0">{value}</dd>
    </div>
  );
}
