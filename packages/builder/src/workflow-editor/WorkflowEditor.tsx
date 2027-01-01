// The page of one workflow: name, description, switch, what starts it and whose rights it runs
// with, its steps, and its problems in words. Each of the two cards opens its form; the steps are
// drawn and changed by `StepTree`.
import { text, useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, AlertTitle, Button, Skeleton, Switch } from '@erp/ui';
import { type WorkflowBody, type WorkflowIssue, workflowBodySchema } from '@erp/workflow';
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { useBuilder } from '../context.tsx';
import { type FormLookups, FormLookupsProvider, LocalizedTextEditor } from '../forms/index.ts';
import { EditorDrawer } from './EditorDrawer.tsx';
import { FeatureOff } from './FeatureOff.tsx';
import { HiddenNotice } from './HiddenNotice.tsx';
import { useToldLookups } from './inputs/offered.tsx';
import { problemText } from './issue-text.ts';
import type { WorkflowListRow } from './list.ts';
import { workflowNameOk } from './NewWorkflow.tsx';
import { workflowUpdateOps } from './ops.ts';
import { RefusedNote } from './RefusedNote.tsx';
import { RightsDrawer } from './RunAsPicker.tsx';
import { memberRolesOf } from './role-choices.ts';
import { StepTree } from './StepTree.tsx';
import { TriggerDrawer } from './TriggerForm.tsx';
import { triggerWords } from './trigger-words.ts';
import {
  useCheck,
  useWorkflowCheck,
  type WorkflowCheck,
  WorkflowCheckProvider,
} from './use-workflow-check.ts';

// The app's build has no class for these here (it reads the classes of `@erp/ui`).
/** The two cards side by side where there is room, else one under the other. */
const CARDS = { gridTemplateColumns: 'repeat(auto-fit, minmax(min(280px, 100%), 1fr))' } as const;
const LIST = { paddingInlineStart: 16 } as const;
const BAR = { width: 192 } as const;
const CARD_BUTTON = { marginTop: 12 } as const;

export interface WorkflowEditorContext {
  id: string;
  body: WorkflowBody;
  /** No change can be sent: one is on its way, the workspace only reads, or a function is off. */
  locked: boolean;
  /** Saves the whole body to the draft; false when it was refused. */
  save(body: WorkflowBody): Promise<boolean>;
}

const Context = createContext<WorkflowEditorContext | null>(null);

/** For a form drawn by itself (its tests). */
export const WorkflowEditorProvider = Context.Provider;

/** The workflow that is open, for the cards, the tree and their forms. */
export function useWorkflowEditor(): WorkflowEditorContext {
  const value = useContext(Context);
  if (!value) throw new Error('useWorkflowEditor must be used inside WorkflowEditor');
  return value;
}

export interface WorkflowEditorProps {
  row: WorkflowListRow;
  body: WorkflowBody;
  lookups: FormLookups;
  /** The workspace only reads, or a change is on its way. */
  locked: boolean;
  onBack(): void;
  /** Asks, then removes the workflow. */
  onRemove(): void;
}

