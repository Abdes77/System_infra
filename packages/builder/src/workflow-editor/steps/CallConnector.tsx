// "Call a connected system": the connection, its operation, one input per field of the operation,
// what later steps take from the answer. No secret is shown or asked for.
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
  Switch,
} from '@erp/ui';
import { canonicalJson, type Formula, type Step, type Template } from '@erp/workflow';
import { useEffect, useId, useRef, useState } from 'react';
import type { ConnectorType, Operation } from '../../datasource-editor/model.ts';
import { ErrorList, selectClass } from '../../forms/parts.tsx';
import { TARGET } from '../AddStep.tsx';
import { type Choice, type Chosen, ConnectionPicker, SECRET_INPUTS } from '../ConnectionPicker.tsx';
import { TemplateInput } from '../inputs/TemplateInput.tsx';
import { issueText } from '../issue-text.ts';
import { useIssues } from '../use-workflow-check.ts';
import { useWorkflowEditor } from '../WorkflowEditor.tsx';
import { FormBodyProvider } from './form-body.ts';
import { fixedOutputs, Outputs } from './Outputs.tsx';
import { SaveAs } from './SaveAs.tsx';
import type { StepFormProps } from './types.ts';
import { StepFormula } from './ValuesEditor.tsx';

type CallStep = Extract<Step, { type: 'callConnector' }>;
type Field = Operation['input'][number];
type Member = Formula | Template;

/** As the format reads a member: `{ formula }` alone is a formula, anything else a text. */
const isFormula = (v: Member): v is Formula =>
  Object.hasOwn(v, 'formula') && typeof v.formula === 'string' && Object.keys(v).length === 1;

const memberOf = (input: CallStep['input'], name: string): Member | undefined =>
  Object.hasOwn(input, name) ? input[name] : undefined;

/** The text a member stands for, for what another input requires; a formula's is not known. */
const writtenText = (v: Member | undefined): string | undefined =>
  v === undefined || isFormula(v) ? undefined : v.en;

const isRequired = (field: Field, input: CallStep['input']): boolean =>
  field.required === true ||
  (field.requiredWhen !== undefined &&
    writtenText(memberOf(input, field.requiredWhen.field)) === field.requiredWhen.equals);

/** The step with a member set, or without it. */
function withInput(step: CallStep, name: string, value: Member | undefined): CallStep {
  const input = { ...step.input };
  if (value === undefined) delete input[name];
  else input[name] = value;
  return { ...step, input };
}

function withOutputs(step: CallStep, outputs: CallStep['outputs']): CallStep {
  const { outputs: _old, ...rest } = step;
  return outputs === undefined || outputs.length === 0 ? rest : { ...rest, outputs };
}

/**
 * The step after another connection or operation was chosen. Between connections of one connector
 * everything stays; back at the stored choice it is the stored one; else the inputs the new
 * operation has stay, and another connector starts anew (with its operation when it has one).
 */
function changed(
  step: CallStep,
  next: Choice,
  { from, to }: { from: ConnectorType | undefined; to: ConnectorType | undefined },
  stored: CallStep | undefined,
): CallStep {
  const connection = next.connectionId !== step.connectionId;
  const sameConnector = !from || from.key === to?.key;
  if (connection) {
    if (!to || (sameConnector && to.operations.some((o) => o.key === step.operation))) {
      return { ...step, connectionId: next.connectionId };
    }
  }
  const restored =
    stored &&
    stored.connectionId === next.connectionId &&
    (connection || stored.operation === next.operation);
  if (restored) {
    return withOutputs(
      {
        ...step,
        connectionId: stored.connectionId,
        operation: stored.operation,
        input: stored.input,
      },
      stored.outputs,
    );
  }
  const operation = connection
    ? to?.operations.length === 1
      ? (to.operations[0]?.key ?? '')
      : ''
    : next.operation;
  const of = to?.operations.find((o) => o.key === operation);
  const names = new Set(connection ? [] : (of?.input.map((f) => f.name) ?? []));
  const input = Object.fromEntries(Object.entries(step.input).filter(([name]) => names.has(name)));
  const before = from?.operations.find((o) => o.key === step.operation);
  const moved = { ...step, connectionId: next.connectionId, operation, input };
  if (of && of.output !== 'declared') {
    return withOutputs(moved, step.saveAs === undefined ? undefined : fixedOutputs(of));
  }
  // Rows the author wrote stay for another operation whose outputs are written too.
  return withOutputs(
    moved,
    connection || (before && before.output !== 'declared') ? undefined : step.outputs,
  );
}

/**
 * Whether going from `a` to `b` takes away or replaces a value somebody wrote: an input, or a row of
 * the outputs unless the operation fixes them (`fixed`).
 */
