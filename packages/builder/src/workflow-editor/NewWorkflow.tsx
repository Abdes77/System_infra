// "New workflow": one of the starting points the workspace's functions allow, then only what that
// one needs. The new workflow is off and has no step.
import { newId } from '@erp/db/id';
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
} from '@erp/ui';
import {
  type WorkflowStarterKind,
  workflowStarterBody,
  workflowStarterKindsOffered,
} from '@erp/workflow/editor';
import { type FormEvent, useId, useMemo, useState } from 'react';
import { useBuilder, useKeyPrefix } from '../context.tsx';
import {
  FieldListPicker,
  type FormLookups,
  FormLookupsProvider,
  LocalizedTextEditor,
  RecordTypePicker,
} from '../forms/index.ts';
import { ErrorList, selectClass } from '../forms/parts.tsx';
import { rolesOf } from '../roles-editor/model.ts';
import { OfferedFields } from './inputs/offered.tsx';
import { workflowAddOps, workflowTakenKeys } from './ops.ts';
import { RefusedNote } from './RefusedNote.tsx';

/** The longest name of a workflow (the format's bound of a name). */
export const WORKFLOW_NAME_MAX = 200;

/** An English name, and no text blank or too long. */
export function workflowNameOk(name: Readonly<Record<string, string>>): boolean {
  return (
    !!name.en?.trim() &&
    Object.values(name).every((x) => !!x.trim() && [...x].length <= WORKFLOW_NAME_MAX)
  );
}

export interface NewWorkflowProps {
  lookups: FormLookups;
  onClose(): void;
  onCreated(id: string): void;
  onCloseAutoFocus(event: Event): void;
}

type Problem = 'name' | 'type' | 'fields' | 'zone' | 'role';

const browserZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;
const knownZones = (): string[] => Intl.supportedValuesOf?.('timeZone') ?? [];