export function WorkflowEditor({ row, body, lookups, ...props }: WorkflowEditorProps) {
  const { t, i18n } = useTranslation('workflowEditor');
  const { store } = useBuilder();
  const check = useWorkflowCheck(row.id, body);
  const offId = useId();
  const switchId = useId();
  const [editing, setEditing] = useState<'name' | 'trigger' | 'rights' | null>(null);
  const [said, setSaid] = useState('');
  /** The last change was one of the tree, which says a refusal at its place. */
  const [byTree, setByTree] = useState(false);
  // The fields that what starts it watches, and those a condition is said with.
  const { trigger } = body;
  const names =
    (trigger.kind === 'record' && (trigger.fields?.length ?? 0) > 0) ||
    body.steps.some((s) => s.type === 'condition');
  const type = 'typeId' in trigger ? trigger.typeId : undefined;
  const told = useToldLookups(lookups, names && type ? [type] : []);
  const heading = useRef<HTMLHeadingElement>(null);
  const off = check.features.length > 0;
  const locked = props.locked || off;
  const name = text(body.name, i18n.language) || t('list.unnamed');

  // Opening the page puts the focus on its name.
  useEffect(() => heading.current?.focus(), []);

  async function save(next: WorkflowBody, tree = false): Promise<boolean> {
    // Before the answer: the note must not be read out above the page first.
    setByTree(tree);
    const ok = await store.applyOps(workflowUpdateOps(row.id, next));
    if (ok) setByTree(false);
    return ok;
  }

  async function toggle(enabled: boolean) {
    if (locked) return;
    setSaid('');
    if (await save({ ...body, enabled })) {
      setSaid(t(enabled ? 'list.turnedOn' : 'list.turnedOff', { name }));
    }
  }

  async function removeSteps(next: WorkflowBody) {
    setSaid('');
    if (await save(next)) {
      setSaid(t('editor.featureOff.removed'));
      heading.current?.focus();
    }
  }

  const description = text(body.description, i18n.language);
  const offText = off ? t('editor.featureOff.text') : undefined;
  const edit = (what: 'name' | 'trigger' | 'rights') => {
    if (!locked) setEditing(what);
  };
  const editProps = { locked, describedBy: off ? offId : undefined };
  return (
    <Context.Provider value={{ id: row.id, body, locked, save: (next) => save(next) }}>
      <WorkflowCheckProvider value={check}>
        <div
          data-slot="workflow-page"
          data-workflow-key={row.key}
          className="flex min-w-0 flex-col gap-4"
        >
          {byTree ? null : <RefusedNote />}
          <div>
            <Button type="button" variant="link" className="h-auto p-0" onClick={props.onBack}>
              {t('editor.back')}
            </Button>
          </div>
          <div className="flex flex-wrap items-start gap-3">
            <div className="me-auto min-w-0 break-words">
              <h2
                ref={heading}
                tabIndex={-1}
                className="m-0 text-2xl font-bold tracking-tight outline-none"
              >
                {name}
              </h2>
              {description ? (
                <p data-slot="workflow-description" className="m-0 text-sm text-muted-foreground">
                  {description}
                </p>
              ) : null}
            </div>
            <span className="flex items-center gap-2 py-1.5 text-sm font-semibold">
              <Switch
                id={switchId}
                checked={body.enabled}
                aria-disabled={locked || undefined}
                aria-describedby={off ? offId : undefined}
                onCheckedChange={(v) => void toggle(v)}
              />
              <label htmlFor={switchId}>{t('list.on')}</label>
            </span>
            <Button
              type="button"
              variant="outline"
              data-slot="workflow-edit-name"
              aria-disabled={locked || undefined}
              aria-describedby={off ? offId : undefined}
              onClick={() => edit('name')}
            >
              {t('editor.editName')}
            </Button>
          </div>
          <p role="status" className="sr-only">
            {said}
          </p>
          {off ? (
            <FeatureOff
              id={offId}
              body={body}
              off={check.features}
              locked={props.locked}
              onRemoveSteps={(next) => void removeSteps(next)}
              onRemoveWorkflow={props.onRemove}
            />
          ) : null}
          <HiddenNotice body={body} />
          <Problems
            check={check}
            body={body}
            onRetry={() => {
              // The button goes with the message.
              heading.current?.focus();
              check.retry();
            }}
          />
          <div className="grid min-w-0 gap-4" style={CARDS}>
            <StartsCard
              words={triggerWords(t, row.trigger, told, i18n.language)}
              onEdit={() => edit('trigger')}
              {...editProps}
            />
            <RightsCard body={body} onEdit={() => edit('rights')} {...editProps} />
          </div>
          <StepTree
            lookups={lookups}
            told={told}
            offId={off ? offId : undefined}
            saysRefusal={byTree}
            onSave={(next) => save(next, true)}
          />
          {editing === 'name' ? (
            <NameDrawer lookups={lookups} onClose={() => setEditing(null)} />
          ) : null}
          {editing === 'trigger' ? (
            <TriggerDrawer lookups={lookups} offText={offText} onClose={() => setEditing(null)} />
          ) : null}
          {editing === 'rights' ? (
            <RightsDrawer
              id={row.id}
              body={body}
              locked={locked}
              offText={offText}
              save={save}
              onClose={() => setEditing(null)}
            />
          ) : null}
        </div>
      </WorkflowCheckProvider>
    </Context.Provider>
  );
}

function Card({ slot, title, children }: { slot: string; title: string; children: ReactNode }) {
  return (
    <section data-slot={slot} className="min-w-0 rounded-xl border bg-card p-6 break-words">
      <h3 className="m-0 mb-2 text-base font-bold">{title}</h3>
      {children}
    </section>
  );
}

interface CardEdit {
  locked: boolean;
  describedBy: string | undefined;
  onEdit(): void;
}

/** The button of a card that opens its form; the focus comes back to it. */
function EditButton({
  slot,
  label,
  locked,
  describedBy,
  onEdit,
}: CardEdit & {
  slot: string;
  label: string;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      data-slot={slot}
      aria-disabled={locked || undefined}
      aria-describedby={describedBy}
      onClick={onEdit}
    >
      {label}
    </Button>
  );
}

/** What starts it, in words, and the way to its form. */
function StartsCard({ words, ...edit }: CardEdit & { words: string }) {
  const { t } = useTranslation('workflowEditor');
  return (
    <Card slot="workflow-starts" title={t('list.starts')}>
      <p className="m-0 text-sm">{words}</p>
      <div style={CARD_BUTTON}>
        <EditButton slot="workflow-edit-trigger" label={t('trigger.edit')} {...edit} />
      </div>
    </Card>
  );
}

