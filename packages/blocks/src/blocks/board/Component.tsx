// The board block in the page: a column per option of a single-choice field, the records as cards
// in them. A card is dragged to another column with the mouse, a finger or the keyboard (Space
// lifts it, the arrow keys move it, Space or Enter drops it, Escape cancels); the drop calls
// `updateRecord` through the hooks. The runtime shows the move at once and puts the card back
// when the server refuses; the block then says so. Without the right to update, cards do not drag.
// A card that neither drags nor leads anywhere (`cardClick` unbound) is plain text, no button.
import {
  type Announcements,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  type DragStartEvent,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import type { ResolvedField, ResolvedRecordType } from '@erp/config';
import { text as pickText, useTranslation } from '@erp/i18n';
import type { ScopeValue } from '@erp/records/expr';
import type { RecordRow } from '@erp/records/model';
import { Button, cn } from '@erp/ui';
import { type KeyboardEvent, useCallback, useId, useMemo, useState } from 'react';
import type { BlockProps } from '../../contract.ts';
import { ConvertedNote } from '../../fields/ConvertedNote.tsx';
import { ConvertGate } from '../../fields/ConvertGate.tsx';
import { shownAmounts } from '../../fields/convertedTotal.ts';
import { formatMoney } from '../../fields/format.ts';
import { FieldValue } from '../../fields/index.ts';
import { useConvertedTotals } from '../../fields/useConvertedTotals.ts';
import {
  type BlockDataError,
  type MeasureMoney,
  useAction,
  usePageScope,
  useRecords,
} from '../../hooks.ts';
import { bindScope } from '../list/query.ts';
import { columnCollision, columnKeyboardOptions } from './dnd.ts';
import { ColumnKeyboardSensor } from './keyboard.ts';
import {
  type BoardColumn,
  boardColumns,
  cardFields,
  columnDropId,
  columnField,
  columnOf,
  dropTarget,
  NO_VALUE,
  sumField,
  totalsOf,
} from './model.ts';
import type { BoardSettings } from './settings.ts';

/** The payload of `cardClick`: the card's id and version and its plain values by field id. */
function payloadOf(row: RecordRow): Record<string, ScopeValue> {
  const out: Record<string, ScopeValue> = { id: row.id, version: row.version };
  for (const [key, value] of Object.entries(row.values)) {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      out[key] = value;
    }
  }
  return out;
}

const isEmpty = (v: unknown) =>
  v === null || v === undefined || (Array.isArray(v) && v.length === 0);

export default function BoardBlock(props: BlockProps<BoardSettings>) {
  const { t } = useTranslation('records');
  const { recordTypes } = usePageScope();
  const type = recordTypes.find((x) => x.id === props.settings.typeId);
  const column = type ? columnField(type, props.settings) : undefined;
  if (!type || !column) {
    return (
      <section data-slot="board-block" data-block-id={props.id} className="text-muted-foreground">
        {t('board.unavailable')}
      </section>
    );
  }
  return <BoardView {...props} type={type} column={column} />;
}

type ViewProps = BlockProps<BoardSettings> & { type: ResolvedRecordType; column: ResolvedField };

function BoardView(props: ViewProps) {
  const { type, settings } = props;
  const { scope } = usePageScope();
  const query = totalsOf(type, settings, scope);
  // `useTotals` is a hook: it is called in a component that exists only when the board sums.
  if (!query) return <Board {...props} sums={undefined} />;
  return (
    // The whole board waits for the money context: mounted once, it keeps what the user does.
    <ConvertGate on={settings.convertMoney} pending={<BoardPending id={props.id} />}>
      {(convert) => <WithSums {...props} query={query} convert={convert} />}
    </ConvertGate>
  );
}

function BoardPending({ id }: { id: string }) {
  const { t } = useTranslation('records');
  return (
    <section data-slot="board-block" data-block-id={id}>
      <p className="text-muted-foreground text-sm">{t('list.loading')}</p>
    </section>
  );
}

function WithSums(
  props: ViewProps & { query: NonNullable<ReturnType<typeof totalsOf>>; convert: boolean },
) {
  const { i18n } = useTranslation();
  const totals = useConvertedTotals(props.query, props.convert);
  const sums = useMemo(() => {
    const out = new Map<string, string>();
    for (const g of totals.groups) {
      const v = g.values[0];
      const money = Array.isArray(v) ? shownAmounts(v as MeasureMoney[], totals.conversion) : [];
      out.set(
        typeof g.key === 'string' ? g.key : NO_VALUE,
        money.length === 0 ? '—' : money.map((m) => formatMoney(m, i18n.language)).join(', '),
      );
    }
    return out;
  }, [totals.groups, totals.conversion, i18n.language]);
  const note = <ConvertedNote conversion={totals.conversion} refused={totals.refused} />;
  return <Board {...props} sums={totals.status === 'success' ? sums : 'pending'} note={note} />;
}

