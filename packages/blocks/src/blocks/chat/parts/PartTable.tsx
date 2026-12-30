// The rows the AI chose, read again in one read with the person's own rights. What does not come
// back, and every column the person does not have, is counted and never named.
import type { ResolvedField, ResolvedRecordType } from '@erp/config';
import { text as pickText, useTranslation } from '@erp/i18n';
import type { RecordRow } from '@erp/records/model';
import {
  Skeleton,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { useRef, useState } from 'react';
import { useRecordOpener, useRecords, useRecordTypes } from '../../../hooks.ts';
import { PartFailed, PartRoot, ShowAll, TableFrame } from './PartFrame.tsx';
import { PlainValue } from './PlainValue.tsx';
import { useValueWords } from './value-words.ts';

/** The most records a table part holds (the server's `show_table`). */
const MOST_IDS = 20;
/** Rows drawn before "Show all". */
const FIRST_ROWS = 10;
/** Values that stay on one line; the others wrap, so that a narrow table hides fewer columns. */
const ONE_LINE: ReadonlySet<ResolvedField['type']> = new Set([
  'number',
  'money',
  'date',
  'dateTime',
  'phone',
  'boolean',
]);

export interface PartTableProps {
  typeId: string;
  ids: string[];
  fieldIds: string[];
}

export function PartTable(props: PartTableProps) {
  const { t } = useTranslation('records');
  const type = useRecordTypes().find((r) => r.id === props.typeId);
  if (!type) {
    return <p className="text-muted-foreground text-sm">{t('chat.parts.notAvailable')}</p>;
  }
  return (
    <PartRoot slot="part-table">
      <KnownTable {...props} type={type} />
    </PartRoot>
  );
}

function KnownTable({ type, ids, fieldIds }: PartTableProps & { type: ResolvedRecordType }) {
  const { t, i18n } = useTranslation('records');
  const lang = i18n.language;
  const [all, setAll] = useState(false);
  const frame = useRef<HTMLElement>(null);
  const wanted = [...new Set(ids)];
  const records = useRecords({
    typeId: type.id,
    filter: {
      v: 1,
      root: { op: 'in', left: { field: 'id' }, right: wanted.map((value) => ({ value })) },
    },
    limit: wanted.length,
  });
  const caption = pickText(type.pluralName, lang);

  if (records.status === 'pending') {
    return (
      <div className="flex w-full flex-col gap-2">
        <span className="sr-only">{t('chat.parts.tableLoading')}</span>
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-full" />
      </div>
    );
  }
  if (records.status === 'error' || records.error) {
    return <PartFailed text={t('chat.parts.tableFailed')} retry={records.refetch} />;
  }

  const chosen = [...new Set(fieldIds)];
  const fields = chosen.flatMap((id) => type.fields.find((f) => f.id === id) ?? []);
  const lost = chosen.length - fields.length;
  // With none of the chosen columns left, the rows are still told apart by their label.
  const label = type.fields.find((f) => f.id === type.labelFieldId) ?? type.fields[0];
  const columns: ResolvedField[] = fields.length > 0 ? fields : label ? [label] : [];
  const found = new Map(records.rows.map((row) => [row.id, row]));
  const missing = wanted.filter((id) => !found.has(id)).length;
  const shown = all ? wanted : wanted.slice(0, FIRST_ROWS);
  const none = missing === wanted.length || columns.length === 0;
  const notes = [
    ...(!none && shown.length < wanted.length
      ? [t('chat.parts.showing', { shown: shown.length, total: wanted.length })]
      : []),
    ...(missing > 0 ? [t('chat.parts.missing', { count: missing })] : []),
    ...(lost > 0 ? [t('chat.parts.columns', { count: lost })] : []),
    ...(ids.length >= MOST_IDS ? [t('chat.parts.most')] : []),
  ];

  return (
    <>
      {none ? (
        <p className="text-sm font-medium">{caption}</p>
      ) : (
        <TableFrame frame={frame} label={t('chat.parts.table', { type: caption })}>
          <Table>
            <TableCaption className="mt-0 caption-top px-2 py-1.5 text-start">
              {caption}
            </TableCaption>
            <TableHeader>
              <TableRow>
                {columns.map((field) => (
                  <TableHead key={field.id}>
                    {pickText(field.name ?? {}, lang) || field.key}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((id) => {
                const row = found.get(id);
                return (
                  <TableRow key={id}>
                    {row ? (
                      columns.map((field, i) => (
                        <TableCell
                          key={field.id}
                          className={ONE_LINE.has(field.type) ? undefined : 'whitespace-normal'}
                        >
                          {i === 0 ? (
                            <OpenCell type={type} field={field} row={row} />
                          ) : (
                            <PlainValue field={field} value={row.values[field.id]} />
                          )}
                        </TableCell>
                      ))
                    ) : (
                      <TableCell colSpan={columns.length} className="text-muted-foreground">
                        {t('chat.parts.notAvailable')}
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableFrame>
      )}
      {!none && shown.length < wanted.length ? (
        <ShowAll total={wanted.length} frame={frame} onShow={() => setAll(true)} />
      ) : null}
      {notes.length > 0 ? <p className="text-muted-foreground text-xs">{notes.join(' ')}</p> : null}
    </>
  );
}

/** The first cell: its value is the button that opens the record, where a page shows the type. */
function OpenCell({
  type,
  field,
  row,
}: {
  type: ResolvedRecordType;
  field: ResolvedField;
  row: RecordRow;
}) {
  const { t, i18n } = useTranslation('records');
  const opener = useRecordOpener();
  const value = row.values[field.id];
  const words = useValueWords(field, value);
  // Until its name is there a button would be called "Not available".
  if (words.status === 'pending' || !opener || opener.hrefOf(type.id, row.id) === null) {
    return <PlainValue field={field} value={value} />;
  }
  return (
    <button
      type="button"
      className="cursor-pointer text-start font-medium underline underline-offset-2"
      aria-label={t('chat.parts.open', {
        label: words.text ?? t('chat.parts.notAvailable'),
        type: pickText(type.name, i18n.language),
      })}
      onClick={() => opener.open(type.id, row.id)}
    >
      <PlainValue field={field} value={value} />
    </button>
  );
}