/** Whose rights it runs with, and the way to its form. */
function RightsCard({ body, ...edit }: CardEdit & { body: WorkflowBody }) {
  const { t, i18n } = useTranslation('workflowEditor');
  const { store, api } = useBuilder();
  const runAs = body.runAs;
  const role =
    runAs.kind === 'role'
      ? memberRolesOf(store.objects).find((r) => r.id === runAs.roleId)
      : undefined;
  const who =
    runAs.kind === 'role'
      ? (role && text(role.body.name, i18n.language)) || t('editor.rights.unknownRole')
      : t('editor.rights.starter');
  return (
    <Card slot="workflow-rights" title={t('editor.rights.title')}>
      <p className="m-0 text-sm font-semibold">{who}</p>
      <p className="m-0 text-sm">
        {t(runAs.kind === 'role' ? 'editor.rights.asRole' : 'editor.rights.asStarter')}
      </p>
      {/* Staff publish without that check, so it is not said to them. */}
      {api.workflows ? (
        <p className="m-0 text-sm text-muted-foreground">{t('editor.rights.publish')}</p>
      ) : null}
      <div style={CARD_BUTTON}>
        <EditButton slot="workflow-edit-rights" label={t('runAs.edit')} {...edit} />
      </div>
    </Card>
  );
}

/** A list of problems in words. */
function IssueList({
  issues,
  body,
  stepNumber,
}: {
  issues: readonly WorkflowIssue[];
  body: WorkflowBody;
  stepNumber?: number;
}) {
  const { t } = useTranslation('workflowEditor');
  return issues.map((issue) => {
    const words = problemText(t, body, issue);
    return (
      <li key={`${issue.path} ${issue.code} ${issue.from ?? ''}`} data-code={issue.code}>
        {stepNumber === undefined
          ? words
          : t('editor.stepProblem', { number: stepNumber, problem: words })}
      </li>
    );
  });
}

/** The problems that belong to no step, and how the check stands. */
function Problems({
  check,
  body,
  onRetry,
}: {
  check: WorkflowCheck;
  body: WorkflowBody;
  onRetry(): void;
}) {
  const { t } = useTranslation('workflowEditor');
  const { workflow, trigger, steps } = check.places;
  const own = [...workflow, ...trigger];
  if (check.state === 'failed') {
    return (
      <Alert variant="destructive" data-slot="check-failed">
        <AlertDescription>
          <p className="m-0">{t('editor.check.failed')}</p>
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            {t('editor.check.again')}
          </Button>
        </AlertDescription>
      </Alert>
    );
  }
  if (check.state === 'checking' && own.length === 0 && steps.size === 0) {
    return (
      <div data-slot="check-checking" role="status">
        <span className="sr-only">{t('editor.check.checking')}</span>
        <Skeleton className="h-5" style={BAR} />
      </div>
    );
  }
  if (own.length === 0) {
    // Without a step it cannot be published, which the check does not say: nothing is praised.
    return steps.size === 0 && body.steps.length > 0 ? (
      <p data-slot="check-none" className="m-0 text-sm text-muted-foreground">
        {t('editor.check.none')}
      </p>
    ) : null;
  }
  return (
    <Alert variant="destructive" data-slot="workflow-issues">
      <AlertTitle>{t('list.problems')}</AlertTitle>
      <AlertDescription>
        <ul className="m-0 list-disc" style={LIST}>
          <IssueList issues={own} body={body} />
        </ul>
      </AlertDescription>
    </Alert>
  );
}

/** Name and description, on a copy. */
function NameDrawer({ lookups, onClose }: { lookups: FormLookups; onClose(): void }) {
  const { t } = useTranslation('workflowEditor');
  const { body, locked, save } = useWorkflowEditor();
  // The check may say so only after the drawer was opened.
  const off = useCheck().features.length > 0;
  const [name, setName] = useState<Record<string, string>>(() => ({ ...body.name }));
  const [description, setDescription] = useState<Record<string, string>>(() => ({
    ...body.description,
  }));
  const written = Object.fromEntries(Object.entries(description).filter(([, v]) => v !== ''));
  const { description: _old, ...rest } = body;
  const next: WorkflowBody = {
    ...rest,
    name,
    ...(Object.keys(written).length > 0 ? { description: written } : {}),
  };
  const nameOk = workflowNameOk(name);
  const parsed = workflowBodySchema.safeParse(next);
  const descriptionOk =
    parsed.success || !parsed.error.issues.some((i) => i.path[0] === 'description');
  const dirty = !sameTexts(name, body.name) || !sameTexts(written, body.description ?? {});
  return (
    <EditorDrawer
      open
      title={t('editor.editName')}
      dirty={dirty}
      canSave={nameOk && parsed.success && !locked}
      cannotSaveReason={
        !nameOk || !descriptionOk
          ? t('editor.cannotSave')
          : off
            ? t('editor.featureOff.text')
            : undefined
      }
      onSave={() => save(next)}
      onClose={onClose}
    >
      <FormLookupsProvider lookups={lookups}>
        <LocalizedTextEditor
          label={t('new.name')}
          value={name}
          onChange={setName}
          errors={nameOk ? [] : [t('new.problem.name')]}
        />
        <LocalizedTextEditor
          label={t('editor.description')}
          value={description}
          onChange={setDescription}
          errors={descriptionOk ? [] : [t('editor.descriptionProblem')]}
        />
      </FormLookupsProvider>
    </EditorDrawer>
  );
}

const sameTexts = (a: Record<string, string>, b: Record<string, string>) =>
  Object.keys(a).length === Object.keys(b).length &&
  Object.entries(a).every(([k, v]) => b[k] === v);
