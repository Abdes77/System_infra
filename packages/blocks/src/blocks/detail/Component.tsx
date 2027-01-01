// The detail block in the page: one record read-only, its fields in sections, an edit button
// (event `edit`) for a user who may change the record and, with `showDelete`, a delete button
// (event `deleted`). While the record is being deleted the block draws the row it holds.
import type { ResolvedRecordType } from '@erp/config';
import { text as pickText, useTranslation } from '@erp/i18n';
import type { RecordRow } from '@erp/records/model';
import { Card } from '@erp/ui';
import { useMemo } from 'react';
import type { BlockProps } from '../../contract.ts';
import { ComputedNotes, ComputedValue } from '../../fields/ComputedValue.tsx';
import { useReadWhenReady, useRowComputed } from '../../fields/computed.ts';
import { Files } from '../../fields/Files.tsx';
import { modesOf } from '../../fields/modes.ts';
import { useFormulaPlans, usePageScope, useRecord } from '../../hooks.ts';
import { resolveRecordId, resolveSections, storedValue } from '../form/model.ts';
import { Actions } from './Actions.tsx';
import { DeleteDialog, Deleted } from './DeleteDialog.tsx';
import type { DetailSettings } from './settings.ts';
import { useDelete } from './useDelete.ts';

function Notice({ id, children, alert }: { id: string; children: string; alert?: boolean }) {
  return (
    <section
      data-slot="detail-block"
      data-block-id={id}
      role={alert ? 'alert' : undefined}
      className={alert ? 'text-destructive' : 'text-muted-foreground'}
    >
      {children}
    </section>
  );
}

export default function DetailBlock(props: BlockProps<DetailSettings>) {
  const { t } = useTranslation('records');
  const { recordTypes, scope } = usePageScope();
  const type = recordTypes.find((x) => x.id === props.settings.typeId);
  const recordId = resolveRecordId(props.settings.recordId, scope);
  const removal = useDelete(recordId, props.emit);
  const record = useRecord(props.settings.typeId, type && !removal.deleted ? recordId : null);
  const { id } = props;
  if (!type) return <Notice id={id}>{t('detail.unavailable')}</Notice>;
  if (!recordId) return <Notice id={id}>{t('detail.noRecord')}</Notice>;
  if (removal.deleted) return <Deleted id={id} />;
  if (!removal.held && record.status === 'pending') {
    return <Notice id={id}>{t('detail.loading')}</Notice>;
  }
  if (!removal.held && record.status === 'error') {
    return (
      <Notice id={id} alert>
        {t('detail.loadFailed')}
      </Notice>
    );
  }
  const row = removal.held ?? record.row;
  if (!row) return <Notice id={id}>{t('detail.notFound')}</Notice>;
  const onDelete = props.settings.showDelete && type.access.delete.allow ? removal.open : undefined;
  return (
    <>
      <DetailView {...props} type={type} row={row} reread={record.refetch} onDelete={onDelete} />
      <DeleteDialog type={type} removal={removal} reread={record.refetch} />
    </>
  );
}

/** The ids of a field that holds files; null for every other field, and for one without a file. */
function fileIds(field: { type: string }, value: unknown): string[] | null {
  return field.type === 'attachment' && Array.isArray(value) && value.length > 0 ? value : null;
}

function DetailView({
  id,
  settings,
  emit,
  leads,
  type,
  row,
  reread,
  onDelete,
}: BlockProps<DetailSettings> & {
  type: ResolvedRecordType;
  row: RecordRow;
  reread(): void;
  onDelete: ((row: RecordRow, opener: HTMLElement) => void) | undefined;
}) {
  const { t, i18n } = useTranslation('records');
  const lang = i18n.language;
  const sections = useMemo(
    () => resolveSections(type, settings.sections, false),
    [type, settings.sections],
  );
  // "Edit" opens a page, so it is drawn only when its event leads there (`BlockProps.leads`). A
  // button that acts in the block itself, such as deleting the record, leads to no page: an unbound
  // event never hides it.
  const canEdit = type.access.update.allow && leads?.('edit') !== false;
  const plans = useFormulaPlans(type.id);
  const modes = modesOf(plans);
  const fieldIds = sections.flatMap((s) => s.fields.map((f) => f.ref));
  const computed = useRowComputed(type.id, [row.id], fieldIds, plans);
  useReadWhenReady(computed, [row.id], fieldIds, reread);
  return (
    <section
      data-slot="detail-block"
      data-block-id={id}
      data-record-id={row.id}
      className="flex flex-col gap-4"
    >
      <Actions
        canEdit={canEdit}
        row={row}
        showPdf={settings.showPdf}
        emit={emit}
        onDelete={onDelete}
      />
      {sections.map((section, i) => (
        <Card key={i} data-slot="detail-section" className="gap-5 p-4 shadow-none sm:p-6">
          {section.title ? (
            <h3 className="text-base font-bold">{pickText(section.title, lang)}</h3>
          ) : null}
          <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(200px,100%),1fr))] gap-x-6 gap-y-5">
            {section.fields.map((f) => {
              const files = fileIds(f.field, storedValue(row, f));
              const isWide = f.field.type === 'longText' || files !== null;
              return (
                <div
                  key={f.ref}
                  data-field={f.ref}
                  className={`flex min-w-0 flex-col gap-1 ${isWide ? 'col-span-full' : ''}`}
                >
                  <dt className="text-[13px] text-muted-foreground">
                    {f.system ? t(`list.system.${f.ref}`) : pickText(f.name ?? {}, lang) || f.ref}
                  </dt>
                  <dd className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold [overflow-wrap:anywhere] [&>[data-type=choice]]:max-w-full [&>[data-type=choice]]:shrink [&>[data-type=choice]]:whitespace-normal">
                    {files ? (
                      <Files typeId={type.id} recordId={row.id} fieldId={f.ref} ids={files} />
                    ) : (
                      <ComputedValue
                        field={f.field}
                        value={storedValue(row, f)}
                        entry={computed.entry(row.id, f.ref)}
                        loading={modes[f.ref] === 'read' && computed.loading}
                        choiceAs="badge"
                      />
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
        </Card>
      ))}
      <ComputedNotes entries={fieldIds.map((ref) => computed.entry(row.id, ref))} />
    </section>
  );
}
