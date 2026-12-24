// A formula of a workflow. The only file that knows how one is drawn: a plain text area until
// TUI05's editor is in the tree (test `formula-input-source.test.ts`).
import { useTranslation } from '@erp/i18n';
import { Label, Textarea } from '@erp/ui';
import { WORKFLOW_LIMITS } from '@erp/workflow';
import { useId } from 'react';
import { ErrorList } from '../../forms/parts.tsx';
import { issueText } from '../issue-text.ts';
import { useIssues } from '../use-workflow-check.ts';

export interface FormulaInputProps {
  label: string;
  hint?: string | undefined;
  value: string;
  onChange(value: string): void;
  /** The place of the formula in the body: where its problems are. */
  path: string;
  /** The step it is in (`'trigger'` for the trigger's): which names it may use. */
  stepId?: string | undefined;
  required?: boolean | undefined;
}

export function FormulaInput({ label, hint, value, onChange, path, required }: FormulaInputProps) {
  const { t } = useTranslation('workflowEditor');
  const id = useId();
  const hintId = useId();
  const errorId = useId();
  const words = [
    ...new Set(
      useIssues(path).map((issue) => issueText(t, issue, value.slice(issue.from, issue.to))),
    ),
  ];
  const described = [hint ? hintId : '', words.length > 0 ? errorId : ''].filter(Boolean);
  return (
    <div data-slot="formula-input" className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {hint ? (
        <p id={hintId} className="m-0 text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
      <Textarea
        id={id}
        dir="ltr"
        className="font-mono"
        spellCheck={false}
        maxLength={WORKFLOW_LIMITS.formulaChars}
        value={value}
        required={required}
        aria-invalid={words.length > 0 || undefined}
        aria-describedby={described.join(' ') || undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      <ErrorList id={errorId} errors={words} />
    </div>
  );
}
