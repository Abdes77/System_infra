// What starts a workflow: its kind, and the form of that kind. What the form does not show is
// left as it is, so an untouched trigger stays exactly what was stored.
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
} from '@erp/ui';
import { canonicalJson, type Trigger, type WorkflowBody, workflowBodySchema } from '@erp/workflow';
import { workflowStarterBody, workflowStarterKindsOffered } from '@erp/workflow/editor';
import { useId, useRef, useState } from 'react';
import { useBuilder } from '../context.tsx';
import {
  FieldListPicker,
  type FormLookups,
  FormLookupsProvider,
  RecordTypePicker,
  RolePicker,
} from '../forms/index.ts';
import { ErrorList, selectClass } from '../forms/parts.tsx';
import { rolesOf } from '../roles-editor/model.ts';
import { DrawerCheck, DrawerCheckNote } from './DrawerCheck.tsx';
import { EditorDrawer } from './EditorDrawer.tsx';
import { FormulaBodyProvider, FormulaInput } from './inputs/FormulaInput.tsx';
import { OfferedNames } from './inputs/offered.tsx';
import { issueText } from './issue-text.ts';
import { LEGEND, needsRole, type RunAs, RunAsPicker } from './RunAsPicker.tsx';
import { browserZone, ScheduleFields } from './ScheduleFields.tsx';
import { useCheck } from './use-workflow-check.ts';
import { WebhookInputs } from './WebhookInputs.tsx';
import { useWorkflowEditor } from './WorkflowEditor.tsx';

type Kind = Trigger['kind'];
type RecordTrigger = Extract<Trigger, { kind: 'record' }>;
type ButtonTrigger = Extract<Trigger, { kind: 'button' }>;
type RecordEvent = RecordTrigger['on'][number];

const KINDS: readonly Kind[] = ['record', 'schedule', 'button', 'webhook'];
/** The starting point that says a kind is offered to this workspace. */
const STARTER = {
  record: 'recordCreated',
  schedule: 'schedule',
  button: 'button',
  webhook: 'outsideCall',
} as const;
const EVENTS: readonly RecordEvent[] = ['created', 'updated', 'deleted'];
/** The bound of a button's roles in the format (`packages/workflow/src/limits.ts`). */
const ROLES_MAX = 20;

/** The trigger a kind starts with; a record type chosen before is kept. */
function freshTrigger(kind: Kind, typeId: string | undefined): Trigger {
  switch (kind) {
    case 'record':
      return { kind, typeId: typeId ?? '', on: ['created'] };
    case 'schedule': {
      const input = { name: { en: 'x' }, timeZone: browserZone() };
      return (
        workflowStarterBody('schedule', input)?.trigger ?? {
          kind,
          every: 'day',
          hour: 8,
          minute: 0,
          timeZone: 'UTC',
        }
      );
    }
    case 'button':
      return typeId ? { kind, typeId } : { kind };
    case 'webhook':
      return { kind, inputs: [] };
  }
}

const typeIdOf = (trigger: Trigger): string | undefined =>
  trigger.kind === 'record' || trigger.kind === 'button' ? trigger.typeId || undefined : undefined;

/**
 * The words at places of the trigger: what the format refuses, said in the words of that field,
 * else what the check says there.
 */
function useProblems(value: Trigger) {
  const { t } = useTranslation('workflowEditor');
  const { body } = useWorkflowEditor();
  const check = useCheck();
  const parsed = workflowBodySchema.safeParse({ ...body, trigger: value });
  const refused = parsed.success ? [] : parsed.error.issues.map((i) => i.path.join('.'));
  return (path: string, own?: string, below = false): string[] => {
    const full = `trigger.${path}`;
    const bad = refused.some((p) => p === full || (below && p.startsWith(`${full}.`)));
    if (bad && own) return [own];
    return [...new Set(check.at(full, { below }).map((i) => issueText(t, i)))];
  };
}

export interface TriggerFormProps {
  value: Trigger;
  onChange(value: Trigger): void;
}

