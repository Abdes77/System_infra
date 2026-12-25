// What a template upgrade or its rollback says and does not refuse (TUI04S01e,
// docs/contracts/configuration.md §10.7): a workflow's role whose own condition the write makes pick
// records by a value hidden from that role. The answer carries ids only; the names come from the
// tenant's configuration, for staff who may read it. What to do is docs/RUNBOOK.md, "An upgrade that
// asks for a look at a role's condition". No value of a record is anywhere in it.
import type { UpgradeNotice } from '@erp/api-contract-admin';
import { text, useTranslation } from '@erp/i18n';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api';
import { objectNamesOf } from './workflow-refusal';

/** The codes with texts of their own (`upgradeNotices.code.*`, `.todo.*`); any other gets `other`. */
export const NOTICE_CODES = ['role_condition_hidden'] as const;
const ACTIONS = ['read', 'create', 'update', 'delete'] as const;

const keyOf = (known: readonly string[], value: string): string =>
  known.includes(value) ? value : 'other';

/**
 * The notices of one tenant; nothing without any. `about` says whether the write is planned or
 * done. `canEdit`: the staff member may read the tenant's configuration, which holds the names;
 * without them, or for an object it does not hold yet, the id stands there.
 */
export function UpgradeNotices({
  tenantId,
  notices,
  about,
  canEdit,
}: {
  tenantId: string;
  notices: readonly UpgradeNotice[] | undefined;
  about: 'planned' | 'upgraded' | 'rolledBack';
  canEdit: boolean;
}) {
  const { t, i18n } = useTranslation('admin');
  const some = notices !== undefined && notices.length > 0;
  const names = useQuery({
    queryKey: ['tenants', tenantId, 'object-names', about],
    queryFn: async () => objectNamesOf(await api.tenantConfig.draftGet({ tenantId })),
    enabled: some && canEdit,
    retry: false,
  });
  if (!some || (canEdit && names.isPending)) return null;
  const nameOf = (id: string): string => text(names.data?.get(id), i18n.language) || id;
  const codes = [...new Set(notices.map((n) => keyOf(NOTICE_CODES, n.code)))];
  return (
    <div
      role="status"
      data-slot="upgrade-notices"
      data-about={about}
      className="flex flex-col gap-2 rounded-md border p-3 text-sm"
    >
      <p className="m-0 font-medium">{t(`upgradeNotices.${about}`)}</p>
      <ul className="m-0 flex flex-col gap-1 ps-5">
        {notices.map((n) => (
          <li
            key={[n.code, n.workflowId, n.typeId, n.action, n.fieldId].join(':')}
            data-slot="upgrade-notice"
            className="break-words"
          >
            {t(`upgradeNotices.code.${keyOf(NOTICE_CODES, n.code)}`, {
              workflow: nameOf(n.workflowId),
              role: nameOf(n.roleId),
              field: nameOf(n.fieldId),
              action: t(`upgradeNotices.action.${keyOf(ACTIONS, n.action)}`),
            })}
          </li>
        ))}
      </ul>
      {codes.map((code) => (
        <p key={code} data-slot="upgrade-notice-todo" className="m-0">
          {t(`upgradeNotices.todo.${code}`)}
        </p>
      ))}
    </div>
  );
}
