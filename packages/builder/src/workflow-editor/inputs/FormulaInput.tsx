// A formula of a workflow: TUI05's editor, with the names of its place in the draft, the functions
// of the language and the problems of the workflow's own check. The only file that knows how one is
// drawn. It asks the tenant's API for nothing, so it needs no formula tools (`useFormulaTools`).
import { useTranslation } from '@erp/i18n';
import { WORKFLOW_LIMITS, type WorkflowBody, type WorkflowIssue } from '@erp/workflow';
import { createContext, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useBuilder } from '../../context.tsx';
import { ErrorList } from '../../forms/parts.tsx';
import { type FormulaFunction, LazyFormulaEditor } from '../../formulas/LazyFormulaEditor.tsx';
import { coveredAtFirst, issueText } from '../issue-text.ts';
import { useIssues } from '../use-workflow-check.ts';
import { useWorkflowEditor } from '../WorkflowEditor.tsx';
import { workflowNameSchema, workflowNamesAt, workflowWords } from './names.ts';

/** The body being edited, where a form holds a copy that differs from the saved one. */
const FormulaBody = createContext<WorkflowBody | null>(null);
export const FormulaBodyProvider = FormulaBody.Provider;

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

/** The functions of the language, loaded when the first formula is drawn. */
function useFunctions(): readonly FormulaFunction[] {
  const [functions, setFunctions] = useState<readonly FormulaFunction[]>([]);
  useEffect(() => {
    let current = true;
    void import('@erp/formula/functions').then(
      (m) => current && setFunctions(m.functionList()),
      // The editor works without the list.
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, []);
  return functions;
}

export function FormulaInput(props: FormulaInputProps) {
  const { label, hint, value, onChange, path, stepId = 'trigger', required = false } = props;
  const { t, i18n } = useTranslation('workflowEditor');
  const { store } = useBuilder();
  const editor = useWorkflowEditor();
  const body = useContext(FormulaBody) ?? editor.body;
  const id = useId();
  const errorId = useId();
  const root = useRef<HTMLDivElement>(null);
  const functions = useFunctions();
  const names = useMemo(
    () =>
      workflowNamesAt(
        body,
        stepId,
        workflowNameSchema(store.objects, workflowWords(t)),
        i18n.language,
      ),
    [body, stepId, store.objects, t, i18n.language],
  );

  // The editor says one problem that has a place, in the formula's words. Every other one (a code
  // it has no words for, one without a place, a second one) is said under it, in ours.
  const issues = useIssues(path);
  const covered = (issue: WorkflowIssue) => coveredAtFirst(issue, value).replace(/^"|"$/g, '');
  const theirs = issues.find((i) => i.from !== undefined && i18n.exists(`formula:issue.${i.code}`));
  const said = theirs ? issueText(t, theirs, covered(theirs)) : undefined;
  // The place is of the text that was checked: once other words stand there, none is marked.
  const inPlace = theirs && value.slice(theirs.from, theirs.to) === coveredAtFirst(theirs, value);
  const words = [
    ...new Set(issues.filter((i) => i !== theirs).map((i) => issueText(t, i, covered(i)))),
  ].filter((w) => w !== said);

  // The editor takes no `required` and no description of the caller, so both are set on its text
  // area: again whenever it appears (it is loaded late) or draws these attributes anew.
  const extra = words.length > 0;
  const invalid = extra || theirs !== undefined;
  useEffect(() => {
    const host = root.current;
    if (!host) return;
    const tie = () => {
      const area = host.querySelector('textarea');
      if (!area) return;
      const before = area.getAttribute('aria-describedby') ?? '';
      const ids = before.split(' ').filter((x) => x !== '' && x !== errorId);
      const after = [...ids, ...(extra ? [errorId] : [])].join(' ');
      if (after !== before) area.setAttribute('aria-describedby', after);
      if (area.getAttribute('aria-invalid') !== String(invalid)) {
        area.setAttribute('aria-invalid', String(invalid));
      }
      if (area.required !== required) area.required = required;
    };
    tie();
    const observer = new MutationObserver((changes) => {
      tie();
      // The list may reach under the edge of the drawer: the option the keys are on stays in sight.
      if (!changes.some((c) => c.attributeName === 'aria-activedescendant')) return;
      host.querySelector('[role="option"][aria-selected="true"]')?.scrollIntoView({
        block: 'nearest',
      });
    });
    observer.observe(host, {
      subtree: true,
      childList: true,
      attributeFilter: ['aria-describedby', 'aria-invalid', 'aria-activedescendant'],
    });
    return () => observer.disconnect();
  }, [errorId, extra, invalid, required]);

  return (
    <div ref={root} data-slot="formula-input" className="flex min-w-0 flex-col gap-1.5">
      <LazyFormulaEditor
        id={id}
        label={label}
        {...(hint === undefined ? {} : { hint })}
        value={value}
        onChange={onChange}
        names={names}
        functions={functions}
        maxLength={WORKFLOW_LIMITS.formulaChars}
        issues={
          theirs
            ? [
                {
                  code: theirs.code,
                  name: covered(theirs),
                  ...(inPlace && theirs.from !== undefined ? { from: theirs.from } : {}),
                  ...(inPlace && theirs.to !== undefined ? { to: theirs.to } : {}),
                },
              ]
            : []
        }
      />
      <ErrorList id={errorId} errors={words} />
    </div>
  );
}