export function NewWorkflow({ lookups, onClose, onCreated, onCloseAutoFocus }: NewWorkflowProps) {
  const { t, i18n } = useTranslation('workflowEditor');
  const { store, features } = useBuilder();
  const prefix = useKeyPrefix();
  const base = useId();
  const kinds = workflowStarterKindsOffered(features);
  const roles = useMemo(() => rolesOf(store.objects), [store.objects]);
  const zones = useMemo(knownZones, []);
  const [kind, setKind] = useState<WorkflowStarterKind | undefined>(kinds[0]);
  const [name, setName] = useState<Record<string, string>>({});
  const [typeId, setTypeId] = useState<string | undefined>(undefined);
  const [fieldIds, setFieldIds] = useState<string[]>([]);
  const [zone, setZone] = useState(browserZone);
  const [roleId, setRoleId] = useState('');
  const [problems, setProblems] = useState<readonly Problem[]>([]);
  const [failed, setFailed] = useState(false);

  const needsType = kind === 'recordCreated' || kind === 'fieldChanged';
  const takesType = needsType || kind === 'button';
  const needsRole = kind === 'schedule' || kind === 'outsideCall';
  const errorsOf = (p: Problem) => (problems.includes(p) ? [t(`new.problem.${p}`)] : []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (kind === undefined || store.saving) return;
    const found: Problem[] = [];
    if (!workflowNameOk(name)) found.push('name');
    if (needsType && typeId === undefined) found.push('type');
    if (kind === 'fieldChanged' && fieldIds.filter(Boolean).length === 0) found.push('fields');
    if (needsRole && roleId === '') found.push('role');
    const input = {
      name,
      ...(takesType && typeId !== undefined ? { typeId } : {}),
      ...(kind === 'fieldChanged' ? { fieldIds: fieldIds.filter(Boolean) } : {}),
      ...(kind === 'schedule' ? { timeZone: zone.trim() } : {}),
      ...(needsRole && roleId !== '' ? { roleId } : {}),
    };
    const body = found.length === 0 ? workflowStarterBody(kind, input) : null;
    // With everything given, only an unknown time zone leaves no body.
    if (found.length === 0 && body === null) found.push('zone');
    setProblems(found);
    if (body === null) return;
    const id = newId();
    const ok = await store.applyOps(
      workflowAddOps({ id, body }, workflowTakenKeys(store.objects), prefix),
    );
    setFailed(!ok);
    if (ok) onCreated(id);
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        closeLabel={t('new.close')}
        onCloseAutoFocus={onCloseAutoFocus}
        className="max-h-[90vh] overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle>{t('new.title')}</DialogTitle>
          <DialogDescription>{t('new.help')}</DialogDescription>
        </DialogHeader>
        <FormLookupsProvider lookups={lookups}>
          <form data-slot="workflow-form" noValidate onSubmit={(e) => void submit(e)}>
            <div className="flex min-w-0 flex-col gap-4">
              <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
                <legend className="p-0 text-sm font-semibold">{t('new.kindLabel')}</legend>
                {kinds.map((k) => (
                  <label key={k} className="flex gap-2 rounded-md border p-2 text-sm">
                    <input
                      type="radio"
                      name={`${base}-kind`}
                      value={k}
                      checked={k === kind}
                      onChange={() => {
                        setKind(k);
                        setProblems([]);
                        setFailed(false);
                      }}
                    />
                    <span className="min-w-0">
                      <span className="block font-medium">{t(`new.kind.${k}.name`)}</span>
                      <span className="block text-muted-foreground">{t(`new.kind.${k}.help`)}</span>
                    </span>
                  </label>
                ))}
              </fieldset>

              <LocalizedTextEditor
                label={t('new.name')}
                value={name}
                onChange={setName}
                errors={errorsOf('name')}
              />

              {takesType ? (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${base}-type`}>
                    {needsType ? t('new.type') : t('new.typeOptional')}
                  </Label>
                  <RecordTypePicker
                    id={`${base}-type`}
                    value={typeId}
                    optional={!needsType}
                    errors={errorsOf('type')}
                    onChange={(v) => {
                      setTypeId(v);
                      setFieldIds([]);
                    }}
                  />
                </div>
              ) : null}

              {kind === 'fieldChanged' && typeId !== undefined ? (
                <OfferedFields typeId={typeId}>
                  <FieldListPicker
                    label={t('new.fields')}
                    typeId={typeId}
                    value={fieldIds}
                    onChange={setFieldIds}
                    errors={errorsOf('fields')}
                  />
                </OfferedFields>
              ) : null}

              {kind === 'schedule' ? (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${base}-zone`}>{t('new.zone')}</Label>
                  <Input
                    id={`${base}-zone`}
                    list={`${base}-zones`}
                    value={zone}
                    aria-invalid={problems.includes('zone') || undefined}
                    aria-describedby={problems.includes('zone') ? `${base}-zone-error` : undefined}
                    onChange={(e) => setZone(e.target.value)}
                  />
                  <datalist id={`${base}-zones`} lang={i18n.language}>
                    {zones.map((z) => (
                      <option key={z} value={z} />
                    ))}
                  </datalist>
                  <ErrorList id={`${base}-zone-error`} errors={errorsOf('zone')} />
                </div>
              ) : null}

              {needsRole ? (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${base}-role`}>{t('new.role')}</Label>
                  <select
                    id={`${base}-role`}
                    className={selectClass}
                    value={roleId}
                    aria-invalid={problems.includes('role') || undefined}
                    aria-describedby={problems.includes('role') ? `${base}-role-error` : undefined}
                    onChange={(e) => setRoleId(e.target.value)}
                  >
                    <option value="">{t('new.chooseRole')}</option>
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.body.name[i18n.language] ?? r.body.name.en ?? r.key}
                      </option>
                    ))}
                  </select>
                  <ErrorList id={`${base}-role-error`} errors={errorsOf('role')} />
                </div>
              ) : null}

              {failed ? <RefusedNote /> : null}

              <DialogFooter>
                <Button type="button" variant="outline" onClick={onClose}>
                  {t('new.cancel')}
                </Button>
                <Button type="submit" aria-disabled={store.saving || undefined}>
                  {t('new.create')}
                </Button>
              </DialogFooter>
            </div>
          </form>
        </FormLookupsProvider>
      </DialogContent>
    </Dialog>
  );
}
