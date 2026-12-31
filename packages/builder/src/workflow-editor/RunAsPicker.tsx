// Whose rights a workflow runs with: the person who starts it (not for a schedule or an incoming
// call) or one role of the draft. A role that is gone stays visible until another is chosen.
import { text, useTranslation } from '@erp/i18n';
import { Label } from '@erp/ui';
import { canonicalJson, type Trigger, type WorkflowBody, workflowBodySchema } from '@erp/workflow';
import { useId, useRef, useState } from 'react';
import { useBuilder } from '../context.tsx';
import { ErrorList, selectClass } from '../forms/parts.tsx';
import { DrawerCheck, DrawerCheckNote } from './DrawerCheck.tsx';
import { EditorDrawer } from './EditorDrawer.tsx';
import { issueText } from './issue-text.ts';
import { memberRolesOf } from './role-choices.ts';
import { useCheck } from './use-workflow-check.ts';

// The app's build has no class for it here (it reads the classes of `@erp/ui`).
export const LEGEND = { marginBottom: 4 } as const;

export type RunAs = WorkflowBody['runAs'];

/** A schedule and an incoming call have no person who starts them. */
export const needsRole = (kind: Trigger['kind']): boolean =>
  kind === 'schedule' || kind === 'webhook';

export interface RunAsPickerProps {
  value: RunAs;
  trigger: Trigger;
  onChange(value: RunAs): void;
}

export function RunAsPicker({ value, trigger, onChange }: RunAsPickerProps) {
  const { t, i18n } = useTranslation('workflowEditor');
  const { store, api } = useBuilder();
  const check = useCheck();
  const base = useId();
  const roles = memberRolesOf(store.objects);
  const offersPerson = !needsRole(trigger.kind);
  const roleId = value.kind === 'role' ? value.roleId : '';
  const lastRole = useRef(roleId);
  /** Whether it was run by nobody yet when the form opened. */
  const hadNoRole = useRef(value.kind === 'trigger');
  if (roleId !== '') lastRole.current = roleId;

  const missing = value.kind === 'role' && roleId === '';
  const words = missing
    ? [t('runAs.choose')]
    : [...new Set([...check.at('runAs'), ...check.at('runAs.roleId')].map((i) => issueText(t, i)))];
  const errorId = `${base}-error`;
  const described = words.length > 0 ? errorId : undefined;

  const select = (
    <select
      id={`${base}-role`}
      className={selectClass}
      value={roleId}
      aria-invalid={words.length > 0 || undefined}
      aria-describedby={described}
      onChange={(e) => {
        const chosen = e.target.value;
        lastRole.current = chosen;
        // Where no person is offered and it had no role, "no role" puts back what was stored; a
        // role once stored is never traded for the person here.
        onChange(
          chosen === '' && !offersPerson && hadNoRole.current
            ? { kind: 'trigger' }
            : { kind: 'role', roleId: chosen },
        );
      }}
    >
      <option value="">{t('runAs.chooseRole')}</option>
      {roleId !== '' && !roles.some((r) => r.id === roleId) ? (
        <option value={roleId}>{t('editor.rights.unknownRole')}</option>
      ) : null}
      {roles.map((r) => (
        <option key={r.id} value={r.id}>
          {text(r.body.name, i18n.language) || r.key}
        </option>
      ))}
    </select>
  );

  return (
    <fieldset data-slot="run-as" className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
      <legend className="p-0 text-sm font-semibold" style={LEGEND}>
        {t('editor.rights.title')}
      </legend>
      {offersPerson ? (
        <>
          <label className="flex gap-2 text-sm">
            <input
              type="radio"
              name={`${base}-kind`}
              value="trigger"
              checked={value.kind === 'trigger'}
              aria-describedby={described}
              onChange={() => onChange({ kind: 'trigger' })}
            />
            <span>{t('editor.rights.starter')}</span>
          </label>
          <label className="flex gap-2 text-sm">
            <input
              type="radio"
              name={`${base}-kind`}
              value="role"
              checked={value.kind === 'role'}
              onChange={() => onChange({ kind: 'role', roleId: lastRole.current })}
            />
            <span>{t('runAs.role')}</span>
          </label>
        </>
      ) : null}
      {!offersPerson || value.kind === 'role' ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${base}-role`}>{t('runAs.roleLabel')}</Label>
          {select}
          {roles.length === 0 ? (
            <p data-slot="run-as-no-roles" className="m-0 text-sm text-muted-foreground">
              {t('runAs.noRoles')}
            </p>
          ) : null}
        </div>
      ) : null}
      <ErrorList id={errorId} errors={words} />
      <p className="m-0 text-sm">
        {t(
          value.kind === 'role' || !offersPerson
            ? 'editor.rights.asRole'
            : 'editor.rights.asStarter',
        )}
      </p>
      {/* Staff publish without that check, so it is not said to them. */}
      {api.workflows ? (
        <p className="m-0 text-sm text-muted-foreground">{t('editor.rights.publish')}</p>
      ) : null}
    </fieldset>
  );
}

export interface RightsDrawerProps {
  id: string;
  body: WorkflowBody;
  locked: boolean;
  /** Why it cannot be saved when a function is off. */
  offText?: string | undefined;
  save(body: WorkflowBody): Promise<boolean>;
  onClose(): void;
}

/** "Runs with the rights of", on a copy. */
export function RightsDrawer({ id, body, locked, offText, save, onClose }: RightsDrawerProps) {
  const { t } = useTranslation('workflowEditor');
  const [runAs, setRunAs] = useState<RunAs>(body.runAs);
  const next: WorkflowBody = { ...body, runAs };
  const ok = workflowBodySchema.safeParse(next).success;
  const dirty = canonicalJson(runAs) !== canonicalJson(body.runAs);
  return (
    <DrawerCheck id={id} body={next}>
      <EditorDrawer
        open
        title={t('runAs.title')}
        dirty={dirty}
        canSave={ok && !locked}
        cannotSaveReason={ok ? offText : t('editor.cannotSave')}
        // Untouched, there is nothing to send.
        onSave={() => (dirty ? save(next) : Promise.resolve(true))}
        onClose={onClose}
      >
        <DrawerCheckNote />
        <RunAsPicker value={runAs} trigger={body.trigger} onChange={setRunAs} />
      </EditorDrawer>
    </DrawerCheck>
  );
}
