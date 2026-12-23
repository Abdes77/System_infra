// The buttons of a record's details: the one place of them, at the end side above the cards.
import type { ResolvedRecordType } from '@erp/config';
import { useTranslation } from '@erp/i18n';
import type { RecordRow } from '@erp/records/model';
import { Button } from '@erp/ui';
import type { BlockProps } from '../../contract.ts';
import { useAction } from '../../hooks.ts';
import { payloadOf } from '../form/model.ts';
import type { DetailSettings } from './settings.ts';

export function Actions({
  type,
  row,
  showPdf,
  emit,
}: {
  type: ResolvedRecordType;
  row: RecordRow;
  showPdf: DetailSettings['showPdf'];
  emit: BlockProps<DetailSettings>['emit'];
}) {
  const { t } = useTranslation('records');
  const { printPage } = useAction();
  if (!type.access.update.allow && !(showPdf && printPage)) return null;
  return (
    <div className="flex flex-wrap justify-end gap-2">
      {type.access.update.allow ? (
        <Button type="button" onClick={() => emit('edit', payloadOf(row))}>
          {t('detail.edit')}
        </Button>
      ) : null}
      {showPdf && printPage ? (
        <Button type="button" variant="outline" data-slot="detail-pdf" onClick={() => printPage()}>
          {t('detail.pdf')}
        </Button>
      ) : null}
    </div>
  );
}
