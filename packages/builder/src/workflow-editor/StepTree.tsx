// The steps of a workflow as nested lists with headed lanes. Which steps there are, where one may
// go and what a removal takes away is the model's (`@erp/workflow/editor`); this draws it.
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@erp/ui';
import { type Step, WORKFLOW_LIMITS, type WorkflowBody, workflowFeatureUnits } from '@erp/workflow';
import {
  type WorkflowTreeLane,
  type WorkflowTreePosition,
  type WorkflowTreeRefusal,
  workflowStepTypesOffered,
  workflowTreeInsert,
  workflowTreeLanes,
  workflowTreeMove,
  workflowTreeRemoval,
  workflowTreeRemove,
} from '@erp/workflow/editor';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useBuilder } from '../context.tsx';
import type { FormLookups } from '../forms/index.ts';
import { AddStep, AskStep, type StepAnswer, TARGET, useFreshStep } from './AddStep.tsx';
import { problemText } from './issue-text.ts';
import { RefusedNote } from './RefusedNote.tsx';
import { type CardActions, StepCard } from './StepCard.tsx';
import { StepDrawer } from './StepDrawer.tsx';
import { type StepLookups, stepIdsOf, stepLabels, stepName, stepWords } from './step-words.ts';
import { useCheck } from './use-workflow-check.ts';
import { useWorkflowEditor } from './WorkflowEditor.tsx';

/** From this level of lanes on, a deeper lane is not set further in. */
const DEEPEST_INDENT = 3;
/** 24 px where there is room, 12 px on a phone, with a line at the start. */
const INDENT = {
  paddingInlineStart: 'clamp(12px, 3vw, 24px)',
  borderInlineStart: '2px solid var(--border)',
} as const;
const ISSUES = { paddingInlineStart: 16 } as const;

/** A place that "Add step" was chosen at, waiting for what the type needs. */
interface Asking {
  type: Step['type'];
  at: WorkflowTreePosition;
  opener: HTMLElement;
}

export interface StepTreeProps {
  lookups: FormLookups;
  /** The lookups with the names the cards may tell. */
  told: FormLookups;
  offId: string | undefined;
  /** A refusal is of a change of the tree: said here and nowhere else. */
  saysRefusal: boolean;
  /** Saves a change of the tree; false when it was refused. */
  onSave(body: WorkflowBody): Promise<boolean>;
}

