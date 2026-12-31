// The form drawer of `@erp/ui/page-parts` with its texts from the catalog.
import { useTranslation } from '@erp/i18n';
import * as parts from '@erp/ui/page-parts';

export type FormDrawerProps = Omit<parts.FormDrawerProps, 'texts'>;

export function FormDrawer(props: FormDrawerProps) {
  const { t } = useTranslation('common');
  const texts = {
    close: t('close'),
    cancel: t('cancel'),
    save: t('save'),
    saving: t('saving'),
    leaveTitle: t('leave.title'),
    leaveText: t('leave.text'),
    leaveKeep: t('leave.keep'),
    leaveLeave: t('leave.leave'),
  };
  return <parts.FormDrawer {...props} texts={texts} />;
}
