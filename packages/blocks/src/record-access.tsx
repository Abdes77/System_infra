// "Who can see this?" on a record: a button for whom the app lets in (`BlockRuntime.recordAccess`),
// and nothing at all for everybody else. Not given out by the package's index, so that only the
// code of a block that draws it loads it.
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { useRecordAccess } from './hooks.ts';

export function RecordAccessButton({ typeId, recordId }: { typeId: string; recordId: string }) {
  const { t } = useTranslation('records');
  const access = useRecordAccess();
  if (!access) return null;
  return (
    <Button
      type="button"
      variant="outline"
      data-slot="record-access"
      onClick={() => access.open(typeId, recordId)}
    >
      {t('detail.access')}
    </Button>
  );
}