export function TriggerForm({ value, onChange }: TriggerFormProps) {
  const { t } = useTranslation('workflowEditor');
  const { features } = useBuilder();
  const { body } = useWorkflowEditor();
  const problems = useProblems(value);
  const id = useId();
  const select = useRef<HTMLSelectElement>(null);
  const [asked, setAsked] = useState<Kind | null>(null);
  /** What each kind held when it was left, so that going back loses nothing. */
  const kept = useRef(new Map<Kind, Trigger>());

  const offered = workflowStarterKindsOffered(features);
  const kinds = KINDS.filter((k) => k === value.kind || offered.includes(STARTER[k]));

  const change = (kind: Kind) => {
    kept.current.set(value.kind, value);
    onChange(kept.current.get(kind) ?? freshTrigger(kind, typeIdOf(value)));
  };

  return (
    <div data-slot="trigger-form" className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-kind`}>{t('trigger.kindLabel')}</Label>
        <select
          ref={select}
          id={`${id}-kind`}
          className={selectClass}
          value={value.kind}
          onChange={(e) => {
            const kind = e.target.value as Kind;
            // The kind it was saved with comes back without a question: nothing is at stake.
            if (body.steps.length > 0 && kind !== body.trigger.kind) setAsked(kind);
            else change(kind);
          }}
        >
          {kinds.map((k) => (
            <option key={k} value={k}>
              {t(`trigger.kind.${k}`)}
            </option>
          ))}
        </select>
      </div>
      <ErrorList errors={problems('kind')} />
      {value.kind === 'record' ? <RecordFields value={value} onChange={onChange} /> : null}
      {value.kind === 'schedule' ? (
        <ScheduleFields
          value={value}
          onChange={onChange}
          errorsAt={(member) =>
            problems(
              member,
              member === 'timeZone' ? t('trigger.problem.zone') : t('issue.invalid_schedule'),
            )
          }
        />
      ) : null}
      {value.kind === 'button' ? <ButtonFields value={value} onChange={onChange} /> : null}
      {value.kind === 'webhook' ? (
        <WebhookInputs
          value={value}
          onChange={onChange}
          errors={problems('inputs', t('trigger.problem.inputTwice'))}
          nameErrors={(i) => problems(`inputs.${i}.name`, t('trigger.problem.inputName'))}
        />
      ) : null}
      {asked === null ? null : (
        <Dialog open onOpenChange={(open) => !open && setAsked(null)}>
          <DialogContent
            closeLabel={t('editor.close')}
            data-slot="kind-change"
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              select.current?.focus();
            }}
          >
            <DialogHeader>
              <DialogTitle>{t('trigger.changeTitle')}</DialogTitle>
              <DialogDescription>{t('trigger.changeText')}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAsked(null)}>
                {t('trigger.changeKeep')}
              </Button>
              <Button
                type="button"
                data-slot="kind-change-confirm"
                onClick={() => {
                  change(asked);
                  setAsked(null);
                }}
              >
                {t('trigger.changeConfirm')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function RecordFields({
  value,
  onChange,
}: {
  value: RecordTrigger;
  onChange(value: Trigger): void;
}) {
  const { t } = useTranslation('workflowEditor');
  const problems = useProblems(value);
  const { body } = useWorkflowEditor();
  const id = useId();
  const eventProblems = problems('on', t('trigger.problem.events'));

  const setEvent = (event: RecordEvent, checked: boolean) => {
    // "Deleted" stands alone.
    const others =
      event === 'deleted' && checked ? [] : value.on.filter((e) => e !== 'deleted' && e !== event);
    const wanted = new Set(checked ? [...others, event] : value.on.filter((e) => e !== event));
    const on = EVENTS.filter((e) => wanted.has(e));
    const { fields, ...rest } = value;
    onChange({ ...rest, on, ...(on.includes('updated') && fields ? { fields } : {}) });
  };

  return (
    <>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-type`}>{t('trigger.recordType')}</Label>
        <RecordTypePicker
          id={`${id}-type`}
          value={value.typeId || undefined}
          errors={problems('typeId', value.typeId ? undefined : t('trigger.problem.type'))}
          onChange={(typeId) => {
            // The fields are those of the other type.
            const { fields: _gone, ...rest } = value;
            onChange({ ...rest, typeId: typeId ?? '' });
          }}
        />
      </div>
      <fieldset
        aria-describedby={`${id}-alone`}
        className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0"
      >
        <legend className="p-0 text-sm font-semibold" style={LEGEND}>
          {t('trigger.events')}
        </legend>
        {EVENTS.map((event) => (
          <label key={event} className="flex gap-2 text-sm">
            <input
              type="checkbox"
              name={event}
              checked={value.on.includes(event)}
              aria-invalid={eventProblems.length > 0 || undefined}
              onChange={(e) => setEvent(event, e.target.checked)}
            />
            <span>{t(`trigger.event.${event}`)}</span>
          </label>
        ))}
        <p id={`${id}-alone`} className="m-0 text-sm text-muted-foreground">
          {t('trigger.deletedAlone')}
        </p>
        <ErrorList errors={eventProblems} />
      </fieldset>
      {/* Fields stored without "Changed" narrow the start too: they are shown, not kept unseen. */}
      {(value.on.includes('updated') || (value.fields?.length ?? 0) > 0) && value.typeId ? (
        <div className="flex min-w-0 flex-col gap-1.5">
          <FieldListPicker
            label={t('trigger.fields')}
            typeId={value.typeId}
            value={value.fields}
            errors={problems('fields', t('trigger.problem.fields'), true)}
            onChange={(list) => {
              const { fields: _old, ...rest } = value;
              const fields = list.filter(Boolean);
              onChange(fields.length > 0 ? { ...rest, fields } : rest);
            }}
          />
          <p className="m-0 text-sm text-muted-foreground">{t('trigger.fieldsHint')}</p>
        </div>
      ) : null}
      <FormulaBodyProvider value={{ ...body, trigger: value }}>
        <FormulaInput
          label={t('trigger.when')}
          hint={t('trigger.whenHint')}
          path="trigger.when"
          stepId="trigger"
          value={value.when?.formula ?? ''}
          onChange={(formula) => {
            const { when: _old, ...rest } = value;
            onChange(formula === '' ? rest : { ...rest, when: { formula } });
          }}
        />
      </FormulaBodyProvider>
    </>
  );
}

