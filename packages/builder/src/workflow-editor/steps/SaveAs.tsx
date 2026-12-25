// "What later steps can use": the name a step saves its result under. What the format refuses is
// said as it is typed; renaming or removing a name that later steps use says which steps.
import { useTranslation } from '@erp/i18n';
import { Input, Label } from '@erp/ui';
import {
  parseTemplate,
  type Step,
  scopeAt,
  stepTypes,
  treeIssues,
  type WorkflowBody,
  type WorkflowIssue,
} from '@erp/workflow';
import { useId } from 'react';
import { ErrorList } from '../../forms/parts.tsx';
import { issueText } from '../issue-text.ts';
import { stepLabels } from '../step-words.ts';
import { useIssues } from '../use-workflow-check.ts';
import { useWorkflowEditor } from '../WorkflowEditor.tsx';
import { useFormBody } from './form-body.ts';

/** A formula without its written texts, so that a word inside quotes is not a name. */
const unquoted = (formula: string) => formula.replace(/"(?:[^"]|"")*"/g, '""');

/** Whether a step names `name`: as its record, or in a formula or a text's placeholder. */
function uses(step: Step, name: string): boolean {
  if (step.type === 'updateRecord' && step.target.kind === 'var' && step.target.name === name) {
    return true;
  }
  if (step.type === 'notify' && typeof step.record === 'object' && step.record.var === name) {
    return true;
  }
  const def = stepTypes().find((d) => d.type === step.type);
  const formulas = [
    ...(def?.formulas(step).map((f) => f.formula) ?? []),
    ...(def?.templates(step) ?? []).flatMap((template) =>
      Object.values(template.text).flatMap((written) => {
        const parsed = parseTemplate(written);
        return parsed.ok
          ? parsed.parts.flatMap((p) => (typeof p === 'string' ? [] : [p.formula]))
          : [];
      }),
    ),
  ];
  // Not after a dot (a field of another record) and not before a bracket (a function).
  const word = new RegExp(`(?<![\\w.])${name}(?![\\w(])`);
  return formulas.some((f) => word.test(unquoted(f)));
}

/** The later steps that use what `stepId` saves as `name`, in the order of the body. */
function usersOf(body: WorkflowBody, stepId: string, name: string): string[] {
  return body.steps
    .filter(
      (s) =>
        uses(s, name) &&
        scopeAt(body, s.id).some((e) => e.name === name && 'from' in e && e.from === stepId),
    )
    .map((s) => s.id);
}

export interface SaveAsProps {
  value: string | undefined;
  onChange(value: string | undefined): void;
  /** `steps.<step id>.saveAs`. */
  path: string;
  optional?: boolean;
}

export function SaveAs({ value, onChange, path, optional = false }: SaveAsProps) {
  const { t, i18n } = useTranslation('workflowEditor');
  const editor = useWorkflowEditor();
  const draft = useFormBody() ?? editor.body;
  const checked = useIssues(path);
  const id = useId();
  const hintId = useId();
  const errorId = useId();
  const usedId = useId();
  const stepId = path.split('.')[1] ?? '';

  // The format's own answer comes at once; the server's check may add to it. Of two steps with one
  // name the format blames the later one of the body: the name is taken for this one as well.
  const takenBy = (issue: WorkflowIssue) =>
    issue.code === 'name_taken' &&
    draft.steps.some(
      (s) => 'saveAs' in s && s.saveAs === value && issue.path === `steps.${s.id}.saveAs`,
    );
  const issues = [...treeIssues(draft).filter((i) => i.path === path || takenBy(i)), ...checked];
  const errors = [...new Set(issues.map((i) => issueText(t, i)))];

  const stored = editor.body.steps.find((s) => s.id === stepId);
  const before = stored && 'saveAs' in stored ? stored.saveAs : undefined;
  const users =
    before !== undefined && before !== value ? usersOf(editor.body, stepId, before) : [];
  const labels = users.length > 0 ? stepLabels(t as never, editor.body, i18n.language) : null;

  return (
    <div data-slot="save-as" className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{t(optional ? 'steps.saveAs.optional' : 'steps.saveAs.label')}</Label>
      <Input
        id={id}
        dir="ltr"
        value={value ?? ''}
        aria-invalid={errors.length > 0 || undefined}
        aria-describedby={[hintId, errors.length > 0 ? errorId : '', users.length > 0 ? usedId : '']
          .filter(Boolean)
          .join(' ')}
        onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value)}
      />
      <p id={hintId} className="m-0 text-sm text-muted-foreground">
        {t('steps.saveAs.hint')}
      </p>
      <ErrorList id={errorId} errors={errors} />
      {labels ? (
        <p id={usedId} data-slot="save-as-used" role="status" className="m-0 text-sm">
          {t('steps.saveAs.used', {
            name: before,
            steps: new Intl.ListFormat(i18n.language).format(users.map((u) => labels.get(u) ?? '')),
          })}
        </p>
      ) : null}
    </div>
  );
}
