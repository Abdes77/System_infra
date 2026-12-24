// The rows the outside system answered, as the import would read them, under the names of the
// fields they would fill.
import type { ImportDefinition } from '@erp/api-contract';
import { text, useTranslation } from '@erp/i18n';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@erp/ui';
import type { api } from '../../../api';
import { TABLE_HEAD_CLASS } from '../parts/controls';
import type { RecordType } from './schedule-form';

export type Preview = Awaited<ReturnType<typeof api.importSchedules.preview>>;

export function PreviewRows({
  preview,
  type,
}: {
  preview: Preview;
  /** The type the previewed definition names. */
  type: RecordType | undefined;
}) {
  const { t, i18n } = useTranslation('imports');
  const name = ({
    fieldId,
    part,
  }: Pick<ImportDefinition['mapping'][number], 'fieldId' | 'part'>) => {
    const field = type?.fields.find((f) => f.id === fieldId);
    if (!field) return t('unseenField');
    const label = text(field.name, i18n.language);
    return part ? t('currencyOf', { field: label }) : label;
  };
  if (preview.rows.length === 0) {
    return <p className="m-0 text-sm text-muted-foreground">{t('editor.noRows')}</p>;
  }
  return (
    <div className="flex flex-col gap-1.5">
      {/* A region of its own that takes the focus, so that the rows scroll by keyboard. */}
      <section
        aria-label={t('editor.previewLabel')}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region needs the focus.
        tabIndex={0}
        className="max-h-72 overflow-auto rounded-xl border bg-card outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 [&>[data-slot=table-container]]:overflow-visible"
      >
        <Table aria-label={t('editor.previewLabel')}>
          <TableHeader>
            <TableRow>
              {preview.columns.map((c) => (
                <TableHead key={`${c.fieldId}:${c.part}`} className={TABLE_HEAD_CLASS}>
                  {name(c)}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {preview.rows.map((cells, at) => (
              <TableRow key={at}>
                {preview.columns.map((c, i) => (
                  <TableCell key={`${c.fieldId}:${c.part}`} className="px-3">
                    <bdi>{cells[i]}</bdi>
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
      {preview.truncated ? (
        <p className="m-0 text-[13px] text-muted-foreground">
          {t('editor.truncated', { count: preview.rows.length })}
        </p>
      ) : null}
    </div>
  );
}