const loses = (a: CallStep, b: CallStep, fixed: boolean) =>
  (!fixed &&
    a.outputs !== undefined &&
    a.outputs.length > 0 &&
    canonicalJson(a.outputs) !== canonicalJson(b.outputs ?? [])) ||
  Object.entries(a.input).some(([name, value]) => {
    const after = memberOf(b.input, name);
    return after === undefined || canonicalJson(after) !== canonicalJson(value);
  });

export default function CallConnector({ step, onChange, body }: StepFormProps<CallStep>) {
  const { t } = useTranslation('workflowEditor');
  const editor = useWorkflowEditor();
  const connectionIssues = useIssues(`steps.${step.id}.connectionId`);
  const operationIssues = useIssues(`steps.${step.id}.operation`);
  const [asking, setAsking] = useState<CallStep | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const root = useRef<HTMLDivElement>(null);

  const found = editor.body.steps.find((s) => s.id === step.id);
  const stored = found?.type === 'callConnector' ? found : undefined;
  const words = (issues: typeof connectionIssues) => [
    ...new Set(issues.map((i) => issueText(t, i))),
  ];

  return (
    <FormBodyProvider value={body}>
      <div ref={root} className="flex min-w-0 flex-col gap-4">
        <ConnectionPicker
          connectionId={step.connectionId}
          operation={step.operation}
          errors={{ connection: words(connectionIssues), operation: words(operationIssues) }}
          onChange={(next, types) => {
            const after = changed(step, next, types, stored);
            const before = types.from?.operations.find((o) => o.key === step.operation);
            if (!loses(step, after, before !== undefined && before.output !== 'declared')) {
              onChange(after);
              return;
            }
            opener.current = document.activeElement as HTMLElement | null;
            setAsking(after);
          }}
        >
          {(chosen) => (
            <>
              <Inputs step={step} onChange={onChange} chosen={chosen} />
              <SaveAs
                value={step.saveAs}
                optional
                path={`steps.${step.id}.saveAs`}
                onChange={(saveAs) => {
                  const { saveAs: _old, ...rest } = step;
                  const next: CallStep = saveAs === undefined ? rest : { ...rest, saveAs };
                  const of = chosen.operation;
                  // The list an operation fixes is stored with the name, so later steps see it, and
                  // goes with it: nobody can remove it by hand.
                  onChange(
                    of && of.output !== 'declared'
                      ? withOutputs(next, saveAs === undefined ? undefined : fixedOutputs(of))
                      : next,
                  );
                }}
              />
              <Outputs step={step} onChange={onChange} operation={chosen.operation} />
            </>
          )}
        </ConnectionPicker>
      </div>
      {asking ? (
        <Dialog open onOpenChange={(open) => !open && setAsking(null)}>
          <DialogContent
            closeLabel={t('editor.close')}
            data-slot="call-change"
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              opener.current?.focus();
            }}
          >
            <DialogHeader>
              <DialogTitle>{t('steps.callConnector.dropTitle')}</DialogTitle>
              <DialogDescription>{t('steps.callConnector.dropText')}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                style={TARGET}
                onClick={() => setAsking(null)}
              >
                {t('steps.callConnector.dropKeep')}
              </Button>
              <Button
                type="button"
                style={TARGET}
                data-slot="call-change-confirm"
                onClick={() => {
                  onChange(asking);
                  setAsking(null);
                }}
              >
                {t('steps.callConnector.dropConfirm')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </FormBodyProvider>
  );
}

/** A member as it is written, to show where it cannot be edited. */
const shown = (v: Member): string => (isFormula(v) ? v.formula : Object.values(v).join(' / '));

function Inputs({
  step,
  onChange,
  chosen,
}: {
  step: CallStep;
  onChange(next: CallStep): void;
  chosen: Chosen;
}) {
  const { t } = useTranslation('workflowEditor');
  const root = useRef<HTMLFieldSetElement>(null);
  const removed = useRef(false);
  const fields = chosen.operation?.input ?? [];
  const known = new Set(fields.map((f) => f.name));
  const others = Object.entries(step.input).filter(([name]) => !known.has(name));
  /** Whether it is the operation that says which inputs there are. */
  const judged = chosen.operation !== undefined;

  useEffect(() => {
    if (!removed.current) return;
    removed.current = false;
    root.current?.focus();
  });

  if (!judged && others.length === 0) return null;
  return (
    <fieldset
      ref={root}
      tabIndex={-1}
      data-slot="call-inputs"
      className="m-0 flex min-w-0 flex-col gap-4 rounded-md border p-3 outline-none"
    >
      <legend className="px-1 text-sm font-semibold">{t('steps.callConnector.inputs')}</legend>
      {fields.length === 0 && others.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">{t('steps.callConnector.noInputs')}</p>
      ) : null}
      {fields.map((field) => (
        <Input
          key={`${chosen.operation?.key} ${field.name}`}
          field={field}
          step={step}
          onChange={onChange}
        />
      ))}
      {others.map(([name, value]) => (
        <div key={name} data-slot="other-input" data-input={name} className="flex flex-col gap-1.5">
          <p className="m-0 text-sm">
            <code dir="ltr">{name}</code>:{' '}
            <code dir="ltr">{SECRET_INPUTS.has(name) ? '••••' : shown(value)}</code>
          </p>
          {judged ? (
            <>
              <p className="m-0 text-sm text-muted-foreground">
                {t('steps.callConnector.unknownInput')}
              </p>
              <div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  style={TARGET}
                  data-slot="input-remove"
                  aria-label={t('steps.callConnector.removeInput', { name })}
                  onClick={() => {
                    removed.current = true;
                    onChange(withInput(step, name, undefined));
                  }}
                >
                  {t('recipients.removeShort')}
                </Button>
              </div>
            </>
          ) : null}
        </div>
      ))}
    </fieldset>
  );
}

