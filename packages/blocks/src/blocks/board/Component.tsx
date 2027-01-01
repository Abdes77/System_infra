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
import type { RecordRow, FieldValue as StoredValue } from '@erp/records/model';
import { Button, cn } from '@erp/ui';
import { type KeyboardEvent, useCallback, useId, useMemo, useState } from 'react';
import type { BlockProps, TotalsQuery } from '../../contract.ts';
import { ConvertedNote } from '../../fields/ConvertedNote.tsx';
import { ConvertGate } from '../../fields/ConvertGate.tsx';
import {
  type ComputedModes,
  ComputedNotes,
  ComputedValue,
  Filling,
  modesOf,
  type RowComputed,
  useFilling,
  useReadWhenReady,
  useRowComputed,
} from '../../fields/index.ts';
import { useConvertedTotals } from '../../fields/useConvertedTotals.ts';
import {
  type BlockDataError,
  type MeasureMoney,
  useAction,
  useFormulaPlans,
  usePageScope,
  useRecords,
} from '../../hooks.ts';
import { useWithView, ViewNotice } from '../figure/ViewGate.tsx';
import { bindScope, knownSort } from '../list/query.ts';
import { type BoardQuery, boardWithView } from '../view.ts';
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
  formatSum,
  NO_VALUE,
  sumField,
  totalsOf,
} from './model.ts';
import type { BoardSettings } from './settings.ts';

/** Title fields whose stored value is an id: a card is never called by it. */
const HOLDS_ID = new Set<string>(['reference', 'user', 'orgUnit', 'legalEntity']);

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

/** The board with its saved view, when it names one: the view's filter and sort on top of its own. */
export default function BoardBlock(props: BlockProps<BoardSettings>) {
  const { t } = useTranslation('records');
  const { recordTypes } = usePageScope();
  const shown = useWithView(props.settings, boardWithView);
  const notice = (problem: 'unavailable' | 'mismatch' | 'too_complex') => (
    <ViewNotice
      slot="board-block"
      id={props.id}
      problem={problem}
      mismatch={t('board.unavailable')}
    />
  );
  if ('problem' in shown && shown.problem === 'unavailable') return notice(shown.problem);
  const type = recordTypes.find((x) => x.id === props.settings.typeId);
  const column = type ? columnField(type, props.settings) : undefined;
  if (!type || !column) return notice('mismatch');
  if ('problem' in shown) return notice(shown.problem);
  const { settings } = shown;
  // The whole board waits for the money context: mounted once, it keeps what the user does. The
  // plans, which may say later whether there is a sum, do not change what stands here.
  return (
    <ConvertGate
      on={settings.convertMoney && sumField(type, settings) !== undefined}
      pending={<BoardPending id={props.id} />}
    >
      {(convert) => (
        <Board {...props} settings={settings} type={type} column={column} convert={convert} />
      )}
    </ConvertGate>
  );
}

type ViewProps = BlockProps<BoardQuery> & { type: ResolvedRecordType; column: ResolvedField };

function BoardPending({ id }: { id: string }) {
  const { t } = useTranslation('records');
  return (
    <section data-slot="board-block" data-block-id={id}>
      <p className="text-muted-foreground text-sm">{t('list.loading')}</p>
    </section>
  );
}

