// "Copy this role's app" (T04S19): a dialog that names the new role, says what the copy takes
// and what it leaves out for this user and tenant, and sends the operations of `copyRolePlan` in
// batches of at most `DRAFT_OPS_MAX`, one `draftApply` each. A batch the draft refuses stops the
// rest, and the dialog says how much was applied. A role whose rules need a feature that is off
// (`access.tags`, `access.rules`) cannot be copied: the server refuses it, so that is said beside
// the button, which is off. Nothing is left out of a copy instead: that would widen the new role.
import { accessRuleUnits, accessTagUnits, DRAFT_OPS_MAX, isPortalRole } from '@erp/config';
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
import { useId, useMemo, useRef, useState } from 'react';
import { useBuilder, useKeyPrefix } from '../context.tsx';
import { LocalizedTextEditor } from '../forms/index.ts';
import { textValid } from '../schema-editor/model.ts';
import { limitsOf } from '../source.ts';
import { batchOps, copyRolePlan } from './copy.ts';
import { featureRefusal, ROLE_APPS_FEATURE, type RoleObject, rulesKeyOn } from './model.ts';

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
  const [stopped, setStopped] = useState<{ applied: number; total: number; why?: string } | null>(
    null,
  );
  const missingId = useId();
  const missing = useMemo(() => {
    const units = {
      tags: accessTagUnits('role', role.body) as { tagRules?: unknown; types: unknown[] },
      rules: accessRuleUnits('role', role.body) as { rules: unknown[] },
    };
    const tags = units.tags.tagRules !== undefined || units.tags.types.length > 0;
    return [
      ...(tags && !features.includes('access.tags') ? ['roles.copy.needsTags'] : []),
      ...(units.rules.rules.length > 0 && !rulesKeyOn(features, isPortalRole(role.body))
        ? ['roles.copy.needsRules']
        : []),
    ];
  }, [role.body, features]);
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
      let why: string | undefined;
      const refusal = (error: unknown) => {
        why = featureRefusal(error);
        return why !== undefined;
      };
      if (!(await store.applyOps(batch, refusal))) {
        setStopped({ applied, total: plan.ops.length, ...(why ? { why } : {}) });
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
        variant="outline"
        data-slot="role-copy-open"
        disabled={missing.length > 0}
        aria-describedby={missing.length > 0 ? missingId : undefined}
        onClick={() => {
          setStopped(null);
          setOpen(true);
        }}
      >
        {t('roles.copy.open')}
      </Button>
      {missing.length > 0 ? (
        <div
          id={missingId}
          data-slot="role-copy-missing"
          className="mt-1.5 flex flex-col gap-1 text-sm text-muted-foreground"
        >
          {missing.map((key) => (
            <p key={key} className="m-0">
              {t(key)}
            </p>
          ))}
        </div>
      ) : null}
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
            {isPortalRole(role.body) ? <li>{t('roles.portal.copy')}</li> : null}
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
              {stopped.why ? `${t(stopped.why)} ` : null}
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
