// "Copy this role's app" (T04S19): a dialog that names the new role, says what the copy takes
// and what it leaves out for this user and tenant, and sends the operations of `copyRolePlan` in
// batches of at most `DRAFT_OPS_MAX`, one `draftApply` each. A batch the draft refuses stops the
// rest, and the dialog says how much was applied.
import { DRAFT_OPS_MAX } from '@erp/config';
import { newId } from '@erp/db/id';
import { text, useTranslation } from '@erp/i18n';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@erp/ui';
import { useMemo, useRef, useState } from 'react';
import { useBuilder, useKeyPrefix } from '../context.tsx';
import { LocalizedTextEditor } from '../forms/index.ts';
import { textValid } from '../schema-editor/model.ts';
import { limitsOf } from '../source.ts';
import { batchOps, copyRolePlan } from './copy.ts';
import { ROLE_APPS_FEATURE, type RoleObject } from './model.ts';

export interface CopyRoleProps {
  role: RoleObject;
  /** Called with the id of the new role when every batch was applied. */
  onCopied(id: string): void;
}

export function CopyRole({ role, onCopied }: CopyRoleProps) {
  const { t, i18n } = useTranslation('builder');
  const { store, features } = useBuilder();
  const prefix = useKeyPrefix();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState<Record<string, string>>({ en: '' });
  const [busy, setBusy] = useState(false);
  const [stopped, setStopped] = useState<{ applied: number; total: number } | null>(null);
  const newRoleId = useRef(newId());
  const roleApps = features.includes(ROLE_APPS_FEATURE);
  const pages = store.state?.grants['config.edit.pages'] === true;
  const rolesPerItem = limitsOf(store.state).rolesPerItem;
  const roleName = text(role.body.name, i18n.language) || role.key;
  // The id of the new role stays the same while the dialog is open: a repeated try after a
  // refused batch must not add a second role.
  const plan = useMemo(
    () =>
      copyRolePlan(
        store.objects,
        role.id,
        { id: newRoleId.current, name },
        { roleApps, pages, prefix, rolesPerItem },
      ),
    [store.objects, role.id, name, roleApps, pages, prefix, rolesPerItem],
  );
  const batches = batchOps(plan.ops, DRAFT_OPS_MAX);

  async function copy() {
    setBusy(true);
    setStopped(null);
    let applied = 0;
    // A try after a stop sends what is still missing: the role is there when its `add` went.
    const exists = store.objects.some((o) => o.id === newRoleId.current);
    const pending = exists ? batchOps(plan.ops.slice(1)) : batches;
    for (const batch of pending) {
      if (!(await store.applyOps(batch))) {
        setStopped({ applied, total: plan.ops.length });
        setBusy(false);
        return;
      }
      applied += batch.length;
    }
    setBusy(false);
    setOpen(false);
    const made = newRoleId.current;
    newRoleId.current = newId();
    setName({ en: '' });
    onCopied(made);
  }

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        data-slot="role-copy-open"
        onClick={() => {
          setStopped(null);
          setOpen(true);
        }}
      >
        {t('roles.copy.open')}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!busy) setOpen(next);
        }}
      >
        <DialogContent closeLabel={t('roles.copy.close')} data-slot="role-copy">
          <DialogHeader>
            <DialogTitle>{t('roles.copy.title')}</DialogTitle>
            <DialogDescription>{t('roles.copy.description', { name: roleName })}</DialogDescription>
          </DialogHeader>
          <LocalizedTextEditor label={t('roles.copy.name')} value={name} onChange={setName} />
          <ul
            data-slot="role-copy-notes"
            className="m-0 flex list-disc flex-col gap-1 ps-5 text-sm"
          >
            <li>{t('roles.copy.takes')}</li>
            {role.body.audience === 'portal' ? <li>{t('roles.portal.copy')}</li> : null}
            {pages ? (
              <li>{t('roles.copy.pages', { count: plan.updated })}</li>
            ) : (
              <li>{t('roles.copy.noPages')}</li>
            )}
            {roleApps ? null : <li>{t('roles.copy.reduced')}</li>}
            {plan.full > 0 ? (
              <li>{t('roles.copy.full', { count: plan.full, max: rolesPerItem })}</li>
            ) : null}
            <li>{t('roles.copy.size', { changes: plan.ops.length, batches: batches.length })}</li>
          </ul>
          {stopped ? (
            <p role="alert" data-slot="role-copy-stopped" className="m-0 text-sm text-destructive">
              {stopped.applied === 0
                ? t('roles.copy.refusedAll')
                : t('roles.copy.stopped', stopped)}
            </p>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              {t('roles.cancel')}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={busy || !textValid(name) || plan.ops.length === 0}
              onClick={() => void copy()}
            >
              {t('roles.copy.make')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
