// The rows the AI chose, read again in one read with the person's own rights. What does not come
// back, and every column the person does not have, is counted and never named.
import type { ResolvedField, ResolvedRecordType } from '@erp/config';
import { text as pickText, useTranslation } from '@erp/i18n';
import type { RecordRow } from '@erp/records/model';
import {
  Button,
  Skeleton,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { useState } from 'react';
import { useRecordOpener, useRecords, useRecordTypes } from '../../../hooks.ts';
import { PlainValue } from './PlainValue.tsx';
import { useValueWords } from './value-words.ts';

/** The most records a table part holds (the server's `show_table`). */
const MOST_IDS = 20;
/** Rows drawn before "Show all". */
const FIRST_ROWS = 10;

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
  return <KnownTable {...props} type={type} />;
}

function KnownTable({ type, ids, fieldIds }: PartTableProps & { type: ResolvedRecordType }) {
  const { t, i18n } = useTranslation('records');
  const lang = i18n.language;
  const [all, setAll] = useState(false);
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
      <div role="status" className="flex w-full flex-col gap-2">
        <span className="sr-only">{t('chat.parts.tableLoading')}</span>
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-full" />
      </div>
    );
  }
  if (records.status === 'error' || records.error) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <p className="text-muted-foreground">{t('chat.parts.tableFailed')}</p>
        <Button type="button" variant="outline" size="sm" onClick={records.refetch}>
          {t('chat.history.retry')}
        </Button>
      </div>
    );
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
    <div data-slot="part-table" className="flex w-full min-w-0 flex-col items-start gap-1.5">
      {none ? (
        <p className="text-sm font-medium">{caption}</p>
      ) : (
        // This frame is the one that scrolls, so that the keyboard can; not the table's own.
        <section
          aria-label={t('chat.parts.table', { type: caption })}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a region that scrolls needs the focus.
          tabIndex={0}
          className="w-full max-w-full overflow-x-auto rounded-lg border [&>[data-slot=table-container]]:overflow-visible"
        >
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
                        <TableCell key={field.id}>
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
        </section>
      )}
      {!none && shown.length < wanted.length ? (
        <Button type="button" variant="outline" size="sm" onClick={() => setAll(true)}>
          {t('chat.parts.showAll', { total: wanted.length })}
        </Button>
      ) : null}
      {notes.length > 0 ? <p className="text-muted-foreground text-xs">{notes.join(' ')}</p> : null}
    </div>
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
