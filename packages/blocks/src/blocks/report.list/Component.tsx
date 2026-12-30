// The list of a report in the page: `useRecords` with the condition, range and sort of the file, the
// file's headings, and in each cell the words the file prints (packages/blocks/test/report/list.test.tsx
// compares them). A name comes by `valueText`, never through `FieldValue`, which shows the id of a
// record or a person whose name the person may not read.
import { text as pickText } from '@erp/i18n';
import { fieldHeading, type ReportField, valueText } from '@erp/print/report/screen';
import type { RecordRow, FieldValue as StoredValue } from '@erp/records/model';
import { Button, Skeleton, TableCell, TableRow } from '@erp/ui';
import { useLayoutEffect, useRef, useState } from 'react';
import type { BlockProps } from '../../contract.ts';
import { FieldValue, type WidgetField } from '../../fields/index.ts';
import { useRecords } from '../../hooks.ts';
import {
  NO_ANSWERS,
  nameAsks,
  type ReportAnswers,
  type ReportPage,
  reportContext,
  useReportPage,
} from '../../report/context.ts';
import { Load } from '../../report/Load.tsx';
import { ReportFrame, type ReportState } from '../../report/ReportFrame.tsx';
import { alignOf, ReportTable, type TableNode } from '../../report/ReportTable.tsx';
import { type ListRead, listRead } from './query.ts';
import type { ListSettings } from './settings.ts';

export { data } from './query.ts';

export default function ReportListBlock({ id, settings }: BlockProps<ListSettings>) {
  const page = useReportPage();
  const read = listRead(settings, page.scope, page);
  // The type or a field is not the person's: nothing is drawn and nothing is said.
  if (!read) return null;
  return (
    <div data-slot="report-list-block" data-block-id={id} className="min-w-0">
      <Drawn settings={settings} page={page} read={read} />
    </div>
  );
}

interface DrawnProps {
  settings: ListSettings;
  page: ReportPage;
  read: ListRead;
}

function Drawn({ settings, page, read: { query, columns } }: DrawnProps) {
  const { rows, status, error, hasMore, loadMore, refetch } = useRecords(query);
  const box = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  /** The number of rows there were when more were asked for. */
  const [asked, setAsked] = useState<number | null>(null);
  const waits = asked === rows.length && hasMore && status === 'success';
  useLayoutEffect(() => {
    if (asked === null || waits) return;
    setAsked(null);
    // With the last page the button goes: the focus it had stays with the list.
    if (!more.current && document.activeElement === document.body) {
      const table = box.current?.querySelector<HTMLElement>('[data-slot="report-table"]');
      (table ?? box.current)?.focus({ preventScroll: true });
    }
  }, [asked, waits]);

  const ctx = reportContext(page, NO_ANSWERS);
  const type = page.recordTypes.find((t) => t.id === settings.typeId);
  const title = settings.title ? pickText(settings.title, ctx.lang) : '';
  const state: ReportState =
    status === 'error'
      ? { is: 'error', error, typeId: settings.typeId }
      : { is: status === 'pending' ? 'loading' : rows.length === 0 ? 'empty' : 'ready' };
  const node: TableNode = {
    kind: 'table',
    columns: columns.map((field) => fieldHeading(ctx, field)),
    rows: [],
    align: columns.map(({ type }) => (type === 'number' || type === 'money' ? 'end' : 'start')),
  };
  // The pages as they were asked for: the names of one are its own read, so a page that comes later
  // leaves the rows before it as they stand.
  const pages = Array.from({ length: Math.ceil(rows.length / query.limit) }, (_, i) =>
    rows.slice(i * query.limit, (i + 1) * query.limit),
  );
  return (
    <div ref={box} tabIndex={-1} className="min-w-0 outline-none">
      <ReportFrame title={title} state={state} onRetry={async () => await refetch()}>
        <ReportTable
          caption={title || pickText(type?.pluralName ?? {}, ctx.lang)}
          node={node}
          rows={pages.map((some, i) => (
            <Rows key={i} rows={some} columns={columns} node={node} page={page} />
          ))}
        />
        {hasMore ? (
          <Button
            ref={more}
            type="button"
            variant="outline"
            className="self-end max-sm:h-11"
            onClick={() => {
              setAsked(rows.length);
              loadMore();
            }}
          >
            {ctx.t('records:list.loadMore')}
          </Button>
        ) : null}
        <span role="status" className="sr-only">
          {waits ? ctx.t('reports:screen.loading') : ''}
        </span>
      </ReportFrame>
    </div>
  );
}

/** The types whose text is a name to look up, or that `FieldValue` does not draw as the file does. */
const BY_TEXT: ReadonlySet<string> = new Set([
  'reference',
  'multiReference',
  'user',
  'legalEntity',
  'orgUnit',
  'attachment',
]);

/** A system value is a member of the row. */
const storedIn = (row: RecordRow, field: ReportField): unknown =>
  field.system ? (row as unknown as Record<string, unknown>)[field.id] : row.values[field.id];

interface RowsProps {
  rows: readonly RecordRow[];
  columns: readonly ReportField[];
  node: TableNode;
  page: ReportPage;
}

function Rows({ rows, columns, node, page }: RowsProps) {
  const values = rows.flatMap((row) =>
    columns.map((field) => ({ field, value: storedIn(row, field) })),
  );
  return (
    <Load asks={nameAsks(values)}>
      {(named) => {
        const ctx = reportContext(page, named);
        const cell = (field: ReportField, value: unknown) => {
          if (!BY_TEXT.has(field.type)) {
            return (
              <FieldValue
                field={{ ...field, key: field.id } as WidgetField}
                value={value as StoredValue | null | undefined}
                converted={false}
              />
            );
          }
          if (!isOnItsWay(field, value, named)) return <bdi>{valueText(ctx, field, value)}</bdi>;
          return (
            <>
              <span className="sr-only">{ctx.t('reports:screen.loading')}</span>
              <Skeleton className="h-5" />
            </>
          );
        };
        return rows.map((row) => (
          <TableRow key={row.id}>
            {columns.map((field, i) => (
              <TableCell key={i} className={`px-3 tabular-nums ${alignOf(node, i)}`}>
                {/* As wide as its text, up to 20 rem; what is longer wraps. */}
                {node.align?.[i] === 'end' ? (
                  cell(field, storedIn(row, field))
                ) : (
                  <div className="w-max max-w-80 whitespace-normal wrap-anywhere">
                    {cell(field, storedIn(row, field))}
                  </div>
                )}
              </TableCell>
            ))}
          </TableRow>
        ));
      }}
    </Load>
  );
}

/** Whether a name of this value is not here and may still come. */
function isOnItsWay(field: ReportField, value: unknown, named: ReportAnswers): boolean {
  if (!named.naming) return false;
  return nameAsks([{ field, value }]).some((ask) => {
    if (ask.as === 'labels') return ask.ids.some((id) => !named.labels[ask.typeId]?.[id]);
    if (ask.as === 'people') return ask.ids.some((id) => !named.people[id]);
    return ask.as === 'entities' && !named.entities[String(value).toLowerCase()];
  });
}
