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
  onDelete,
}: {
  type: ResolvedRecordType;
  row: RecordRow;
  showPdf: DetailSettings['showPdf'];
  emit: BlockProps<DetailSettings>['emit'];
  /** Given only when the page offers deleting and the user may. */
  onDelete: ((row: RecordRow, opener: HTMLElement) => void) | undefined;
}) {
  const { t } = useTranslation('records');
  const { printPage } = useAction();
  if (!type.access.update.allow && !onDelete && !(showPdf && printPage)) return null;
  return (
    <div className="flex flex-wrap justify-end gap-2">
      {type.access.update.allow ? (
        <Button type="button" onClick={() => emit('edit', payloadOf(row))}>
          {t('detail.edit')}
        </Button>
      ) : null}
      {onDelete ? (
        <Button
          type="button"
          variant="outline"
          data-slot="detail-delete"
          className="border-destructive text-destructive hover:text-destructive"
          onClick={(e) => onDelete(row, e.currentTarget)}
        >
          {t('detail.delete')}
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
