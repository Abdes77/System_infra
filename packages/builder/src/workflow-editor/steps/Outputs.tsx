// What later steps can take from a call's answer: the list an operation fixes, shown as it is, or
// rows the author writes (a name, the place in the answer, a type). `status` is always there.
import { useTranslation } from '@erp/i18n';
import { Button, Input, Label } from '@erp/ui';
import { type Step, WORKFLOW_LIMITS } from '@erp/workflow';
import { useEffect, useId, useRef, useState } from 'react';
import type { Operation } from '../../datasource-editor/model.ts';
import { ErrorList, selectClass } from '../../forms/parts.tsx';
import { TARGET } from '../AddStep.tsx';
import { issueText } from '../issue-text.ts';
import { useIssues } from '../use-workflow-check.ts';

type CallStep = Extract<Step, { type: 'callConnector' }>;
export type Output = NonNullable<CallStep['outputs']>[number];

const TYPES = ['text', 'number', 'boolean', 'date'] as const;
/** The format's rule of a variable name and of a JSON pointer (`workflow/src/shapes.ts`). */
const NAME = /^[a-z][a-z0-9_]{0,39}$/;
const POINTER = /^(\/([^~/]|~[01])*)*$/;
const POINTER_MAX = 200;

/** The outputs a step stores for a list an operation fixes: those a later step can name. */
export function fixedOutputs(operation: Operation): Output[] {
  if (operation.output === 'declared') return [];
  return operation.output
    .filter((o) => NAME.test(o.name) && o.name !== 'status')
    .slice(0, WORKFLOW_LIMITS.outputs)
    .map((o) => ({ name: o.name, pointer: `/${o.name}`, type: o.type }));
}

export interface OutputsProps {
  step: CallStep;
  onChange(next: CallStep): void;
  /** Absent while it is not known: the stored outputs are then shown and left as they are. */
  operation: Operation | undefined;
}

