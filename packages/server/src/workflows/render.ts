// Templates of a running step (docs/design/part-08.md 2.20, 2.26, 4.5): text with `{{ formula }}`
// placeholders (`parseTemplate` of `@erp/workflow`), each placeholder evaluated as the run's
// principal (`ctx.evaluate`'s rules: the current schema, the principal's hidden fields and store)
// and drawn by its type: a record by its label in the principal's store, a person by name (an id
// that is no person but a company of the workspace, a `legalEntity` value, by its name), a
// choice by its option's label, a yes/no by the words of locales/en.json next to this file
// (the pattern of emails/text.ts), a number and money in plain digits, a list joined with ", ".
// A template that no longer parses is `definition_stale` (it parsed at publish).
import type { LocalizedText } from '@erp/config';
import type { Decimal, FType, FValue } from '@erp/formula';
import { plain } from '@erp/formula/eval';
import { parseTemplate } from '@erp/workflow';
import { entityNames } from '../money/entity-names.ts';
import { listPeople } from '../notifications/people.ts';
import { RunFailure } from './errors.ts';
import en from './locales/en.json' with { type: 'json' };
import { evaluatorOf, type StepEvaluator } from './plans.ts';
import type { StepContext } from './steps/index.ts';

/** The text of `map` in `lang`, else in `en`, else its first text; `''` when it has none. */
export function textIn(map: LocalizedText, lang: string): string {
  if (Object.hasOwn(map, lang) && typeof map[lang] === 'string') return map[lang] as string;
  if (Object.hasOwn(map, 'en') && typeof map.en === 'string') return map.en;
  const first = Object.values(map).find((v) => typeof v === 'string');
  return first ?? '';
}

interface DrawContext {
  ctx: StepContext;
  evaluator: StepEvaluator;
  lang: string;
}

async function optionLabel(d: DrawContext, fieldId: string, optionId: string): Promise<string> {
  const { effective } = await d.evaluator.published();
  const field = effective.objects.find((o) => o.kind === 'field' && o.id === fieldId);
  const options =
    field?.kind === 'field' && Array.isArray(field.body.options) ? field.body.options : [];
  const option = options.find((o) => o.id === optionId);
  return option ? textIn(option.label, d.lang) : '';
}

/** One value drawn as text, by its plan type. */
async function draw(d: DrawContext, value: FValue | null, type: FType): Promise<string> {
  if (value === null) return '';
  if (typeof type === 'object') {
    if ('list' in type) {
      const items = Array.isArray(value) ? value : [value];
      const drawn = [];
      for (const item of items) drawn.push(await draw(d, item, type.list));
      return drawn.filter((t) => t !== '').join(', ');
    }
    if ('record' in type) {
      if (typeof value !== 'string') return '';
      const labels = await d.ctx.principal.store.labels(type.record, [value]);
      return Object.hasOwn(labels, value) ? (labels[value] as string) : '';
    }
    return typeof value === 'string' ? optionLabel(d, type.choice, value) : '';
  }
  switch (type) {
    case 'boolean':
      return value === true ? en.value.yes : en.value.no;
    case 'number':
      return plain(value as Decimal);
    case 'money': {
      const money = value as { amount: Decimal; currency: string };
      return `${plain(money.amount)} ${money.currency}`;
    }
    case 'duration':
      return plain((value as { ms: Decimal }).ms);
    case 'user': {
      if (typeof value !== 'string') return '';
      const { tenantId, db } = d.ctx.job;
      const [person] = await listPeople(tenantId, { ids: [value] });
      if (person) return person.name;
      // A `legalEntity` value has this type too; a removed member's id stays an empty text.
      const named = await entityNames(db, tenantId, [value]);
      return named.get(value.toLowerCase()) ?? '';
    }
    default:
      return typeof value === 'string' ? value : '';
  }
}

/**
 * The template `template` of the step of `ctx` in language `lang` (else `en`), with every
 * placeholder's value drawn as the run's principal reads it. Throws what `ctx.evaluate` throws.
 */
export async function renderTemplate(
  ctx: StepContext,
  template: LocalizedText,
  lang = 'en',
): Promise<string> {
  const parsed = parseTemplate(textIn(template, lang));
  if (!parsed.ok) throw new RunFailure('definition_stale');
  const d: DrawContext = { ctx, evaluator: evaluatorOf(ctx), lang };
  let out = '';
  for (const part of parsed.parts) {
    if (typeof part === 'string') {
      out += part;
      continue;
    }
    const { value, type } = await d.evaluator.evaluateTyped(part.formula, 'value');
    out += await draw(d, value, type);
  }
  return out;
}
