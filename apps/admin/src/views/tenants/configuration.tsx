// The configuration tab of a tenant: where its configuration is changed (`in-workspace.tsx`), and the
// rollback of the newest template upgrade.
import { RollbackUpgrade } from '../../routes/upgrades/rollback';
import { InWorkspace } from './in-workspace';

export function ConfigurationTab({
  tenantId,
  canEdit,
  canUpgrade,
  onMembers,
}: {
  tenantId: string;
  canEdit: boolean;
  canUpgrade: boolean;
  onMembers: () => void;
}) {
  return (
    <div className="flex flex-col gap-6" data-slot="configuration-tab">
      {canUpgrade ? <RollbackUpgrade tenantId={tenantId} canEdit={canEdit} /> : null}
      <InWorkspace what="configuration" onMembers={onMembers} />
    </div>
  );
}
