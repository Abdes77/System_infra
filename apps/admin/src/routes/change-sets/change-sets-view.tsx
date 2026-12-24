// What `/upgrades/change-sets` draws: the change sets, newest first, and the form of a new one.
// Everything comes by props (QU19.20), so that it can become the block `console.changeSets`.
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { useEffect, useRef } from 'react';
import { PageState } from '../../views/page-parts';
import { useFormat } from '../operations/format';
import { ChangeSetForm, type ChangeSetFormProps } from './form';
import { AppLink } from './parts';

export interface ChangeSetItem {
  id: string;
  name: string;
  operations: number;
  createdBy: string;
  createdAt: string;
  href: string;
}

export interface ChangeSetsViewProps {
  list: {
    data: readonly ChangeSetItem[] | undefined;
    error: unknown;
    isError: boolean;
    refetch: () => unknown;
  };
  more: { busy: boolean; failed: boolean; onLoad: () => void } | null;
  /** Opens the form; null for a reader who cannot make one. */
  onNew: (() => void) | null;
  /** The permission's name when the role may not write, else null. */
  readOnly: string | null;
  form: ChangeSetFormProps | null;
  onNavigate: (href: string) => void;
}

export function ChangeSetsView(props: ChangeSetsViewProps) {
  const { t } = useTranslation('admin');
  const { when } = useFormat();
  const { list, more, onNew } = props;
  // "Load more" goes away with the last page: the focus then goes on at the first new change set.
  const rows = useRef<HTMLUListElement>(null);
  const before = useRef<number | null>(null);
  const count = list.data?.length ?? 0;
  useEffect(() => {
    const first = before.current;
    if (first === null || count <= first) return;
    before.current = null;
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    rows.current?.children[first]?.querySelector('a')?.focus();
  }, [count]);
  return (
    <>
      {props.readOnly === null ? null : (
        <p data-slot="read-only" className="m-0 text-sm text-muted-foreground">
          {t('changeSets.readOnly', { permission: props.readOnly })}
        </p>
      )}
      <PageState
        query={list}
        loading={t('changeSets.loading')}
        failed={t('changeSets.failed')}
        empty={(items) =>
          items.length > 0
            ? null
            : {
                title: t('changeSets.empty'),
                text: t('changeSets.emptyText'),
                ...(onNew ? { action: { label: t('changeSets.new'), onSelect: onNew } } : {}),
              }
        }
      >
        {(items) => (
          <ul
            ref={rows}
            aria-label={t('changeSets.listLabel')}
            className="m-0 flex list-none flex-col gap-3 p-0"
          >
            {items.map((item) => (
              <li
                key={item.id}
                data-change-set={item.id}
                className="grid min-w-0 gap-2 rounded-[14px] border bg-card p-4 text-sm md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)] md:items-center"
              >
                <AppLink href={item.href} onNavigate={props.onNavigate}>
                  {item.name}
                </AppLink>
                <span>{t('changeSets.ops.count', { count: item.operations })}</span>
                <span className="flex min-w-0 flex-col break-words">
                  <span>{t('changeSets.madeBy', { who: item.createdBy })}</span>
                  <span className="text-muted-foreground">{when(item.createdAt)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </PageState>
      {more && list.data ? (
        <div className="flex flex-col items-center gap-2">
          {more.failed ? (
            <p role="alert" className="m-0 text-sm text-destructive">
              {t('changeSets.moreFailed')}
            </p>
          ) : null}
          <Button
            type="button"
            variant="outline"
            aria-disabled={more.busy || undefined}
            aria-busy={more.busy}
            onClick={() => {
              if (more.busy) return;
              before.current = count;
              more.onLoad();
            }}
          >
            {t('changeSets.more')}
          </Button>
        </div>
      ) : null}
      {props.form ? <ChangeSetForm {...props.form} /> : null}
    </>
  );
}