function Board({
  id,
  settings,
  emit,
  leads,
  type,
  column,
  sums,
  note,
}: ViewProps & {
  sums: ReadonlyMap<string, string> | 'pending' | undefined;
  /** What is said about converted column sums. */
  note?: React.ReactNode;
}) {
  const { t, i18n } = useTranslation('records');
  const lang = i18n.language;
  const { scope } = usePageScope();
  const { updateRecord } = useAction();
  const filter = bindScope(settings.filter, scope);
  const records = useRecords({
    typeId: type.id,
    ...(filter ? { filter } : {}),
    limit: settings.pageSize,
  });
  const [notice, setNotice] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const dndId = useId();

  const canMove = type.access.update.allow && !column.readonly;
  const canOpen = leads?.('cardClick') !== false;
  const titleField = type.fields.find((f) => f.id === settings.titleFieldId);
  const shown = useMemo(() => cardFields(type, settings), [type, settings]);
  const money = sumField(type, settings);
  const columns = useMemo(() => boardColumns(column, records.rows), [column, records.rows]);
  const rowById = useMemo(() => new Map(records.rows.map((r) => [r.id, r])), [records.rows]);
  const optionLabel = useCallback(
    (optionId: string) => {
      if (optionId === NO_VALUE) return t('board.noValue');
      const o = column.options?.find((x) => x.id === optionId);
      return o ? pickText(o.label, lang) || o.id : optionId;
    },
    [column.options, lang, t],
  );
  const cardName = useCallback(
    (row: RecordRow) => {
      const v = titleField ? row.values[titleField.id] : undefined;
      return typeof v === 'string' && v !== '' ? v : t('board.untitled');
    },
    [titleField, t],
  );

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(ColumnKeyboardSensor, columnKeyboardOptions),
  );

  const move = (row: RecordRow, optionId: string) => {
    setNotice(null);
    updateRecord(type.id, row.id, row.version, { [column.id]: optionId }).catch(
      (error: BlockDataError) => {
        const name = cardName(row);
        setNotice(
          error?.code === 'CONFLICT'
            ? t('board.moveConflict', { name })
            : t('board.moveFailed', { name, column: optionLabel(optionId) }),
        );
      },
    );
  };
  const onDragStart = (e: DragStartEvent) => {
    setNotice(null);
    setActiveId(String(e.active.id));
  };
  const onDragEnd = (e: DragEndEvent) => {
    setActiveId(null);
    const row = rowById.get(String(e.active.id));
    const target = dropTarget(e.over?.id, column);
    if (!row || target === undefined || target === columnOf(row, column)) return;
    move(row, target);
  };

  const announcements: Announcements = {
    onDragStart: ({ active }) => {
      const row = rowById.get(String(active.id));
      return row ? t('board.lifted', { name: cardName(row) }) : undefined;
    },
    onDragOver: ({ active, over }) => {
      const row = rowById.get(String(active.id));
      const target = dropTarget(over?.id, column);
      return row && target !== undefined
        ? t('board.over', { name: cardName(row), column: optionLabel(target) })
        : undefined;
    },
    onDragEnd: ({ active, over }) => {
      const row = rowById.get(String(active.id));
      const target = dropTarget(over?.id, column);
      return row && target !== undefined
        ? t('board.dropped', { name: cardName(row), column: optionLabel(target) })
        : undefined;
    },
    onDragCancel: ({ active }) => {
      const row = rowById.get(String(active.id));
      return row ? t('board.cancelled', { name: cardName(row) }) : undefined;
    },
  };
  const activeRow = activeId ? rowById.get(activeId) : undefined;

  const card = (row: RecordRow, overlay = false) => (
    <CardBody
      row={row}
      titleField={titleField}
      fields={shown}
      lang={lang}
      overlay={overlay}
      untitled={t('board.untitled')}
    />
  );

  return (
    <section data-slot="board-block" data-block-id={id} className="flex flex-col gap-2">
      {notice ? (
        <p role="alert" className="text-destructive text-sm">
          {notice}
        </p>
      ) : null}
      {note}
      <DndContext
        id={dndId}
        sensors={canMove ? sensors : []}
        collisionDetection={columnCollision}
        accessibility={{
          announcements,
          screenReaderInstructions: { draggable: t('board.instructions') },
        }}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setActiveId(null)}
      >
        <div data-slot="board-columns" className="flex items-start gap-3 overflow-x-auto pb-2">
          {columns.map((col) => (
            <Column
              key={col.id}
              column={col}
              label={optionLabel(col.id)}
              droppable={canMove && col.id !== NO_VALUE}
              sum={money ? (sums === 'pending' ? '…' : (sums?.get(col.id) ?? '—')) : undefined}
              sumLabel={money ? pickText(money.name ?? {}, lang) || money.id : ''}
              stops={!canMove && !canOpen && col.rows.length > 0}
            >
              {col.rows.map((row) => (
                <Card
                  key={row.id}
                  row={row}
                  draggable={canMove}
                  locked={activeId !== null}
                  open={canOpen ? () => emit('cardClick', payloadOf(row)) : undefined}
                >
                  {card(row)}
                </Card>
              ))}
            </Column>
          ))}
        </div>
        <DragOverlay dropAnimation={null}>{activeRow ? card(activeRow, true) : null}</DragOverlay>
      </DndContext>
      <BoardStatus status={records.status} count={records.rows.length} error={records.error} />
      {records.hasMore ? (
        <div>
          <Button type="button" variant="outline" size="sm" onClick={records.loadMore}>
            {t('list.loadMore')}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

function Column({
  column,
  label,
  droppable,
  sum,
  sumLabel,
  stops,
  children,
}: {
  column: BoardColumn;
  label: string;
  droppable: boolean;
  sum: string | undefined;
  sumLabel: string;
  /** The cards are no tab stops: the column is one, so that the keyboard can scroll it. */
  stops: boolean;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: columnDropId(column.id),
    disabled: !droppable,
  });
  return (
    <section
      ref={setNodeRef}
      aria-label={label}
      data-slot="board-column"
      data-column-id={column.id}
      data-over={isOver ? '' : undefined}
      className={cn(
        'bg-muted/50 flex w-72 shrink-0 flex-col gap-2 rounded-lg border p-2',
        isOver && 'ring-ring ring-2',
      )}
    >
      <header className="flex flex-wrap items-baseline gap-x-2 px-1">
        <h3 className="text-sm font-medium">{label}</h3>
        <span data-slot="board-column-count" className="text-muted-foreground text-xs">
          {column.rows.length}
        </span>
        {sum !== undefined ? (
          <span
            data-slot="board-column-total"
            title={sumLabel}
            className="text-muted-foreground ms-auto text-xs"
          >
            {sum}
          </span>
        ) : null}
      </header>
      <div
        {...(stops ? { role: 'group', 'aria-label': label, tabIndex: 0 } : {})}
        className={cn(
          'flex max-h-[calc(100vh-12rem)] min-h-12 flex-col gap-2 overflow-y-auto',
          stops && 'focus-visible:ring-ring rounded-md outline-none focus-visible:ring-2',
        )}
      >
        {children}
      </div>
    </section>
  );
}

function Card({
  row,
  draggable,
  locked,
  open,
  children,
}: {
  row: RecordRow;
  draggable: boolean;
  /** A drag is going on: Enter then drops the card instead of opening it. */
  locked: boolean;
  /** Undefined when a click leads nowhere. */
  open: (() => void) | undefined;
  children: React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: row.id,
    disabled: !draggable,
  });
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (draggable) listeners?.onKeyDown?.(e);
    if (!open || locked || e.defaultPrevented) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      open();
    }
  };
  // A `div` with a role: the card holds block content (a native button may not) and dnd-kit sets
  // the same role. A card that does nothing has none of it.
  const button =
    draggable || open
      ? {
          role: 'button',
          tabIndex: 0,
          ...(draggable ? { ...attributes, ...listeners } : {}),
          onKeyDown,
          ...(open ? { onClick: open } : {}),
        }
      : {};
  return (
    <div
      ref={setNodeRef}
      {...button}
      data-slot="board-card"
      data-card-id={row.id}
      data-draggable={draggable ? '' : undefined}
      className={cn(
        'bg-card text-card-foreground focus-visible:ring-ring rounded-md border p-2 text-sm shadow-xs outline-none focus-visible:ring-2',
        draggable ? 'cursor-grab select-none' : open && 'cursor-pointer',
        isDragging && 'opacity-40',
      )}
    >
      {children}
    </div>
  );
}