export function StepTree({ lookups, told, offId, saysRefusal, onSave }: StepTreeProps) {
  const { t, i18n } = useTranslation('workflowEditor');
  const { store, features } = useBuilder();
  const { body, locked } = useWorkflowEditor();
  const check = useCheck();
  const freshStep = useFreshStep(body);
  const base = useId();
  const lang = i18n.language;

  const [said, setSaid] = useState('');
  const [asking, setAsking] = useState<Asking | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  /** Where the focus goes once the tree shows the saved body; `''` is the heading. */
  const [after, setAfter] = useState<{ focus: string; open?: boolean } | null>(null);
  const cards = useRef(new Map<string, HTMLButtonElement>());
  const heading = useRef<HTMLHeadingElement>(null);
  const beforeRemove = useRef<HTMLElement | null>(null);

  const top = useMemo(() => workflowTreeLanes(body), [body]);
  const stepLookups = useMemo(
    (): StepLookups => ({
      ...told,
      fieldKeys: new Map(store.objects.flatMap((o) => (o.kind === 'field' ? [[o.id, o.key]] : []))),
    }),
    [told, store.objects],
  );
  const byId = new Map(body.steps.map((s) => [s.id, s]));
  const drawn = stepIdsOf(top);
  const nameOf = (step: Step) => stepName(t as never, step, lang);
  const labels = stepLabels(t as never, body, lang);
  const labelOf = (id: string) => labels.get(id) ?? '';

  useEffect(() => {
    if (!after) return;
    const target = after.focus === '' ? heading.current : cards.current.get(after.focus);
    if (!target) return;
    target.focus();
    if (after.open) setEditing(after.focus);
    setAfter(null);
  }, [after, body]);

  // The step of the open drawer was removed by somebody else: the drawer goes with it.
  const gone = editing !== null && !byId.has(editing);
  useEffect(() => {
    if (!gone) return;
    setEditing(null);
    setSaid(t('tree.refused.unknown_step'));
    heading.current?.focus();
  }, [gone, t]);

  /** Said again when it was said before. */
  function say(words: string) {
    setSaid((now) => (now === words ? `${words}\u00a0` : words));
  }
  const refusal = (reason: WorkflowTreeRefusal, steps?: readonly string[]) =>
    t(`tree.refused.${reason}`, {
      steps: new Intl.ListFormat(lang).format((steps ?? []).map(labelOf)),
    });
  const lockedText = () => t(offId ? 'editor.featureOff.text' : 'tree.locked');

  /** Saves; says what happened only when it was taken. */
  async function commit(next: WorkflowBody, words: string): Promise<boolean> {
    say('');
    const ok = await onSave(next);
    if (ok) say(words);
    return ok;
  }

  async function insert(at: WorkflowTreePosition, step: Step) {
    const result = workflowTreeInsert(body, at, step);
    if (!result.ok) {
      say(refusal(result.reason, result.steps));
      return;
    }
    if (await commit(result.body, t('tree.said.added', { name: nameOf(step) }))) {
      setAfter({ focus: step.id, open: true });
    }
  }

  /** The lock may come while a menu or a dialog is open: what was chosen there is answered. */
  function refusedByLock(): boolean {
    if (locked) say(lockedText());
    return locked;
  }

  function pick(at: WorkflowTreePosition, type: Step['type'], opener: HTMLElement) {
    if (refusedByLock()) return;
    const step = freshStep(type);
    if (step) void insert(at, step);
    else setAsking({ type, at, opener });
  }

  /** Closes the question; the focus is back at its opener before anything else happens. */
  function closeAsking(then?: () => void) {
    if (!asking) return;
    const { opener } = asking;
    setAsking(null);
    // After the dialog gave up its hold on the focus.
    setTimeout(() => {
      opener.focus();
      then?.();
    });
  }

  function answer(given: StepAnswer) {
    if (!asking) return;
    const { type, at } = asking;
    closeAsking(() => {
      if (refusedByLock()) return;
      const step = freshStep(type, given);
      if (step) void insert(at, step);
      else say(refusal('invalid_step'));
    });
  }

  async function move(id: string, direction: 'up' | 'down') {
    if (refusedByLock()) return;
    const result = workflowTreeMove(body, id, direction);
    if (!result.ok) {
      say(refusal(result.reason, result.steps));
      return;
    }
    const name = labelOf(id);
    const words = t(direction === 'up' ? 'tree.said.movedUp' : 'tree.said.movedDown', { name });
    if (await commit(result.body, words)) setAfter({ focus: id });
  }

  /** The card before `id` in its lane, else the step its lane hangs on; `''` at the very top. */
  function before(lane: WorkflowTreeLane, id: string): string | undefined {
    const index = lane.cards.findIndex((c) => c.id === id);
    if (index >= 0) return index > 0 ? (lane.cards[index - 1]?.id ?? '') : (lane.owner ?? '');
    for (const card of lane.cards) {
      for (const sub of card.lanes) {
        const found = before(sub, id);
        if (found !== undefined) return found;
      }
    }
    return undefined;
  }

  async function remove(id: string) {
    // The dialog gives the focus back to the card, where it stays if nothing is removed.
    setRemoving(null);
    if (refusedByLock()) return;
    const result = workflowTreeRemove(body, id);
    if (!result.ok) {
      say(refusal(result.reason, result.steps));
      return;
    }
    const focus = before(top, id) ?? '';
    const words = t('tree.said.removed', { name: labelOf(id), count: result.removed.length });
    if (await commit(result.body, words)) setAfter({ focus });
  }

  function actions(id: string): CardActions {
    const why = (result: ReturnType<typeof workflowTreeMove | typeof workflowTreeRemoval>) => {
      if (locked) return lockedText();
      return result.ok ? undefined : refusal(result.reason, result.steps);
    };
    return {
      edit: { run: () => setEditing(id), refused: locked ? lockedText() : undefined },
      up: { run: () => void move(id, 'up'), refused: why(workflowTreeMove(body, id, 'up')) },
      down: { run: () => void move(id, 'down'), refused: why(workflowTreeMove(body, id, 'down')) },
      remove: {
        run: () => {
          beforeRemove.current = cards.current.get(id) ?? null;
          setRemoving(id);
        },
        refused: why(workflowTreeRemoval(body, id)),
      },
    };
  }

  const full = body.steps.length >= WORKFLOW_LIMITS.steps;
  const fullId = `${base}-full`;
  const offered = workflowStepTypesOffered(features);

  const isOff = (step: Step) =>
    workflowFeatureUnits({ steps: [step] }).some((k) => check.features.includes(k)) ||
    (features.length > 0 && !offered.includes(step.type));

  function addAt(at: WorkflowTreePosition, label: string) {
    return (
      <AddStep
        label={label}
        features={features}
        locked={locked}
        full={full}
        describedBy={locked ? offId : full ? fullId : undefined}
        onRefused={() => say(locked ? lockedText() : refusal('too_many_steps'))}
        onPick={(type, opener) => pick(at, type, opener)}
      />
    );
  }

  /** The name of the place before `index`, for a screen reader. */
  function placeName(lane: WorkflowTreeLane, index: number): string {
    const previous = index > 0 ? lane.cards[index - 1]?.id : (lane.owner ?? undefined);
    if (previous === undefined) return t('tree.place.start');
    const after = t('tree.place.after', { name: labelOf(previous) });
    return lane.member === 'start'
      ? after
      : t('tree.place.inLane', { place: after, lane: t(`tree.lane.${lane.member}`) });
  }

  function drawLane(lane: WorkflowTreeLane, level: number, headingId: string) {
    const place = { owner: lane.owner, member: lane.member };
    return (
      <>
        {lane.cards.length === 0 ? null : (
          <ol
            data-slot="step-lane"
            data-lane={lane.member}
            aria-labelledby={headingId}
            className="m-0 flex min-w-0 list-none flex-col gap-2 p-0"
          >
            {lane.cards.map((card, index) => {
              const step = byId.get(card.id) as Step;
              const off = isOff(step);
              return (
                <li key={card.id} data-step={card.id} className="flex min-w-0 flex-col gap-2">
                  {addAt({ ...place, index }, placeName(lane, index))}
                  <StepCard
                    step={step}
                    name={nameOf(step)}
                    label={labelOf(card.id)}
                    words={stepWords(t, step, body, stepLookups, lang)}
                    issues={check.places.steps.get(card.id) ?? []}
                    body={body}
                    featureOff={off}
                    locked={locked}
                    describedBy={off ? offId : undefined}
                    buttonRef={(element) => {
                      if (element) cards.current.set(card.id, element);
                      else cards.current.delete(card.id);
                    }}
                    onOpen={() => {
                      if (locked) say(lockedText());
                      else setEditing(card.id);
                    }}
                    actions={() => actions(card.id)}
                    onRefused={say}
                  />
                  {card.lanes.length === 0 ? null : (
                    <>
                      <p data-slot="step-closed" className="m-0 text-sm text-muted-foreground">
                        {t('tree.closed', { name: nameOf(step) })}
                      </p>
                      {card.lanes.map((sub) => {
                        const id = `${base}-${card.id}-${sub.member}`;
                        return (
                          <div
                            key={sub.member}
                            data-slot="step-branch"
                            data-lane={sub.member}
                            data-level={level + 1}
                            className="flex min-w-0 flex-col gap-2"
                            style={level <= DEEPEST_INDENT - 1 ? INDENT : undefined}
                          >
                            <h4 id={id} className="m-0 text-sm font-bold">
                              {t(`tree.lane.${sub.member}`)}
                              <span className="sr-only">
                                {' '}
                                {t('tree.under', { name: labelOf(card.id) })}
                              </span>
                            </h4>
                            {drawLane(sub, level + 1, id)}
                          </div>
                        );
                      })}
                    </>
                  )}
                </li>
              );
            })}
          </ol>
        )}
        {lane.open
          ? addAt({ ...place, index: lane.cards.length }, placeName(lane, lane.cards.length))
          : null}
      </>
    );
  }

  const headingId = `${base}-steps`;
  // A step the tree does not reach has no card: its problems are still said.
  const hidden = body.steps.flatMap((step, index) =>
    drawn.includes(step.id)
      ? []
      : (check.places.steps.get(step.id) ?? []).map((issue) => ({ issue, number: index + 1 })),
  );
  const removal = removing === null ? null : workflowTreeRemoval(body, removing);
  const edited = editing === null ? undefined : byId.get(editing);
  return (
    <section
      data-slot="workflow-tree"
      className="flex min-w-0 flex-col gap-2 rounded-xl border bg-card p-6 break-words"
    >
      <h3 ref={heading} id={headingId} tabIndex={-1} className="m-0 text-base font-bold">
        {t('list.steps')}
      </h3>
      <p className="m-0 text-sm">{t('list.stepCount', { count: body.steps.length })}</p>
      {body.steps.length === 0 ? (
        <p data-slot="workflow-no-steps" className="m-0 text-sm text-muted-foreground">
          {t('editor.noSteps')}
        </p>
      ) : null}
      {full ? (
        <p id={fullId} data-slot="tree-full" className="m-0 text-sm text-muted-foreground">
          {t('tree.refused.too_many_steps')}
        </p>
      ) : null}
      {saysRefusal ? <RefusedNote /> : null}
      <p role="status" data-slot="tree-status" className="m-0 text-sm text-muted-foreground">
        {said}
      </p>
      {drawLane(top, 1, headingId)}
      {hidden.length === 0 ? null : (
        <ul className="m-0 list-disc text-sm text-destructive" style={ISSUES}>
          {hidden.map(({ issue, number }) => (
            <li key={`${issue.path} ${issue.code} ${issue.from ?? ''}`} data-code={issue.code}>
              {t('editor.stepProblem', {
                number,
                problem: problemText(t, body, issue),
              })}
            </li>
          ))}
        </ul>
      )}
      {asking ? (
        <AskStep
          type={asking.type}
          recordTypes={lookups.recordTypes}
          onAdd={answer}
          onClose={() => closeAsking()}
        />
      ) : null}
      {removing !== null && removal?.ok ? (
        <Dialog open onOpenChange={(next) => !next && setRemoving(null)}>
          <DialogContent
            closeLabel={t('editor.close')}
            data-slot="step-remove"
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              // With the card gone, the tree has put the focus elsewhere.
              if (beforeRemove.current?.isConnected) beforeRemove.current.focus();
              beforeRemove.current = null;
            }}
          >
            <DialogHeader>
              <DialogTitle>{t('tree.removeTitle', { name: labelOf(removing) })}</DialogTitle>
              <DialogDescription>
                {t('tree.removeText', { count: removal.removed.length })}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                style={TARGET}
                onClick={() => setRemoving(null)}
              >
                {t('editor.cancel')}
              </Button>
              <Button
                type="button"
                variant="destructive"
                data-slot="step-remove-confirm"
                style={TARGET}
                onClick={() => void remove(removing)}
              >
                {t('tree.remove')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
      {edited ? (
        <StepDrawer
          key={edited.id}
          stepId={edited.id}
          title={labelOf(edited.id) || nameOf(edited)}
          lookups={lookups}
          offText={offId ? t('editor.featureOff.text') : undefined}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </section>
  );
}
