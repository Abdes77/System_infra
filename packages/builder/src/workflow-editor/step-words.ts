// One line of what a step does, for its card. Where no words fit, the stored formula itself.
import { text, type useTranslation } from '@erp/i18n';
import type { Recipients, Step, WorkflowBody } from '@erp/workflow';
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
  if (!field) return undefined;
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
