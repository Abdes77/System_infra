// The businesses staff took out of the catalogue (QU19.21), the question before one is put back, and
// the drawer that takes one out. Everything comes by props (QU19.20).
import type { FinderRemovalEntry } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { useRef } from 'react';
import { ConfirmCare } from '../../views/care/confirm';
import { LoadMore, useKeepFocus } from '../../views/care/keep-focus';
import { PageState } from '../../views/page-parts';
import { useFormat } from '../operations/format';
import { CARD, Cell, type Read, Stale, Told, type ToldMessage, type UndoQuestion } from './parts';
import { RemovalForm, type RemovalFormProps } from './removal-form';
import { placeWords, reasonRule } from './words';

export interface RemovalItem {
  removal: FinderRemovalEntry;
  /** Who took it out, in words. */
  by: string;
}

export interface RemovalsViewProps {
  list: Read<readonly RemovalItem[]>;
  more: { busy: boolean; failed: boolean; onLoad: () => void } | null;
  told: ToldMessage | null;
  /** What the reader may do; null for one who may only read. */
  manage: {
    onAdd: () => void;
    onPutBack: (removal: FinderRemovalEntry, change: string) => void;
    form: RemovalFormProps;
  } | null;
  question: UndoQuestion<FinderRemovalEntry>;
}

export function RemovalsView({ list, more, told, manage, question }: RemovalsViewProps) {
  const { t } = useTranslation('admin');
  const rows = useRef<HTMLUListElement>(null);
  const keepFocus = useKeepFocus();
  return (
    <div {...keepFocus} className="flex min-w-0 flex-col gap-4">
      <Told told={told} />
      <PageState
        query={list}
        ownNotice
        loading={t('catalogue.removals.loading')}
        failed={t('catalogue.removals.failed')}
        empty={(items) =>
          items.length > 0
            ? null
            : {
                title: t('catalogue.removals.empty'),
                text: t('catalogue.removals.emptyText'),
                ...(manage
                  ? { action: { label: t('catalogue.add.title'), onSelect: manage.onAdd } }
                  : {}),
              }
        }
      >
        {(items) => (
          <>
            <Stale read={list} />
            <ul
              ref={rows}
              aria-label={t('catalogue.removals.listLabel')}
              className="m-0 flex list-none flex-col gap-3 p-0"
            >
              {items.map((item) => (
                <Removal key={item.removal.id} item={item} onPutBack={manage?.onPutBack ?? null} />
              ))}
            </ul>
          </>
        )}
      </PageState>
      <LoadMore
        more={list.data ? more : null}
        label={t('catalogue.more')}
        failed={t('catalogue.moreFailed')}
        rows={rows}
      />
      {manage ? <RemovalForm {...manage.form} /> : null}
      <PutBack {...question} />
    </div>
  );
}

function Removal({
  item: { removal, by },
  onPutBack,
}: {
  item: RemovalItem;
  onPutBack: ((removal: FinderRemovalEntry, change: string) => void) | null;
}) {
  const { t } = useTranslation('admin');
  const { when } = useFormat();
  const { change, placeId, source, recordId } = removal;
  return (
    <li data-removal={removal.id} tabIndex={-1} className={CARD}>
      <dl className="m-0 grid min-w-0 gap-3 md:grid-cols-2">
        <Cell label={t('catalogue.add.field.placeId')}>
          {placeId ?? t('catalogue.removals.noPlaceId')}
        </Cell>
        <Cell label={t('catalogue.removals.record')}>
          {source === null || recordId === null
            ? t('catalogue.removals.noRecord')
            : t('catalogue.value.record', { source, id: recordId })}
        </Cell>
        <Cell label={t('catalogue.reason.label')}>{removal.reason}</Cell>
        <Cell label={t('catalogue.removals.takenOut')}>
          {t('catalogue.byAt', { who: by, time: when(removal.at) })}
        </Cell>
      </dl>
      {onPutBack && change !== null ? (
        <Button
          type="button"
          variant="outline"
          className="self-start"
          aria-label={t('catalogue.removals.putBackNamed', { id: placeId ?? recordId ?? '' })}
          onClick={() => onPutBack(removal, change)}
        >
          {t('catalogue.removals.putBack')}
        </Button>
      ) : null}
    </li>
  );
}

function PutBack({
  open,
  about,
  busy,
  problem,
  onClose,
  onConfirm,
}: UndoQuestion<FinderRemovalEntry>) {
  const { t } = useTranslation('admin');
  return (
    <ConfirmCare
      open={open}
      onClose={onClose}
      title={t('catalogue.removals.askTitle')}
      subject={t('catalogue.everyCustomer')}
      reason={reasonRule(t)}
      confirm={t('catalogue.removals.putBack')}
      busy={busy}
      problem={problem}
      onConfirm={onConfirm}
    >
      {about ? (
        <div data-slot="put-back" className="flex min-w-0 flex-col gap-2 text-sm wrap-anywhere">
          <p className="m-0 font-semibold">{placeWords(about, t)}</p>
          <p className="m-0 font-semibold">{t('catalogue.undo.afterwards')}</p>
          <p className="m-0">{t('catalogue.undo.after.offList')}</p>
          <p className="m-0">{t('catalogue.removals.completed')}</p>
          <p className="m-0 text-muted-foreground">{t('catalogue.reason.kept')}</p>
        </div>
      ) : null}
    </ConfirmCare>
  );
}
