// What a template upgrade or its rollback says and does not refuse (TUI04S01e,
// docs/contracts/configuration.md §10.7): a role whose own condition the write makes pick records by
// a value hidden from that role, and what acts as it: a workflow, an API key or an outgoing webhook
// (TUI04S01f). The answer carries ids; the names come from the tenant's configuration, for staff who
// may read it, and that of a key or a webhook, which is no part of it, from the answer. What to do
// is docs/RUNBOOK.md, "An upgrade that asks for a look at a role's condition". No value of a record
// is anywhere in it.
import type { UpgradeNotice } from '@erp/api-contract-admin';
import { text, useTranslation } from '@erp/i18n';
import { useQuery } from '@tanstack/react-query';
import { readObjectNames } from '../../object-names';

/** The codes with texts of their own (`upgradeNotices.code.*`, `.todo.*`); any other gets `other`. */
export const NOTICE_CODES = ['role_condition_hidden'] as const;
/** What acts as a role beside a workflow, with texts of their own (`upgradeNotices.acting.*`). */
export const ACTING_KINDS = ['api_key', 'webhook'] as const;
const ACTIONS = ['read', 'create', 'update', 'delete'] as const;

const keyOf = (known: readonly string[], value: string): string =>
  known.includes(value) ? value : 'other';

/**
 * The keys of a notice's line and of what to do, under `upgradeNotices`. What is no workflow has
 * the general texts unless both its kind and the code are known here.
 */
function textKeysOf(n: UpgradeNotice): { line: string; todo: string } {
  const code = keyOf(NOTICE_CODES, n.code);
  if (n.workflowId !== undefined) return { line: `code.${code}`, todo: `todo.${code}` };
  const kind = code === 'other' ? 'other' : keyOf(ACTING_KINDS, n.acting?.kind ?? '');
  return { line: `acting.${kind}`, todo: `actingTodo.${kind === 'other' ? 'other' : code}` };
}

/**
 * The notices of one tenant; nothing without any. `about` says whether the write is planned or
 * done. `canEdit`: the staff member may read the tenant's configuration, which holds the names;
 * without them, until they come, or for an object it does not hold yet, the id stands there.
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
  // The ids the lines show by their names.
  const ids = [
    ...new Set((notices ?? []).flatMap((n) => [n.workflowId ?? [], n.roleId, n.fieldId].flat())),
  ].sort();
  const names = useQuery({
    queryKey: ['tenants', tenantId, 'object-names', about, ids],
    queryFn: () => readObjectNames(tenantId, ids),
    enabled: some && canEdit,
    retry: false,
  });
  if (!some) return null;
  const nameOf = (id: string): string => text(names.data?.[id]?.name, i18n.language) || id;
  const todos = [...new Set(notices.map((n) => textKeysOf(n).todo))];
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
            key={[n.code, n.workflowId ?? n.acting?.id, n.typeId, n.action, n.fieldId].join(':')}
            data-slot="upgrade-notice"
            className="break-words"
          >
            {t(`upgradeNotices.${textKeysOf(n).line}`, {
              ...(n.workflowId === undefined
                ? { name: n.acting?.name || n.acting?.id || '-' }
                : { workflow: nameOf(n.workflowId) }),
              role: nameOf(n.roleId),
              field: nameOf(n.fieldId),
              action: t(`upgradeNotices.action.${keyOf(ACTIONS, n.action)}`),
            })}
          </li>
        ))}
      </ul>
      {todos.map((todo) => (
        <p key={todo} data-slot="upgrade-notice-todo" className="m-0">
          {t(`upgradeNotices.${todo}`)}
        </p>
      ))}
    </div>
  );
}
