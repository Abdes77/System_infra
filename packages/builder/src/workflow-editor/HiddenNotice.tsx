// Before publishing: the role a workflow runs with chooses records by something the person may not
// see, so publishing even a rename of it can be refused. A notice and no judgement: it names
// nothing, blocks nothing, and what only the server can tell stays with the refusal.
import {
  conditionFields,
  type LiveObject,
  liveRoleDef,
  type ResolvedConfig,
  toSchemaView,
} from '@erp/config';
import { useTranslation } from '@erp/i18n';
import type { WorkflowBody } from '@erp/workflow';
import { useEffect, useMemo, useState } from 'react';
import { canPublish } from '../access.ts';
import { useBuilder } from '../context.tsx';
import { RULE_ACTIONS, rolesOf } from '../roles-editor/model.ts';

/** The fields the conditions of a role read, by record type. */
function conditionFieldsOfRole(
  objects: readonly LiveObject[],
  roleId: string,
): [typeId: string, fieldId: string][] {
  const role = rolesOf(objects).find((r) => r.id === roleId);
  if (role === undefined) return [];
  const def = liveRoleDef(role, () => toSchemaView({ objects: [...objects] }));
  const read: [string, string][] = [];
  for (const [typeId, rule] of Object.entries(def.rules)) {
    for (const action of RULE_ACTIONS) {
      const access = rule[action];
      if (access?.allow !== true || access.when === undefined) continue;
      const fields = conditionFields(access.when);
      for (const branch of access.via ?? []) {
        fields.push(branch.field);
        if (branch.when !== undefined) fields.push(...conditionFields(branch.when));
      }
      for (const fieldId of fields) read.push([typeId, fieldId]);
    }
  }
  return read;
}

/** Whether one of `read` is a field of the draft that the person's view of the draft lacks. */
function readsUnseen(
  read: readonly [string, string][],
  objects: readonly LiveObject[],
  seen: ResolvedConfig,
): boolean {
  const known = new Set(objects.flatMap((o) => (o.kind === 'field' ? [o.id] : [])));
  return read.some(([typeId, fieldId]) => {
    const type = seen.recordTypes.find((r) => r.id === typeId);
    return type !== undefined && known.has(fieldId) && !type.fields.some((f) => f.id === fieldId);
  });
}

export function HiddenNotice({ body }: { body: WorkflowBody }) {
  const { t } = useTranslation('workflowEditor');
  const { store, api, previewApi } = useBuilder();
  const roleId = body.runAs.kind === 'role' ? body.runAs.roleId : undefined;
  const read = useMemo(
    () => (roleId === undefined ? [] : conditionFieldsOfRole(store.objects, roleId)),
    [store.objects, roleId],
  );
  const rev = store.state?.rev;
  // Staff publish without the check the notice speaks of.
  const asks =
    read.length > 0 &&
    api.workflows !== undefined &&
    previewApi !== undefined &&
    store.state !== null &&
    canPublish(store.state.grants);
  const [seen, setSeen] = useState<{ rev: number; config: ResolvedConfig } | null>(null);

  useEffect(() => {
    if (!asks || previewApi === undefined || rev === undefined) return;
    let current = true;
    // Staff signed in as the person publish without that check too.
    api.me
      .get()
      .then((me) => (me.support || !current ? null : previewApi.config.resolved()))
      .then((answer) => answer && current && setSeen({ rev, config: answer.config }))
      // Without an answer nothing is said; the publish check still answers.
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [asks, api, previewApi, rev]);

  // An answer about an older draft says nothing about this one.
  const shown =
    asks && seen !== null && seen.rev === rev && readsUnseen(read, store.objects, seen.config);
  return (
    <p
      role="status"
      data-slot={shown ? 'hidden-notice' : undefined}
      className={shown ? 'm-0 rounded-xl border bg-card p-4 text-sm break-words' : 'sr-only'}
    >
      {shown ? t('hidden.notice') : ''}
    </p>
  );
}