function Board({
  id,
  settings,
  emit,
  leads,
  type,
  column,
  convert,
}: ViewProps & {
  /** Whether the column sums are asked converted. */
  convert: boolean;
}) {
  const { t, i18n } = useTranslation('records');
  const lang = i18n.language;
  const { scope } = usePageScope();
  const plans = useFormulaPlans(type.id);
  const modes = useMemo(() => modesOf(plans), [plans]);
  const { updateRecord } = useAction();
  const filter = bindScope(settings.filter, scope);
  // A view's sort; a field computed on read is left out, as in the list.
  const sort = settings.sort && knownSort(type, settings.sort, modes);
  const records = useRecords({
    typeId: type.id,
    ...(filter ? { filter } : {}),
    ...(sort ? { sort } : {}),
    limit: settings.pageSize,
  });
  const filling = useFilling(records, JSON.stringify([type.id, filter, sort]));
  const [notice, setNotice] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const dndId = useId();

  const canMove = type.access.update.allow && !column.readonly;
  const canOpen = leads?.('cardClick') !== false;
  const titleField = type.fields.find((f) => f.id === settings.titleFieldId);
  const shown = useMemo(() => cardFields(type, settings), [type, settings]);
  const money = sumField(type, settings, modes);
  const sums = totalsOf(type, settings, scope, modes);
  const rowIds = records.rows.map((r) => r.id);
  const fieldIds = [...(titleField ? [titleField.id] : []), ...shown.map((f) => f.id)];
  const computed = useRowComputed(type.id, rowIds, fieldIds, plans);
  useReadWhenReady(computed, rowIds, fieldIds, records.refetch);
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
      const named = titleField && !HOLDS_ID.has(titleField.type);
      const v = named ? shownValue(computed, row, titleField.id) : undefined;
      return typeof v === 'string' && v !== '' ? v : t('board.untitled');
    },
    [titleField, computed, t],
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
      computed={computed}
      modes={modes}
      overlay={overlay}
      untitled={t('board.untitled')}
    />
  );

  // The keys reach the columns through a card; without one, the row that scrolls takes the focus.
  const scroller =
    records.rows.length === 0
      ? { role: 'group', tabIndex: 0, 'aria-label': pickText(type.pluralName, lang) || type.key }
      : {};

  return (
    <section data-slot="board-block" data-block-id={id} className="flex flex-col gap-2">
      {notice ? (
        <p role="alert" className="text-destructive text-sm">
          {notice}
        </p>
      ) : null}
      {sums && convert ? <SumsNote query={sums} /> : null}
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
        {/* Its columns scroll in here: their width together must not widen the page beside a sidebar. */}
        <div
          data-slot="board-columns"
          {...scroller}
          className="flex items-start gap-3 overflow-x-auto pb-2 contain-inline-size"
        >
          {columns.map((col, at) => (
            <Column
              key={col.id}
              column={col}
              label={optionLabel(col.id)}
              droppable={canMove && col.id !== NO_VALUE}
              sum={
                sums ? (
                  <ColumnSum query={sums} convert={convert} columnId={col.id} first={at === 0} />
                ) : undefined
              }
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
      <BoardStatus
        status={records.status}
        count={records.rows.length}
        error={records.error}
        filling={filling}
        onRetry={records.refetch}
      />
      {records.hasMore ? (
        <div>
          <Button type="button" variant="outline" size="sm" onClick={records.loadMore}>
            {t('list.loadMore')}
          </Button>
        </div>
      ) : null}
      <ComputedNotes
        entries={rowIds.flatMap((rowId) => fieldIds.map((f) => computed.entry(rowId, f)))}
      />
    </section>
  );
}

/** What the value of a card's field is: the computed one when there is an answer for it. */
function shownValue(
  computed: RowComputed,
  row: RecordRow,
  fieldId: string,
): StoredValue | undefined {
  const entry = computed.entry(row.id, fieldId);
  return entry ? (entry.value ?? undefined) : row.values[fieldId];
}

/**
 * The sum in the header of a column. Every column asks the same totals, which the runtime reads
 * once. The hook stands here and not above the board: the plans may say only later that there is a
 * sum, and the cards, a drag and the focus stay as they are then.
 */
function ColumnSum({
  query,
  convert,
  columnId,
  first,
}: {
  query: TotalsQuery;
  convert: boolean;
  columnId: string;
  first: boolean;
}) {
  const { t, i18n } = useTranslation('records');
  const totals = useConvertedTotals(query, convert);
  const filling = useFilling(totals, JSON.stringify(query));
  if (filling) {
    // One column asks again for all of them.
    return first ? (
      <Filling short onRetry={() => totals.refetch?.()} />
    ) : (
      t('computed.fillingShort')
    );
  }
  if (totals.status !== 'success') return '…';
  const group = totals.groups.find(
    (g) => (typeof g.key === 'string' ? g.key : NO_VALUE) === columnId,
  );
  const money = group?.values[0];
  return formatSum(
    Array.isArray(money) ? (money as MeasureMoney[]) : [],
    i18n.language,
    totals.conversion,
  );
}

/** What is said once, above the columns, about their converted sums. */
function SumsNote({ query }: { query: TotalsQuery }) {
  const totals = useConvertedTotals(query, true);
  return <ConvertedNote conversion={totals.conversion} refused={totals.refused} />;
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
  sum: React.ReactNode;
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
  computed,
  modes,
  overlay,
  untitled,
}: {
  row: RecordRow;
  titleField: ResolvedField | undefined;
  fields: readonly ResolvedField[];
  lang: string;
  computed: RowComputed;
  modes: ComputedModes;
  overlay: boolean;
  untitled: string;
}) {
  const value = (f: ResolvedField) => (
    <ComputedValue
      field={f}
      value={row.values[f.id]}
      entry={computed.entry(row.id, f.id)}
      loading={modes[f.id] === 'read' && computed.loading}
      converted={false}
    />
  );
  // A field without a value is left off the card, unless there is something to say about it.
  const hidden = (f: ResolvedField) => {
    const entry = computed.entry(row.id, f.id);
    if (entry?.error || entry?.stale || entry?.partial) return false;
    if (!entry && modes[f.id] === 'read' && computed.loading) return false;
    return isEmpty(shownValue(computed, row, f.id));
  };
  const body = (
    <div className="flex flex-col gap-1">
      <div className="font-medium" data-slot="board-card-title">
        {titleField ? value(titleField) : untitled}
      </div>
      {fields.map((f) =>
        hidden(f) ? null : (
          <div key={f.id} data-field-id={f.id} className="flex flex-col">
            <span className="text-muted-foreground text-xs">{pickText(f.name, lang) || f.key}</span>
            {/* The mark stands beside the value, not below it. */}
            <span>{value(f)}</span>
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
  filling,
  onRetry,
}: {
  status: 'pending' | 'success' | 'error';
  count: number;
  error: { message: string } | null;
  /** A field the board filters by is still being calculated. */
  filling: boolean;
  onRetry(): void;
}) {
  const { t } = useTranslation('records');
  if (filling) return <Filling onRetry={onRetry} />;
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
