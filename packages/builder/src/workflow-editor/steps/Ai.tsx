// "Ask the AI": the instruction, what kind of answer it gives, and the name later steps use.
import { useTranslation } from '@erp/i18n';
import {
  Badge,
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
import { AI_STEP_LIMITS, type Step } from '@erp/workflow';
import { useEffect, useId, useRef, useState } from 'react';
import { ErrorList } from '../../forms/parts.tsx';
import { TARGET } from '../AddStep.tsx';
import { TemplateInput } from '../inputs/TemplateInput.tsx';
import { issueText } from '../issue-text.ts';
import { AI_BADGE } from '../StepCard.tsx';
import { useIssues } from '../use-workflow-check.ts';
import { FormBodyProvider } from './form-body.ts';
import { SaveAs } from './SaveAs.tsx';
import type { StepFormProps } from './types.ts';

type AiStep = Extract<Step, { type: 'ai' }>;
type Kind = AiStep['output']['kind'];
const KINDS: readonly Kind[] = ['text', 'choice', 'number'];

/** The number typed for the longest answer; 0, which the format refuses, for what is none. */
function lengthOf(written: string): number {
  const n = Number(written.trim());
  return Number.isInteger(n) && n >= 1 && n <= AI_STEP_LIMITS.maxChars ? n : 0;
}

export default function Ai({ step, onChange, body }: StepFormProps<AiStep>) {
  const { t, i18n } = useTranslation('workflowEditor');
  const id = useId();
  const outputIssues = useIssues(`steps.${step.id}.output`, { below: true });
  const [asking, setAsking] = useState<Kind | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const { output } = step;
  // Shown with the preset while the step says none; written only when somebody types.
  const [length, setLength] = useState(() =>
    String(
      (output.kind === 'text' ? output.maxChars : undefined) ?? AI_STEP_LIMITS.defaultMaxChars,
    ),
  );
  const format = new Intl.NumberFormat(i18n.language);
  const lengthOk = length.trim() === '' || lengthOf(length) !== 0;

  const become = (kind: Kind) => {
    setLength(String(AI_STEP_LIMITS.defaultMaxChars));
    onChange({
      ...step,
      output: kind === 'choice' ? { kind, options: [''] } : { kind },
    });
  };
  const choose = (kind: Kind, from: HTMLElement) => {
    if (kind === output.kind) return;
    if (output.kind === 'choice' && output.options.some((o) => o !== '')) {
      opener.current = from;
      setAsking(kind);
    } else become(kind);
  };

  return (
    <FormBodyProvider value={body}>
      <div className="flex flex-wrap items-center gap-2" data-slot="ai-head">
        <Badge variant="outline" style={AI_BADGE}>
          {t('tree.ai')}
        </Badge>
        <p className="m-0 text-sm text-muted-foreground">
          {t('steps.ai.provider')} {t('steps.ai.stops')}
        </p>
      </div>
      <TemplateInput
        label={t('steps.ai.instruction')}
        value={step.instruction}
        path={`steps.${step.id}.instruction`}
        stepId={step.id}
        multiline
        onChange={(instruction) => onChange({ ...step, instruction })}
      />
      <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
        <legend className="mb-1 p-0 text-sm font-semibold">{t('steps.ai.answer')}</legend>
        {KINDS.map((kind) => (
          <label key={kind} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name={`${id}-kind`}
              value={kind}
              checked={output.kind === kind}
              onChange={(e) => choose(kind, e.currentTarget)}
            />
            {t(`steps.ai.kinds.${kind}`)}
          </label>
        ))}
        <ErrorList errors={[...new Set(outputIssues.map((i) => issueText(t, i)))]} />
      </fieldset>
      {output.kind === 'text' ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-length`}>{t('steps.ai.maxChars')}</Label>
          <Input
            id={`${id}-length`}
            inputMode="numeric"
            value={length}
            aria-invalid={!lengthOk || undefined}
            aria-describedby={lengthOk ? undefined : `${id}-length-problem`}
            onChange={(e) => {
              setLength(e.target.value);
              const written = e.target.value.trim();
              const { maxChars: _old, ...rest } = output;
              onChange({
                ...step,
                output: written === '' ? rest : { ...rest, maxChars: lengthOf(written) },
              });
            }}
          />
          <ErrorList
            id={`${id}-length-problem`}
            errors={
              lengthOk
                ? []
                : [t('steps.ai.maxCharsProblem', { max: format.format(AI_STEP_LIMITS.maxChars) })]
            }
          />
        </div>
      ) : null}
      {output.kind === 'choice' ? (
        <Options
          options={output.options}
          onChange={(options) => onChange({ ...step, output: { ...output, options } })}
        />
      ) : null}
      <SaveAs
        value={step.saveAs}
        path={`steps.${step.id}.saveAs`}
        // The format requires it: while it is empty the step cannot be saved.
        onChange={(saveAs) => onChange({ ...step, saveAs: saveAs ?? '' })}
      />
      {step.saveAs ? (
        <p data-slot="ai-later" className="m-0 text-sm text-muted-foreground">
          {t('steps.ai.later')} <code dir="ltr">{`${step.saveAs}.answer`}</code>
        </p>
      ) : (
        <ErrorList errors={[t('steps.ai.needName')]} />
      )}
      {asking ? (
        <Dialog open onOpenChange={(open) => !open && setAsking(null)}>
          <DialogContent
            closeLabel={t('editor.close')}
            data-slot="ai-change"
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              // With the options gone the chosen kind has the focus, else the one that stayed.
              const at = opener.current;
              (at instanceof HTMLInputElement && at.checked
                ? at
                : at?.closest('fieldset')?.querySelector<HTMLElement>('input:checked')
              )?.focus();
            }}
          >
            <DialogHeader>
              <DialogTitle>{t('steps.ai.dropTitle')}</DialogTitle>
              <DialogDescription>{t('steps.ai.dropText')}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                style={TARGET}
                onClick={() => setAsking(null)}
              >
                {t('steps.ai.dropKeep')}
              </Button>
              <Button
                type="button"
                style={TARGET}
                data-slot="ai-change-confirm"
                onClick={() => {
                  become(asking);
                  setAsking(null);
                }}
              >
                {t('steps.ai.dropConfirm')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </FormBodyProvider>
  );
}

function Options({ options, onChange }: { options: string[]; onChange(next: string[]): void }) {
  const { t } = useTranslation('workflowEditor');
  const id = useId();
  const root = useRef<HTMLFieldSetElement>(null);
  const nextKey = useRef(options.length);
  const [keys, setKeys] = useState(() => options.map((_, i) => i));
  const focusAt = useRef<number | null>(null);
  const max = AI_STEP_LIMITS.options;
  const full = options.length >= max;

  useEffect(() => {
    const index = focusAt.current;
    if (index === null) return;
    focusAt.current = null;
    const buttons =
      root.current?.querySelectorAll<HTMLElement>('[data-slot="option-remove"]') ?? [];
    const next =
      buttons[Math.min(index, buttons.length - 1)] ??
      root.current?.querySelector<HTMLElement>('[data-slot="option-add"]');
    next?.focus();
  }, [options.length]);

  return (
    <fieldset
      ref={root}
      data-slot="ai-options"
      className="m-0 flex min-w-0 flex-col gap-3 rounded-md border p-3"
    >
      <legend className="px-1 text-sm font-semibold">{t('steps.ai.options')}</legend>
      {options.map((option, i) => {
        const n = i + 1;
        const key = keys[i] ?? -i - 1;
        const problem =
          option === ''
            ? t('steps.ai.optionEmpty')
            : [...option].length > AI_STEP_LIMITS.optionChars
              ? t('steps.ai.optionLong', { max: AI_STEP_LIMITS.optionChars })
              : options.some((o, j) => j !== i && o === option)
                ? t('steps.ai.optionSame')
                : null;
        return (
          <div key={key} data-slot="option-row" className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-${key}`}>{t('steps.ai.option', { n })}</Label>
            <Input
              id={`${id}-${key}`}
              value={option}
              aria-invalid={problem !== null || undefined}
              aria-describedby={problem ? `${id}-${key}-problem` : undefined}
              onChange={(e) => onChange(options.map((o, j) => (j === i ? e.target.value : o)))}
            />
            <ErrorList id={`${id}-${key}-problem`} errors={problem ? [problem] : []} />
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                style={TARGET}
                data-slot="option-remove"
                aria-label={t('steps.ai.removeOption', { n })}
                onClick={() => {
                  focusAt.current = i;
                  setKeys((now) => now.filter((_, j) => j !== i));
                  onChange(options.filter((_, j) => j !== i));
                }}
              >
                {t('recipients.removeShort')}
              </Button>
            </div>
          </div>
        );
      })}
      {options.length === 0 ? <ErrorList errors={[t('steps.ai.noOption')]} /> : null}
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          style={TARGET}
          data-slot="option-add"
          aria-disabled={full || undefined}
          onClick={() => {
            if (full) return;
            setKeys((now) => [...now.slice(0, options.length), nextKey.current++]);
            onChange([...options, '']);
          }}
        >
          {t('steps.ai.addOption')}
        </Button>
      </div>
      {full ? (
        <p role="status" data-slot="options-full" className="m-0 text-sm text-muted-foreground">
          {t('steps.ai.optionsFull', { max })}
        </p>
      ) : null}
    </fieldset>
  );
}
