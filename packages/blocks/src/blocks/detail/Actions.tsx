// The buttons of a record's details: the one place of them, at the end side above the cards.
import { useTranslation } from '@erp/i18n';
import type { RecordRow } from '@erp/records/model';
import { Button } from '@erp/ui';
import type { BlockProps } from '../../contract.ts';
import { useAction, useRecordAccess } from '../../hooks.ts';
import { RecordAccessButton } from '../../record-access.tsx';
import { payloadOf } from '../form/model.ts';
import type { DetailSettings } from './settings.ts';

export function Actions({
  canEdit,
  row,
  showPdf,
  emit,
  onDelete,
}: {
  /** Whether the user may change the record and "Edit" leads to a page. */
  canEdit: boolean;
  row: RecordRow;
  showPdf: DetailSettings['showPdf'];
  emit: BlockProps<DetailSettings>['emit'];
  /** Given only when the page offers deleting and the user may. */
  onDelete: ((row: RecordRow, opener: HTMLElement) => void) | undefined;
}) {
  const { t } = useTranslation('records');
  const { printPage } = useAction();
  const access = useRecordAccess();
  if (!canEdit && !onDelete && !(showPdf && printPage) && !access) return null;
  return (
    <div className="flex flex-wrap justify-end gap-2">
      {canEdit ? (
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
      <RecordAccessButton typeId={row.typeId} recordId={row.id} />
    </div>
  );
}
