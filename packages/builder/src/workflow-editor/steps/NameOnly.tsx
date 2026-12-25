// Stands in for the form of a step type until that type has its own: the drawer draws the step's
// name above, and this form changes nothing else.
import { useTranslation } from '@erp/i18n';

export default function NameOnly() {
  const { t } = useTranslation('workflowEditor');
  return (
    <p data-slot="step-name-only" className="m-0 text-sm text-muted-foreground">
      {t('tree.nameOnly')}
    </p>
  );
}
