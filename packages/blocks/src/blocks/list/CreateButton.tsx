// The button of a list that makes a record: the one place that draws it and emits `create`.
import { text as pickText, useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import type { ListSettings } from './settings.ts';

export function CreateButton({
  label,
  emit,
}: {
  label: ListSettings['createLabel'];
  emit(event: 'create'): void;
}) {
  const { t, i18n } = useTranslation('records');
  return (
    <Button type="button" className="ms-auto" onClick={() => emit('create')}>
      {pickText(label ?? {}, i18n.language) || t('newRecord')}
    </Button>
  );
}
