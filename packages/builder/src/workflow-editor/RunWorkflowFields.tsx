// The parameters of "Run a workflow" in the action editor: the workflow and, when it runs on a
// record, the record. The stored action is `workflowRunAction(choice, recordId)` of button.ts.
import type { Action } from '@erp/config';
import { text, useTranslation } from '@erp/i18n';
import type { Operand } from '@erp/records/expr';
import { useId, useState } from 'react';
import { type EventScope, useEventScope, useLookups } from '../forms/context.tsx';
import { OperandEditor, useDefaultKinds } from '../forms/OperandEditor.tsx';
import { Row, selectClass } from '../forms/parts.tsx';
import { type WorkflowButtonChoice, workflowRunAction } from './button.ts';

type RunWorkflowAction = Extract<Action, { do: 'runWorkflow' }>;

/** The events whose payload is a record, so it has its `id`. */
const EVENTS_WITH_ID: ReadonlySet<string> = new Set([
  'rowClick',
  'cardClick',
  'open',
  'edit',
  'saved',
]);
// The page variables a draft accepts (`operandSchema` of @erp/config, which does not export it).
const PAGE_VARIABLE = /^(user\.id|now|today|(page|vars)\.[A-Za-z][A-Za-z0-9_]{0,63})$/;

const fitsIn = (scope: EventScope | undefined, w: WorkflowButtonChoice): boolean =>
  w.typeId === undefined || scope?.recordTypeIds.includes(w.typeId) === true;

/**
 * The workflows an event here can run: those without a record type, or of a type at hand. None
 * in a workspace without workflows, also when its draft still holds some: the server runs none.
 */
export function useOfferedWorkflows(): WorkflowButtonChoice[] {
  const { workflows = [] } = useLookups();
  const scope = useEventScope();
  return scope?.workflowsOn === false ? [] : workflows.filter((w) => fitsIn(scope, w));
}

function recordPreset(scope: EventScope | undefined): Operand | undefined {
  if (scope && EVENTS_WITH_ID.has(scope.event)) return { field: 'id' };
  return scope?.pageParam === undefined ? undefined : { var: `page.${scope.pageParam}` };
}

/** The action a newly chosen "Run a workflow" starts with: a draft takes no empty workflow. */
export function firstRunAction(
  offered: readonly WorkflowButtonChoice[],
  scope: EventScope | undefined,
): RunWorkflowAction {
  const choice = offered.find((w) => w.enabled) ?? offered[0];
  if (!choice) return { do: 'runWorkflow', workflowId: '' };
  return workflowRunAction(choice, recordPreset(scope));
}

/** Whether the operand says which record: something is in it, and a draft takes it. */
function says(operand: Operand | undefined): operand is Operand {
  if (operand === undefined) return false;
  if ('var' in operand) return PAGE_VARIABLE.test(operand.var);
  if ('field' in operand) return operand.field !== '';
  return typeof operand.value === 'string' && operand.value !== '';
}

export function RunWorkflowFields({
  value,
  onChange,
}: {
  value: RunWorkflowAction;
  onChange(value: RunWorkflowAction): void;
}) {
  const { t, i18n } = useTranslation('workflowEditor');
  const { workflows = [] } = useLookups();
  const offered = useOfferedWorkflows();
  const scope = useEventScope();
  const id = useId();
  // A record id is a text: the runtime takes a number, a yes or no or an amount for no record.
  const kinds = useDefaultKinds().map((k) =>
    k.kind === 'value' ? { ...k, literals: ['text'] as const } : k,
  );
  // What is being typed for the record; a half-typed page variable is not written to the draft.
  const [typed, setTyped] = useState<Operand>();
  const current = workflows.find((w) => w.id === value.workflowId);
  const listed = offered.some((w) => w.id === value.workflowId);
  const options = current && !listed ? [...offered, current] : offered;
  const nameOf = (w: WorkflowButtonChoice) => text(w.name, i18n.language) || w.key;
  const written = JSON.stringify(value.recordId);
  const kept =
    typed !== undefined && JSON.stringify(says(typed) ? typed : undefined) === written
      ? typed
      : value.recordId;
  const note =
    current && (!current.enabled || scope?.workflowsOn === false)
      ? t('run.off')
      : current && !fitsIn(scope, current)
        ? t('run.otherType')
        : !current && value.workflowId !== ''
          ? t('run.removed')
          : undefined;
  return (
    <>
      <Row label={t('run.workflow')} htmlFor={`${id}-workflow`} errors={[]}>
        <select
          id={`${id}-workflow`}
          aria-describedby={note ? `${id}-note` : undefined}
          className={selectClass}
          value={value.workflowId}
          onChange={(e) => {
            const next = workflows.find((w) => w.id === e.target.value);
            if (!next) return;
            setTyped(undefined);
            onChange(workflowRunAction(next, value.recordId ?? recordPreset(scope)));
          }}
        >
          {value.workflowId === '' ? (
            <option value="" disabled>
              {t('run.choose')}
            </option>
          ) : null}
          {options.map((w) => (
            <option key={w.id} value={w.id}>
              {w.enabled ? nameOf(w) : t('run.offOption', { name: nameOf(w) })}
            </option>
          ))}
          {!current && value.workflowId !== '' ? (
            <option value={value.workflowId}>{t('run.unknown')}</option>
          ) : null}
        </select>
        {note ? (
          <p id={`${id}-note`} className="m-0 text-sm text-muted-foreground">
            {note}
          </p>
        ) : null}
      </Row>
      {current?.takesRecord ? (
        <Row label={t('run.record')} htmlFor={`${id}-record`} errors={[]}>
          <OperandEditor
            id={`${id}-record`}
            label={t('run.record')}
            kinds={kinds}
            value={kept as Record<string, unknown> | undefined}
            onChange={(next) => {
              const operand = next as Operand;
              setTyped(operand);
              onChange(workflowRunAction(current, says(operand) ? operand : undefined));
            }}
          />
          {says(kept) ? null : (
            <p role="status" className="m-0 text-sm text-muted-foreground">
              {t('run.missing')}
            </p>
          )}
        </Row>
      ) : null}
    </>
  );
}
