// A refused publish or rollback, said per workflow: its name, what is wrong, the rights that are
// missing and the way to its page. What concerns other objects is not said here. A record type or a
// field is named only to who may see it (`useShown`): to anybody else, and until that is known, it is
// "something you may not see" (docs/DECISIONS.md, TUI04S17).
import { text, useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, Button } from '@erp/ui';
import { type ReactNode, useEffect, useRef } from 'react';
import { useBuilder } from '../context.tsx';
import { useShown } from '../formulas/shown.ts';
import { lookupsOf } from '../page-editor/lookups.ts';
import type { DraftIssue } from '../source.ts';
import type { WorkflowMissingRight, WorkflowRefusal } from './issues.ts';
import { workflowObjectsOf } from './list.ts';
import { partRefusal, placeWords, type RightLookups, rightWords } from './right-words.ts';
import { stepLabels } from './step-words.ts';

/** The refusals already announced: a section that is drawn again does not take the focus. */
const announced = new WeakSet<readonly DraftIssue[]>();

/** A number for each refusal, the same however often it is drawn. */
const numbers = new WeakMap<readonly DraftIssue[], number>();
let given = 0;
function numberOf(refused: readonly DraftIssue[]): number {
  const number = numbers.get(refused) ?? ++given;
  numbers.set(refused, number);
  return number;
}

const LIST = { paddingInlineStart: 16 } as const;

/** The record types the rights name, by themselves or by a field alone. */
function typesNamed(rights: readonly WorkflowMissingRight[], lookups: RightLookups): string[] {
  const ids = rights.flatMap((right) =>
    'typeId' in right
      ? [right.typeId]
      : right.kind === 'writeField'
        ? lookups.recordTypes.flatMap((type) =>
            type.fields.some((field) => field.id === right.field) ? [type.id] : [],
          )
        : [],
  );
  // One the draft does not have has no name to say.
  return [...new Set(ids)]
    .filter((id) => lookups.recordTypes.some((type) => type.id === id))
    .sort();
}

/**
 * Hands `children` the `lookups` with only the record types and fields whose names this person may
 * be told. It asks the server which, so it is drawn only for a refusal that names a record type:
 * `PublishRefusal` stands in every section, where nothing may be asked. Its `key` is the refusal: what
 * the person was allowed to see at an earlier one is no answer for this one.
 */
function Nameable({
  types: named,
  lookups,
  children,
}: {
  types: readonly string[];
  lookups: RightLookups;
  children: (lookups: RightLookups) => ReactNode;
}) {
  const { types } = useShown('', false, named);
  const seen = new Map(types?.map((type) => [type.id, new Set(type.fields.map((f) => f.id))]));
  return children({
    ...lookups,
    recordTypes: lookups.recordTypes.flatMap((type) => {
      const fields = seen.get(type.id);
      return fields ? [{ ...type, fields: type.fields.filter((f) => fields.has(f.id)) }] : [];
    }),
  });
}

export function PublishRefusal({ refused }: { refused: readonly DraftIssue[] }) {
  const { t, i18n } = useTranslation('workflowEditor');
  const { store } = useBuilder();
  const heading = useRef<HTMLHeadingElement>(null);
  const { workflows, tooManyActive } = partRefusal(refused, store.objects);
  const drawn = workflows.length > 0 || tooManyActive;

  useEffect(() => {
    if (!drawn || announced.has(refused)) return;
    announced.add(refused);
    heading.current?.focus();
  }, [drawn, refused]);

  if (!drawn) return null;
  const lang = i18n.language;
  const lookups = lookupsOf(store.objects);
  const named = typesNamed(
    workflows.flatMap((refusal) => refusal.missing),
    lookups,
  );
  const byId = new Map<string, WorkflowRefusal[]>();
  for (const refusal of workflows) {
    byId.set(refusal.workflowId, [...(byId.get(refusal.workflowId) ?? []), refusal]);
  }
  const cards = workflowObjectsOf(store.objects).filter((w) => byId.has(w.id));

  const drawCards = (nameable: RightLookups) =>
    cards.map((workflow) => {
      const name = text(workflow.body.name, lang) || t('list.unnamed');
      const own: RightLookups = { ...nameable, steps: stepLabels(t, workflow.body, lang) };
      return (
        <section
          key={workflow.id}
          data-slot="refused-workflow"
          aria-label={name}
          className="min-w-0 rounded-xl border bg-card p-4"
        >
          <h3 className="m-0 text-base font-bold">{name}</h3>
          {(byId.get(workflow.id) as WorkflowRefusal[]).map((refusal) => (
            <Problem key={refusal.code} refusal={refusal} lookups={own} />
          ))}
          <OpenWorkflowButton id={workflow.id} name={name} />
        </section>
      );
    });

  return (
    <Alert variant="destructive" data-slot="publish-refusal">
      <AlertDescription className="min-w-0 justify-items-stretch gap-3 break-words">
        <h2 ref={heading} tabIndex={-1} className="m-0 text-base font-bold">
          {t('refusal.title')}
        </h2>
        {tooManyActive ? (
          <p data-slot="refusal-too-many" className="m-0">
            {t('refusal.tooMany')}
          </p>
        ) : null}
        {named.length > 0 ? (
          <Nameable key={numberOf(refused)} types={named} lookups={lookups}>
            {drawCards}
          </Nameable>
        ) : (
          drawCards(lookups)
        )}
      </AlertDescription>
    </Alert>
  );
}

/** The way to a workflow's page, for who may edit workflows. */
export function OpenWorkflowButton({ id, name }: { id: string; name: string }) {
  const { t } = useTranslation('workflowEditor');
  const { store, features, openWorkflowId, openWorkflow, locked = false } = useBuilder();
  const may =
    store.state?.grants['config.edit.workflows'] === true && features.includes('workflows.core');
  if (!may) return null;
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="mt-2"
      disabled={locked}
      onClick={() => {
        // A page that is open already is not drawn again, so it takes the focus here.
        if (openWorkflowId === id) {
          document.querySelector<HTMLElement>('[data-slot="workflow-page"] h2')?.focus();
        }
        openWorkflow(id);
      }}
    >
      {t('refusal.open')}
      <span className="sr-only"> {name}</span>
    </Button>
  );
}

function Problem({ refusal, lookups }: { refusal: WorkflowRefusal; lookups: RightLookups }) {
  const { t, i18n } = useTranslation('workflowEditor');
  const { code, missing, paths, unreadable } = refusal;
  const lang = i18n.language;
  const places = [...new Set(paths.map((path) => placeWords(t, path, lookups)))];
  // One entry each: two of them may read the same.
  const rights = [...new Set(missing.map((right) => rightWords(t, right, lookups, lang)))];
  const sentence =
    code === 'feature_off'
      ? t('refusal.featureOff')
      : code === 'run_as_exceeds' && rights.length === 0
        ? t('refusal.exceeds')
        : t(`refusal.${code}`);
  return (
    <div data-code={code}>
      <p className="m-0">{sentence}</p>
      {rights.length > 0 ? (
        <ul data-slot="missing-rights" className="m-0 list-disc" style={LIST}>
          {rights.map((words) => (
            <li key={words}>{words}</li>
          ))}
        </ul>
      ) : null}
      {places.length > 0 ? (
        <p data-slot="refusal-places" className="m-0">
          {t('refusal.where', {
            places: new Intl.ListFormat(lang, { type: 'conjunction' }).format(places),
          })}
        </p>
      ) : null}
      {unreadable ? <p className="m-0">{t('refusal.unreadable')}</p> : null}
    </div>
  );
}