export function Outputs({ step, onChange, operation }: OutputsProps) {
  const { t } = useTranslation(['workflowEditor', 'connectors']);
  const id = useId();
  const rows = step.outputs ?? [];
  const issues = useIssues(`steps.${step.id}.outputs`, { below: true });
  const root = useRef<HTMLFieldSetElement>(null);
  const nextKey = useRef(rows.length);
  const [keys, setKeys] = useState(() => rows.map((_, i) => i));
  const focusAt = useRef<number | null>(null);
  const max = WORKFLOW_LIMITS.outputs;
  const full = rows.length >= max;
  const fixed = operation && operation.output !== 'declared' ? operation.output : undefined;
  const declared = operation?.output === 'declared';

  const set = (next: Output[]) => {
    const { outputs: _old, ...rest } = step;
    onChange(next.length === 0 ? rest : { ...rest, outputs: next });
  };

  useEffect(() => {
    const index = focusAt.current;
    if (index === null) return;
    focusAt.current = null;
    const buttons =
      root.current?.querySelectorAll<HTMLElement>('[data-slot="output-remove"]') ?? [];
    const next =
      buttons[Math.min(index, buttons.length - 1)] ??
      root.current?.querySelector<HTMLElement>('[data-slot="output-add"]');
    next?.focus();
  }, [rows.length]);

  return (
    <fieldset
      ref={root}
      data-slot="outputs"
      className="m-0 flex min-w-0 flex-col gap-3 rounded-md border p-3"
    >
      <legend className="px-1 text-sm font-semibold">{t('steps.callConnector.outputs')}</legend>
      <p data-slot="outputs-status" className="m-0 text-sm text-muted-foreground">
        {t('steps.callConnector.statusAlways')}
      </p>
      {rows.length > 0 && !step.saveAs ? (
        <ErrorList errors={[t('steps.callConnector.outputsNeedName')]} />
      ) : null}
      <ErrorList errors={[...new Set(issues.map((i) => issueText(t as never, i)))]} />
      {fixed ? (
        fixed.length === 0 ? null : (
          <ul data-slot="outputs-fixed" className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
            {fixed.slice(0, max).map((o) => (
              <li key={o.name} data-output={o.name}>
                {t(o.labelKey as never) as string}: <code dir="ltr">{o.name}</code>,{' '}
                {t(`steps.callConnector.types.${o.type}`)}
                {NAME.test(o.name) && o.name !== 'status' ? null : (
                  <span className="text-muted-foreground">
                    {' '}
                    {t('steps.callConnector.unusable')}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )
      ) : declared ? (
        <>
          <p id={`${id}-hint`} className="m-0 text-sm text-muted-foreground">
            {t('steps.callConnector.pointerHint')}
          </p>
          {rows.map((row, i) => {
            const n = i + 1;
            const key = keys[i] ?? -i - 1;
            const change = (part: Partial<Output>) =>
              set(rows.map((o, j) => (j === i ? { ...o, ...part } : o)));
            const nameProblem = !NAME.test(row.name)
              ? 'nameProblem'
              : row.name === 'status'
                ? 'statusProblem'
                : rows.some((o, j) => j !== i && o.name === row.name)
                  ? 'sameName'
                  : null;
            const pointerProblem = row.pointer.length > POINTER_MAX || !POINTER.test(row.pointer);
            return (
              <div key={key} data-slot="output-row" className="flex min-w-0 flex-col gap-1.5">
                <Label htmlFor={`${id}-${key}-name`}>
                  {t('steps.callConnector.outputName', { n })}
                </Label>
                <Input
                  id={`${id}-${key}-name`}
                  dir="ltr"
                  autoCapitalize="none"
                  autoComplete="off"
                  spellCheck={false}
                  value={row.name}
                  aria-invalid={nameProblem !== null || undefined}
                  aria-describedby={nameProblem ? `${id}-${key}-name-problem` : undefined}
                  onChange={(e) => change({ name: e.target.value })}
                />
                <ErrorList
                  id={`${id}-${key}-name-problem`}
                  errors={nameProblem ? [t(`steps.callConnector.${nameProblem}`)] : []}
                />
                <Label htmlFor={`${id}-${key}-pointer`}>
                  {t('steps.callConnector.outputPointer', { n })}
                </Label>
                <Input
                  id={`${id}-${key}-pointer`}
                  dir="ltr"
                  autoCapitalize="none"
                  autoComplete="off"
                  spellCheck={false}
                  value={row.pointer}
                  aria-invalid={pointerProblem || undefined}
                  aria-describedby={`${id}-hint${pointerProblem ? ` ${id}-${key}-pointer-problem` : ''}`}
                  onChange={(e) => change({ pointer: e.target.value })}
                />
                <ErrorList
                  id={`${id}-${key}-pointer-problem`}
                  errors={pointerProblem ? [t('steps.callConnector.pointerProblem')] : []}
                />
                <Label htmlFor={`${id}-${key}-type`}>
                  {t('steps.callConnector.outputType', { n })}
                </Label>
                <select
                  id={`${id}-${key}-type`}
                  className={selectClass}
                  style={TARGET}
                  value={row.type}
                  onChange={(e) => change({ type: e.target.value as Output['type'] })}
                >
                  {TYPES.map((type) => (
                    <option key={type} value={type}>
                      {t(`steps.callConnector.types.${type}`)}
                    </option>
                  ))}
                </select>
                <div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    style={TARGET}
                    data-slot="output-remove"
                    aria-label={t('steps.callConnector.removeOutput', { n })}
                    onClick={() => {
                      focusAt.current = i;
                      setKeys((now) => now.filter((_, j) => j !== i));
                      set(rows.filter((_, j) => j !== i));
                    }}
                  >
                    {t('recipients.removeShort')}
                  </Button>
                </div>
              </div>
            );
          })}
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              style={TARGET}
              data-slot="output-add"
              aria-disabled={full || undefined}
              onClick={() => {
                if (full) return;
                setKeys((now) => [...now.slice(0, rows.length), nextKey.current++]);
                set([...rows, { name: '', pointer: '', type: 'text' }]);
              }}
            >
              {t('steps.callConnector.addOutput')}
            </Button>
          </div>
          {full ? (
            <p role="status" data-slot="outputs-full" className="m-0 text-sm text-muted-foreground">
              {t('steps.callConnector.outputsFull', { max })}
            </p>
          ) : null}
        </>
      ) : rows.length === 0 ? null : (
        <ul data-slot="outputs-stored" className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
          {rows.map((o) => (
            <li key={o.name}>
              <code dir="ltr">{o.name}</code> <code dir="ltr">{o.pointer}</code>,{' '}
              {t(`steps.callConnector.types.${o.type}`)}
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}
