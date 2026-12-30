// One line of what a step does, for its card. Where no words fit, the stored formula itself.
import { text, type useTranslation } from '@erp/i18n';
import type { Recipients, Step, WorkflowBody } from '@erp/workflow';
import { type WorkflowTreeLane, workflowTreeLanes } from '@erp/workflow/editor';
import type { FormLookups } from '../forms/index.ts';

/** The `t` of `useTranslation`. */
type Translate = ReturnType<typeof useTranslation>['t'];

/** The pickers' lookups, with the key each field has in a formula. */
export interface StepLookups extends FormLookups {
  fieldKeys?: ReadonlyMap<string, string>;
}

export const STEP_WORDS_MAX = 80;

const K = 'workflowEditor:tree.words';

/**
 * A comparison of one field with one written text, as the formula language writes it (`=`, `<>`,
 * `""` for a quote inside the text): the only condition that has words.
 */
const COMPARISON = /^\s*([a-z_][a-z0-9_]*)\s*(<>|=)\s*"((?:[^"]|"")+)"\s*$/;

const cut = (words: string): string => {
  const all = [...words];
  return all.length > STEP_WORDS_MAX ? `${all.slice(0, STEP_WORDS_MAX - 1).join('')}…` : words;
};

/** The cards of every lane, in the order they are read. */
export function stepIdsOf(lane: WorkflowTreeLane): string[] {
  return lane.cards.flatMap((c) => [c.id, ...c.lanes.flatMap(stepIdsOf)]);
}

/** A step's own name, or its type's. */
export const stepName = (t: Translate, step: Step, lang: string): string =>
  text(step.name, lang).trim() || t(`workflowEditor:steps.${step.type}.name`);

/** What each drawn step is called; two cards of one name are told apart by a number. */
export function stepLabels(t: Translate, body: WorkflowBody, lang: string): Map<string, string> {
  const byId = new Map(body.steps.map((s) => [s.id, s]));
  const labels = new Map<string, string>();
  const seen = new Map<string, number>();
  for (const id of stepIdsOf(workflowTreeLanes(body))) {
    const name = stepName(t, byId.get(id) as Step, lang);
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    labels.set(id, n === 1 ? name : t('workflowEditor:tree.nth', { name, number: n }));
  }
  return labels;
}

export function stepWords(
  t: Translate,
  step: Step,
  body: WorkflowBody,
  lookups: StepLookups,
  lang = 'en',
): string {
  return cut(words(t, step, body, lookups, lang));
}

function words(
  t: Translate,
  step: Step,
  body: WorkflowBody,
  lookups: StepLookups,
  lang: string,
): string {
  const typeName = (id: string) =>
    text(lookups.recordTypes.find((r) => r.id === id)?.name, lang) || t(`${K}.unknownType`);
  const people = (to: Recipients) => {
    const parts: string[] = [];
    const persons = (to.users?.length ?? 0) + (to.userFields?.length ?? 0);
    if (persons > 0) parts.push(t(`${K}.people`, { count: persons }));
    if (to.roles?.length) parts.push(t(`${K}.roles`, { count: to.roles.length }));
    return new Intl.ListFormat(lang, { type: 'conjunction' }).format(parts);
  };
  const to = (who: string, key: 'to' | 'asks') =>
    who === '' ? t(`${K}.nobody`) : t(`${K}.${key}`, { who });

  switch (step.type) {
    case 'condition': {
      const formula = step.when.formula;
      if (formula.trim() === '') return t(`${K}.noCondition`);
      return comparisonWords(t, formula, body, lookups, lang) ?? formula;
    }
    case 'createRecord':
      return t(`${K}.create`, { type: typeName(step.typeId) });
    case 'updateRecord':
      if (step.target.kind === 'trigger') return t(`${K}.updateTrigger`);
      return step.target.kind === 'var'
        ? t(`${K}.updateVar`, { name: step.target.name })
        : t(`${K}.updateOther`, { type: typeName(step.target.typeId) });
    case 'email':
      return to(step.to.length === 0 ? '' : t(`${K}.people`, { count: step.to.length }), 'to');
    case 'notify':
      return to(people(step.to), 'to');
    case 'approval':
      return to(people(step.approvers), 'asks');
    case 'wait':
      if (step.until !== undefined) {
        return t(`${K}.waitUntil`, { formula: step.until.formula });
      }
      return t(`${K}.waitHours`, { count: step.hours ?? 0 });
    case 'callConnector':
      return t(`${K}.call`, { operation: step.operation });
    case 'ai':
      return t(`${K}.ai.${step.output.kind}`);
  }
}

function comparisonWords(
  t: Translate,
  formula: string,
  body: WorkflowBody,
  lookups: StepLookups,
  lang: string,
): string | undefined {
  const match = COMPARISON.exec(formula);
  const trigger = body.trigger;
  if (!match || !('typeId' in trigger) || trigger.typeId === undefined) return undefined;
  const [, key, operator, quoted = ''] = match;
  const field = lookups.recordTypes
    .find((r) => r.id === trigger.typeId)
    ?.fields.find((f) => lookups.fieldKeys?.get(f.id) === key);
  // The name of a field the person may not see is not told; the formula says what it says.
  if (!field || field.hidden) return undefined;
  const written = quoted.replaceAll('""', '"');
  // A formula names an option by its id or by its label in any language.
  const option = field.options?.find(
    (o) => o.id === written || Object.values(o.label ?? {}).includes(written),
  );
  return t(`${K}.${operator === '<>' ? 'ifNot' : 'if'}`, {
    field: text(field.name, lang) || key,
    value: text(option?.label, lang) || written,
  });
}