function CardBody({
  row,
  titleField,
  fields,
  lang,
  overlay,
  untitled,
}: {
  row: RecordRow;
  titleField: ResolvedField | undefined;
  fields: readonly ResolvedField[];
  lang: string;
  overlay: boolean;
  untitled: string;
}) {
  const body = (
    <div className="flex flex-col gap-1">
      <div className="font-medium" data-slot="board-card-title">
        {titleField ? (
          <FieldValue field={titleField} value={row.values[titleField.id]} converted={false} />
        ) : (
          untitled
        )}
      </div>
      {fields.map((f) =>
        isEmpty(row.values[f.id]) ? null : (
          <div key={f.id} data-field-id={f.id} className="flex flex-col">
            <span className="text-muted-foreground text-xs">{pickText(f.name, lang) || f.key}</span>
            <FieldValue field={f} value={row.values[f.id]} converted={false} />
          </div>
        ),
      )}
    </div>
  );
  return overlay ? (
    <div
      data-slot="board-card-overlay"
      className="bg-card text-card-foreground cursor-grabbing rounded-md border p-2 text-sm shadow-md"
    >
      {body}
    </div>
  ) : (
    body
  );
}

function BoardStatus({
  status,
  count,
  error,
}: {
  status: 'pending' | 'success' | 'error';
  count: number;
  error: { message: string } | null;
}) {
  const { t } = useTranslation('records');
  if (status === 'pending') {
    return <p className="text-muted-foreground text-sm">{t('list.loading')}</p>;
  }
  if (status === 'error' || error) {
    return (
      <p role="alert" className="text-destructive text-sm">
        {t('list.loadFailed')}
      </p>
    );
  }
  if (count === 0) {
    return (
      <p data-slot="board-empty" className="text-muted-foreground text-sm">
        {t('board.noCards')}
      </p>
    );
  }
  return null;
}
