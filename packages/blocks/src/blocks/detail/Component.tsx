// The detail block in the page: one record read-only, its fields in sections, and an edit
// button (event `edit`) for a user who may change the record.
import type { ResolvedRecordType } from '@erp/config';
import { text as pickText, useTranslation } from '@erp/i18n';
import type { RecordRow } from '@erp/records/model';
import { Button } from '@erp/ui';
import { useMemo } from 'react';
import type { BlockProps } from '../../contract.ts';
import { FieldValue } from '../../fields/index.ts';
import { useAction, usePageScope, useRecord } from '../../hooks.ts';
import { payloadOf, resolveRecordId, resolveSections, storedValue } from '../form/model.ts';
import type { DetailSettings } from './settings.ts';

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
  const record = useRecord(props.settings.typeId, type ? recordId : null);
  const { id } = props;
  if (!type) return <Notice id={id}>{t('detail.unavailable')}</Notice>;
  if (!recordId) return <Notice id={id}>{t('detail.noRecord')}</Notice>;
  if (record.status === 'pending') return <Notice id={id}>{t('detail.loading')}</Notice>;
  if (record.status === 'error') {
    return (
      <Notice id={id} alert>
        {t('detail.loadFailed')}
      </Notice>
    );
  }
  if (!record.row) return <Notice id={id}>{t('detail.notFound')}</Notice>;
  return <DetailView {...props} type={type} row={record.row} />;
}

function DetailView({
  id,
  settings,
  emit,
  leads,
  type,
  row,
}: BlockProps<DetailSettings> & { type: ResolvedRecordType; row: RecordRow }) {
  const { t, i18n } = useTranslation('records');
  const lang = i18n.language;
  const { printPage } = useAction();
  const sections = useMemo(
    () => resolveSections(type, settings.sections, false),
    [type, settings.sections],
  );
  // "Edit" opens a page, so it is drawn only when its event leads there (`BlockProps.leads`). A
  // button that acts in the block itself, such as deleting the record, leads to no page: an unbound
  // event never hides it.
  const canEdit = type.access.update.allow && leads?.('edit') !== false;
  return (
    <section
      data-slot="detail-block"
      data-block-id={id}
      data-record-id={row.id}
      className="flex flex-col gap-4"
    >
      {sections.map((section, i) => (
        <div key={i} data-slot="detail-section" className="flex flex-col gap-2">
          {section.title ? (
            <h3 className="text-base font-semibold">{pickText(section.title, lang)}</h3>
          ) : null}
          <dl className="grid grid-cols-[minmax(8rem,1fr)_3fr] gap-x-4 gap-y-2 text-sm">
            {section.fields.map((f) => (
              <div key={f.ref} data-field={f.ref} className="contents">
                <dt className="text-muted-foreground">
                  {f.system ? t(`list.system.${f.ref}`) : pickText(f.name ?? {}, lang) || f.ref}
                </dt>
                <dd>
                  <FieldValue field={f.field} value={storedValue(row, f)} />
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
      {canEdit || (settings.showPdf && printPage) ? (
        <div className="flex gap-2">
          {canEdit ? (
            <Button type="button" size="sm" onClick={() => emit('edit', payloadOf(row))}>
              {t('detail.edit')}
            </Button>
          ) : null}
          {settings.showPdf && printPage ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-slot="detail-pdf"
              onClick={() => printPage()}
            >
              {t('detail.pdf')}
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
