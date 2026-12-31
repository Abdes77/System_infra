// The button of a list that makes a record: the one place that draws it and emits `create`. In the
// shell it stands in the title row of the page or in the bar of a phone (`MainAction`).
import { text as pickText, useTranslation } from '@erp/i18n';
import { MainAction, NAV_ICONS } from '@erp/ui';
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
    <MainAction
      suggested
      icon={NAV_ICONS.plus}
      type="button"
      className="ms-auto"
      onClick={() => emit('create')}
    >
      {pickText(label ?? {}, i18n.language) || t('newRecord')}
    </MainAction>
  );
}
