// The detail block in the page: one record read-only, its fields in sections, and an edit
// button (event `edit`) for a user who may change the record.
import type { ResolvedRecordType } from '@erp/config';
import { text as pickText, useTranslation } from '@erp/i18n';
import type { RecordRow } from '@erp/records/model';
import { Card } from '@erp/ui';
import { useMemo } from 'react';
import type { BlockProps } from '../../contract.ts';
import { FieldValue } from '../../fields/index.ts';
import { usePageScope, useRecord } from '../../hooks.ts';
import { resolveRecordId, resolveSections, storedValue } from '../form/model.ts';
import { Actions } from './Actions.tsx';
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
  type,
  row,
}: BlockProps<DetailSettings> & { type: ResolvedRecordType; row: RecordRow }) {
  const { t, i18n } = useTranslation('records');
  const lang = i18n.language;
  const sections = useMemo(
    () => resolveSections(type, settings.sections, false),
    [type, settings.sections],
  );
  return (
    <section
      data-slot="detail-block"
      data-block-id={id}
      data-record-id={row.id}
      className="flex flex-col gap-4"
    >
      <Actions type={type} row={row} showPdf={settings.showPdf} emit={emit} />
      {sections.map((section, i) => (
        <Card key={i} data-slot="detail-section" className="gap-5 p-4 shadow-none sm:p-6">
          {section.title ? (
            <h3 className="text-base font-bold">{pickText(section.title, lang)}</h3>
          ) : null}
          <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(200px,100%),1fr))] gap-x-6 gap-y-5">
            {section.fields.map((f) => (
              <div
                key={f.ref}
                data-field={f.ref}
                className={`flex min-w-0 flex-col gap-1 ${f.field.type === 'longText' ? 'col-span-full' : ''}`}
              >
                <dt className="text-[13px] text-muted-foreground">
                  {f.system ? t(`list.system.${f.ref}`) : pickText(f.name ?? {}, lang) || f.ref}
                </dt>
                <dd className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold [overflow-wrap:anywhere] [&>[data-type=choice]]:max-w-full [&>[data-type=choice]]:shrink [&>[data-type=choice]]:whitespace-normal">
                  <FieldValue field={f.field} value={storedValue(row, f)} choiceAs="badge" />
                </dd>
              </div>
            ))}
          </dl>
        </Card>
      ))}
    </section>
  );
}
