// What stands in place of a customer's configuration and of its audit log: staff open both in the customer's
// workspace, after a support sign-in that the customer sees. One sentence, and the way to the Members tab,
// where that sign-in is.
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { EmptyState } from '../shell';

export function InWorkspace({
  what,
  onMembers,
}: {
  what: 'configuration' | 'audit';
  /** Opens the Members tab of the customer. */
  onMembers: () => void;
}) {
  const { t } = useTranslation('admin');
  return (
    <div data-slot="in-workspace" data-what={what} className="flex min-w-0 flex-col gap-3">
      <EmptyState title={t(`tenant.inWorkspace.${what}`)} />
      <Button type="button" variant="outline" className="self-center" onClick={onMembers}>
        {t('tenant.inWorkspace.toMembers')}
      </Button>
    </div>
  );
}