function Input({
  field,
  step,
  onChange,
}: {
  field: Field;
  step: CallStep;
  onChange(next: CallStep): void;
}) {
  const { t } = useTranslation(['workflowEditor', 'connectors']);
  const id = useId();
  const value = memberOf(step.input, field.name);
  const writes = field.type === 'text' || field.type === 'url' || field.type === 'json';
  const [formula, setFormula] = useState(() =>
    value === undefined ? field.type === 'number' || field.type === 'boolean' : isFormula(value),
  );
  /** What stood in the other way of writing it, for the way back. */
  const other = useRef<Member | undefined>(undefined);
  // A member chosen elsewhere (the stored one, back again) says itself how it is written.
  const asFormula = value === undefined ? formula : isFormula(value);
  const label = t(field.labelKey as never) as string;
  const required = isRequired(field, step.input);
  const path = `steps.${step.id}.input.${field.name}`;
  const set = (next: Member | undefined) => onChange(withInput(step, field.name, next));
  const marked = required ? `${label} *` : label;

  // A number or a yes/no is a formula, a choice a text; one stored the other way may be turned, and
  // the switch stays where it was used.
  const turnable = writes || asFormula === (field.type === 'choice');
  const [turned, setTurned] = useState(false);
  const select = field.type === 'choice' && !asFormula;
  const text = writtenText(value) ?? '';
  const missing = required && value === undefined;
  const issues = useIssues(path, { below: true });
  const problems = select ? [...new Set(issues.map((i) => issueText(t as never, i)))] : [];

  return (
    <div data-slot="call-input" data-input={field.name} className="flex min-w-0 flex-col gap-1.5">
      {asFormula ? (
        <StepFormula
          label={marked}
          value={value !== undefined && isFormula(value) ? value.formula : ''}
          path={path}
          stepId={step.id}
          required={required}
          onChange={(next) => set(next === '' ? undefined : { formula: next })}
        />
      ) : select ? (
        <>
          <Label htmlFor={id}>{marked}</Label>
          <select
            id={id}
            className={selectClass}
            style={TARGET}
            value={text}
            aria-required={required || undefined}
            aria-invalid={missing || problems.length > 0 || undefined}
            aria-describedby={
              [problems.length > 0 && `${id}-problem`, missing && `${id}-missing`]
                .filter(Boolean)
                .join(' ') || undefined
            }
            onChange={(e) => set(e.target.value === '' ? undefined : { en: e.target.value })}
          >
            <option value="">{t('steps.callConnector.choose')}</option>
            {text !== '' && !field.options?.includes(text) ? (
              <option value={text}>{t('steps.callConnector.unknown', { key: text })}</option>
            ) : null}
            {(field.options ?? []).map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
          <ErrorList id={`${id}-problem`} errors={problems} />
        </>
      ) : (
        <TemplateInput
          single
          multiline={field.type === 'json'}
          required={required}
          label={marked}
          value={(value as Template | undefined) ?? {}}
          path={path}
          stepId={step.id}
          onChange={(next) => set(Object.values(next).every((v) => v === '') ? undefined : next)}
        />
      )}
      {turnable || turned ? (
        <div className="flex items-center gap-2">
          <Switch
            id={`${id}-formula`}
            checked={asFormula}
            aria-label={t('steps.callConnector.asFormulaFor', { name: label })}
            onCheckedChange={(on) => {
              const kept = other.current;
              other.current = value;
              setFormula(on);
              setTurned(true);
              set(kept !== undefined && isFormula(kept) === on ? kept : undefined);
            }}
          />
          <Label htmlFor={`${id}-formula`}>{t('steps.callConnector.asFormula')}</Label>
        </div>
      ) : null}
      {missing ? (
        <ErrorList id={`${id}-missing`} errors={[t('steps.callConnector.required')]} />
      ) : null}
    </div>
  );
}