function ButtonFields({
  value,
  onChange,
}: {
  value: ButtonTrigger;
  onChange(value: Trigger): void;
}) {
  const { t } = useTranslation('workflowEditor');
  const { store } = useBuilder();
  const problems = useProblems(value);
  const id = useId();
  const roles = rolesOf(store.objects).map((r) => ({ id: r.id, key: r.key, name: r.body.name }));
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-type`}>{t('trigger.recordTypeOptional')}</Label>
        <RecordTypePicker
          id={`${id}-type`}
          optional
          value={value.typeId}
          errors={problems('typeId')}
          onChange={(typeId) => {
            const { typeId: _old, ...rest } = value;
            onChange(typeId === undefined ? rest : { ...rest, typeId });
          }}
        />
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <RolePicker
          label={t('trigger.roles')}
          roles={roles}
          value={value.roles ?? []}
          max={ROLES_MAX}
          describedBy={`${id}-roles`}
          onChange={(list) => {
            const { roles: _old, ...rest } = value;
            onChange(list.length > 0 ? { ...rest, roles: list } : rest);
          }}
        />
        <p id={`${id}-roles`} className="m-0 text-sm text-muted-foreground">
          {t('trigger.rolesHint')}
        </p>
        <ErrorList errors={problems('roles', undefined, true)} />
      </div>
    </>
  );
}

export interface TriggerDrawerProps {
  lookups: FormLookups;
  onClose(): void;
  /** Why it cannot be saved when a function is off. */
  offText?: string | undefined;
}

/**
 * "Starts", on a copy. A schedule or an incoming call cannot run as the person, so when the
 * workflow does, the role is asked for here too; no other kind changes whose rights it runs with.
 */
export function TriggerDrawer({ lookups, offText, onClose }: TriggerDrawerProps) {
  const { t } = useTranslation('workflowEditor');
  const { id, body, locked, save } = useWorkflowEditor();
  const [trigger, setTrigger] = useState<Trigger>(body.trigger);
  /** The role asked for here; null: the rights are those of the draft, also when it is loaded again. */
  const [chosen, setChosen] = useState<RunAs | null>(null);
  const asksRole = needsRole(trigger.kind) && body.runAs.kind === 'trigger';
  const runAs = asksRole && chosen !== null ? chosen : body.runAs;
  const next: WorkflowBody = { ...body, trigger, runAs };
  const parsed = workflowBodySchema.safeParse(next);
  const elsewhere =
    !parsed.success &&
    !parsed.error.issues.some((i) => i.path[0] === 'trigger' || i.path[0] === 'runAs');
  const dirty = canonicalJson([trigger, runAs]) !== canonicalJson([body.trigger, body.runAs]);
  return (
    <DrawerCheck id={id} body={next}>
      <EditorDrawer
        open
        title={t('trigger.title')}
        dirty={dirty}
        canSave={parsed.success && !locked}
        cannotSaveReason={
          parsed.success
            ? offText
            : t(elsewhere ? 'trigger.problem.elsewhere' : 'editor.cannotSave')
        }
        // Untouched, there is nothing to send.
        onSave={() => (dirty ? save(next) : Promise.resolve(true))}
        onClose={onClose}
      >
        <DrawerCheckNote />
        <FormLookupsProvider lookups={lookups}>
          <OfferedNames body={next} stepId="trigger">
            <TriggerForm
              value={trigger}
              onChange={(value) => {
                setTrigger(value);
                if (!needsRole(value.kind)) setChosen(null);
              }}
            />
          </OfferedNames>
        </FormLookupsProvider>
        {asksRole ? <RunAsPicker value={runAs} trigger={trigger} onChange={setChosen} /> : null}
      </EditorDrawer>
    </DrawerCheck>
  );
}
