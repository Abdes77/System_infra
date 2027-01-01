// A workflow that needs a function that is off: the server refuses every change that leaves the
// need in place, so the page says which function it is and offers the two ways out.
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, AlertTitle, Button } from '@erp/ui';
import { type WorkflowBody, workflowFeatureUnits } from '@erp/workflow';
import { workflowTreeRemove } from '@erp/workflow/editor';

/** The functions that have words of their own, by feature key. */
const NAMES: Readonly<Record<string, string>> = {
  'workflows.schedule': 'schedule',
  'workflows.incoming': 'incoming',
  'workflows.approvals': 'approvals',
  'workflows.connectors': 'connectors',
  'workflows.ai': 'ai',
};

/** The title names the functions: it wraps, where the part would cut it after one line. */
const WHOLE = { display: 'block', overflow: 'visible' } as const;

const needs = (part: { trigger?: unknown; steps?: unknown[] }, off: readonly string[]) =>
  workflowFeatureUnits({ steps: [], ...part }).some((k) => off.includes(k));

export type FeatureRemoval =
  /** The trigger itself needs it: removing steps would not help. */
  | { kind: 'trigger' }
  /** Some step that needs it cannot be taken out (what it saves is used, or no tree). */
  | { kind: 'blocked' }
  | { kind: 'steps'; body: WorkflowBody; removed: number };

/** The body without every step that needs one of `off`, with what goes with those steps. */
export function featureRemoval(body: WorkflowBody, off: readonly string[]): FeatureRemoval {
  if (needs({ trigger: body.trigger }, off)) return { kind: 'trigger' };
  let next = body;
  for (;;) {
    const wanted = next.steps.filter((s) => needs({ steps: [s] }, off));
    if (wanted.length === 0) {
      return { kind: 'steps', body: next, removed: body.steps.length - next.steps.length };
    }
    // One that another needing step uses goes after that step: try each until one goes.
    let gone: WorkflowBody | undefined;
    for (const step of wanted) {
      const result = workflowTreeRemove(next, step.id);
      if (result.ok) {
        gone = result.body;
        break;
      }
    }
    if (!gone) return { kind: 'blocked' };
    next = gone;
  }
}

export interface FeatureOffProps {
  id: string;
  body: WorkflowBody;
  /** The feature keys the body needs that are off. */
  off: readonly string[];
  /** A change is on its way, or the workspace only reads. */
  locked: boolean;
  onRemoveSteps(body: WorkflowBody): void;
  onRemoveWorkflow(): void;
}

export function FeatureOff({ id, body, off, locked, ...props }: FeatureOffProps) {
  const { t, i18n } = useTranslation('workflowEditor');
  const names = new Intl.ListFormat(i18n.language).format(
    off.map((key) => t(`editor.function.${NAMES[key] ?? 'other'}`)),
  );
  const removal = featureRemoval(body, off);
  return (
    <Alert variant="destructive" data-slot="feature-off" id={id}>
      <AlertTitle style={WHOLE}>{t('editor.featureOff.title', { functions: names })}</AlertTitle>
      <AlertDescription>
        <p className="m-0">{t('editor.featureOff.text')}</p>
        {removal.kind === 'blocked' ? (
          <p className="m-0">{t('editor.featureOff.blocked')}</p>
        ) : null}
        {removal.kind === 'steps' ? (
          <p className="m-0">{t('editor.featureOff.goes', { count: removal.removed })}</p>
        ) : null}
        <div className="flex flex-wrap gap-2 pt-1">
          {removal.kind === 'steps' ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-slot="feature-off-steps"
              aria-disabled={locked || undefined}
              onClick={() => {
                if (!locked) props.onRemoveSteps(removal.body);
              }}
            >
              {t('editor.featureOff.removeSteps')}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="destructive"
            size="sm"
            data-slot="feature-off-workflow"
            aria-disabled={locked || undefined}
            onClick={() => {
              if (!locked) props.onRemoveWorkflow();
            }}
          >
            {t('editor.featureOff.removeWorkflow')}
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  );
}
