// What a run and its steps say in words (autobuild/archive/TUI04/steps/TUI04S14.md): who started it, why it
// stopped and what a step did. The server gives identifiers, a branch and a status only
// (`reducedOutput`): no value of a record or of an outside system, and nothing for a member it does
// not know. A person or a record it leaves out is left out here without a word.
import { useTranslation } from '@erp/i18n';
import { useQuery } from '@tanstack/react-query';
import { type api, meQuery, queryClient } from '../../api';
import { usePersonName } from './parts';

export type Run = Awaited<ReturnType<typeof api.workflows.runGet>>['run'];
export type Step = Awaited<ReturnType<typeof api.workflows.runGet>>['steps'][number];
export type RunStatus = Run['status'];

/** The statuses of a run, in the order of the filter. */
export const RUN_STATUS_FILTER: readonly RunStatus[] = [
  'running',
  'waiting',
  'paused',
  'done',
  'failed',
  'cancelled',
];

/** A run that goes on: it may change by itself, and it can be cancelled. */
export const isOpen = (status: RunStatus): boolean =>
  status === 'running' || status === 'waiting' || status === 'paused';

const STEP_TYPES = [
  'condition',
  'createRecord',
  'updateRecord',
  'email',
  'notify',
  'approval',
  'wait',
  'callConnector',
  'ai',
] as const;

/** One line about what a step did: a key of a catalog namespace and its values. */
export interface Words {
  key: string;
  values?: Record<string, string | number>;
}

const words = (key: string, values?: Words['values']): Words => ({
  key: `workflows:runs.output.${key}`,
  ...(values ? { values } : {}),
});

/**
 * What a step did, from its type, status and reduced output; empty when it says nothing. The keys
 * of the catalog carry their namespace. A member that is not known is left out.
 */
export function stepWords({ type, status, output }: Pick<Step, 'type' | 'status' | 'output'>) {
  const out: Words[] = [];
  const done = status === 'done';
  switch (type) {
    case 'condition':
      if (output.branch === 'then' || output.branch === 'else') {
        out.push(words(`branch.${output.branch}`));
      }
      break;
    case 'approval':
      if (output.reason === 'no_approvers') {
        out.push(words('nobodyLeft'));
      } else if (output.decision === 'approved' || output.decision === 'rejected') {
        out.push(words(`decision.${output.decision}`));
      } else if (typeof output.approvalId === 'string') {
        // Only who was asked can open an approval: no link to it.
        out.push(words('asked'));
      }
      break;
    case 'createRecord':
    case 'updateRecord':
      if (output.skipped === true) out.push(words('recordLeft'));
      else if (done) out.push(words('recordWritten'));
      break;
    case 'email':
      if (output.email === 'sent') out.push(words('emailSent'));
      else if (output.email === 'none') out.push(words('emailNobody'));
      else if (output.email === 'unconfirmed') out.push(words('emailUnconfirmed'));
      // The status of a refused address, also when the others got it.
      else if (typeof output.email === 'string') out.push(words('emailNotSent'));
      break;
    case 'callConnector':
      if (typeof output.status === 'number') out.push(words('http', { status: output.status }));
      break;
    case 'wait':
      // Only a wait that had nothing to wait for says so; one that its time woke has no output.
      if (output.waited === false) out.push(words('notWaited'));
      else if (done) out.push(words('waited'));
      break;
    case 'ai':
      if (done) out.push(words('ai'));
      break;
  }
  return out;
}

/** The name of a step: its own, else what its type is called, else its id. */
export function StepName({ step }: { step: Pick<Step, 'name' | 'type' | 'stepId'> }) {
  const { t } = useTranslation(['workflowEditor']);
  if (step.name) return step.name;
  const type = STEP_TYPES.find((known) => known === step.type);
  return type ? t(`workflowEditor:steps.${type}.name`) : step.stepId;
}

/** Why something stopped, in words; a code we do not know keeps its code in small type. */
export function ErrorWords({ code }: { code: string }) {
  const { t, i18n } = useTranslation('workflows');
  const known = i18n.exists(`workflows:errors.${code}`);
  return (
    <span data-error={code} className="text-destructive">
      {known ? (
        t(`errors.${code}`)
      ) : (
        <>
          {t('runs.unknownError')} <small>{code}</small>
        </>
      )}
    </span>
  );
}

/** What set the run off, and the person when the server names one. */
export function StartedBy({ run }: { run: Pick<Run, 'triggerKind' | 'startedBy'> }) {
  const { t } = useTranslation('workflows');
  // The page has read who is signed in before it draws a run.
  const me = useQuery({ ...meQuery(), refetchOnMount: false }, queryClient).data?.user;
  const nameOf = usePersonName(me);
  const trigger = t(`settings.trigger.${run.triggerKind}`);
  if (run.startedBy === null) return <span data-slot="started-by">{trigger}</span>;
  return (
    <span data-slot="started-by">
      {trigger} · <bdi>{nameOf(run.startedBy)}</bdi>
    </span>
  );
}
