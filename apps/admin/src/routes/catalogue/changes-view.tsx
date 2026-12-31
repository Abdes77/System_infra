// The changes that hold for every customer (QU19.21): what each changed, why, who and when, and the
// question before one is undone. Everything comes by props (QU19.20).
import type { FinderChangeEntry } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Badge, Button } from '@erp/ui';
import { useRef } from 'react';
import { ConfirmCare } from '../../views/care/confirm';
import { LoadMore, useKeepFocus } from '../../views/care/keep-focus';
import { PageState } from '../../views/page-parts';
import { useFormat } from '../operations/format';
import { CARD, Cell, type Read, Stale, Told, type ToldMessage, type UndoQuestion } from './parts';
import { afterUndo, kindWords, reasonRule, valueWords } from './words';

export interface ChangeItem {
  change: FinderChangeEntry;
  /** Who made it, in words. */
  by: string;
}

export interface ChangesViewProps {
  /** The kinds one can choose, and the chosen one; null: every kind. */
  kinds: readonly string[];
  kind: string | null;
  onKind: (kind: string | null) => void;
  list: Read<readonly ChangeItem[]>;
  more: { busy: boolean; failed: boolean; onLoad: () => void } | null;
  told: ToldMessage | null;
  onAsk: (change: FinderChangeEntry) => void;
  question: UndoQuestion<FinderChangeEntry>;
}

export function ChangesView(props: ChangesViewProps) {
  const { t } = useTranslation('admin');
  const { kind, list } = props;
  const rows = useRef<HTMLUListElement>(null);
  const keepFocus = useKeepFocus();
  return (
    <div {...keepFocus} className="flex min-w-0 flex-col gap-4">
      <Told told={props.told} />
      <label className="flex w-fit max-w-full flex-col gap-1 text-sm">
        {t('catalogue.changes.filter')}
        <select
          className="h-9 rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
          value={kind ?? ''}
          onChange={(e) =>
            props.onKind(props.kinds.find((known) => known === e.target.value) ?? null)
          }
        >
          <option value="">{t('catalogue.changes.allKinds')}</option>
          {props.kinds.map((known) => (
            <option key={known} value={known}>
              {kindWords(known, t)}
            </option>
          ))}
        </select>
      </label>
      <PageState
        query={list}
        ownNotice
        loading={t('catalogue.changes.loading')}
        failed={t('catalogue.changes.failed')}
        empty={(items) =>
          items.length > 0
            ? null
            : kind === null
              ? { title: t('catalogue.changes.empty'), text: t('catalogue.changes.emptyText') }
              : {
                  title: t('catalogue.changes.emptyKind'),
                  text: t('catalogue.changes.emptyKindText'),
                  action: {
                    label: t('catalogue.changes.showAll'),
                    onSelect: () => props.onKind(null),
                  },
                }
        }
      >
        {(items) => (
          <>
            <Stale read={list} />
            <ul
              ref={rows}
              aria-label={t('catalogue.changes.listLabel')}
              className="m-0 flex list-none flex-col gap-3 p-0"
            >
              {items.map((item) => (
                <Change key={item.change.id} item={item} onAsk={props.onAsk} />
              ))}
            </ul>
          </>
        )}
      </PageState>
      <LoadMore
        more={list.data ? props.more : null}
        label={t('catalogue.more')}
        failed={t('catalogue.moreFailed')}
        rows={rows}
      />
      <Question {...props.question} />
    </div>
  );
}

function Change({
  item: { change, by },
  onAsk,
}: {
  item: ChangeItem;
  onAsk: ChangesViewProps['onAsk'];
}) {
  const { t } = useTranslation('admin');
  const { when } = useFormat();
  const what = kindWords(change.kind, t);
  const at = when(change.at);
  return (
    <li data-change={change.id} tabIndex={-1} className={CARD}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 className="m-0 text-base font-bold break-words">{what}</h2>
          {change.undoOf === null ? null : (
            <Badge variant="outline">{t('catalogue.changes.isUndo')}</Badge>
          )}
          {change.undone ? <Badge variant="outline">{t('catalogue.changes.undone')}</Badge> : null}
        </div>
        {change.canUndo ? (
          <Button
            type="button"
            variant="outline"
            aria-label={t('catalogue.changes.undoNamed', { what, time: at })}
            onClick={() => onAsk(change)}
          >
            {t('catalogue.changes.undo')}
          </Button>
        ) : null}
      </div>
      <dl className="m-0 grid min-w-0 gap-3 md:grid-cols-2">
        <Cell label={t('catalogue.changes.before')}>
          {valueWords(change.kind, change.before, t)}
        </Cell>
        <Cell label={t('catalogue.changes.after')}>{valueWords(change.kind, change.after, t)}</Cell>
        <Cell label={t('catalogue.reason.label')}>{change.reason}</Cell>
        <Cell label={t('catalogue.changes.made')}>
          {t('catalogue.byAt', { who: by, time: at })}
        </Cell>
      </dl>
    </li>
  );
}

function Question({
  open,
  about,
  busy,
  problem,
  onClose,
  onConfirm,
}: UndoQuestion<FinderChangeEntry>) {
  const { t } = useTranslation('admin');
  return (
    <ConfirmCare
      open={open}
      onClose={onClose}
      title={t('catalogue.undo.title')}
      subject={t('catalogue.everyCustomer')}
      reason={reasonRule(t)}
      confirm={t('catalogue.undo.confirm')}
      busy={busy}
      problem={problem}
      onConfirm={onConfirm}
    >
      {about ? (
        <div data-slot="after-undo" className="flex min-w-0 flex-col gap-2 text-sm wrap-anywhere">
          <p className="m-0 font-semibold">{t('catalogue.undo.afterwards')}</p>
          {afterUndo(about, t).map((sentence) => (
            <p key={sentence} className="m-0">
              {sentence}
            </p>
          ))}
          <p className="m-0 text-muted-foreground">{t('catalogue.reason.kept')}</p>
        </div>
      ) : null}
    </ConfirmCare>
  );
}
