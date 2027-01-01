// Stages, tags and pipelines (docs/design/part-40-settings.md P8, P9): which field holds them, and
// which of its options closes a record as won or lost. What a template says about its fields comes
// in as data (`TemplateHints`). Pure.
import type { FieldBody, FieldOption, LiveObject } from '@erp/config';
import type { FieldTypeKey } from '@erp/records/model';
import {
  fitsField,
  type OptionLabels,
  planOptions,
  type WantedField,
  type WantedOption,
  wantedField,
  wantedOptions,
} from './fields.ts';
import { labelKey } from './names.ts';
import type { StageHint, TemplateHints, WishField, WishOption } from './types.ts';

/** The key of the field that holds the pipeline, without the prefix of a workspace's own keys. */
export const PIPELINE = 'pipeline';

/** What the key of a new field is made from (`objectKey`): its role, else its label. */
export function baseName(wish: Pick<WishField, 'role'>, label: string): string {
  return wish.role === 'pipeline' ? PIPELINE : label;
}

/** Whether the wish is a pipeline field with fewer than two options: one pipeline needs no field. */
export function onePipeline(wish: WishField): boolean {
  return wish.role === 'pipeline' && wantedOptions(wish.options ?? []).length < 2;
}

/** `wantedField` with regard to the role: a field with options is a choice, of tags a multiple one. */
export function wantedByRole(
  wish: WishField,
  ownerId: string,
  target: string | undefined,
): WantedField {
  const type = wish.role === 'tags' ? 'multiChoice' : 'choice';
  const typed = wish.role !== undefined && (wish.options ?? []).length > 0;
  return wantedField(typed ? { ...wish, type } : wish, ownerId, target);
}

// ---------- the shared field ----------

/** The roles whose wishes share one field of a record type. */
export type SharedRole = 'stage' | 'tags';

/** A record is in one stage, but a field for several holds one too; tags need one for several. */
const HOLDERS: Record<SharedRole, readonly FieldTypeKey[]> = {
  stage: ['choice', 'multiChoice'],
  tags: ['multiChoice'],
};

/** The role by which a wish shares a field; none when its options are too many for any field. */
export function sharedRole(
  role: WishField['role'],
  wanted: Pick<WantedField, 'notes'>,
): SharedRole | undefined {
  return (role === 'stage' || role === 'tags') && !wanted.notes.includes('too_many_options')
    ? role
    : undefined;
}

/** Whether a field is one that can hold the stage or the tags, whatever its options are. */
export function canHold(role: SharedRole, field: FieldBody): boolean {
  const { typeId, type } = field;
  return HOLDERS[role].includes(type) && fitsField({ typeId, type, options: [], notes: [] }, field);
}

/** `fitsField` for a wish with a role: the field that holds the stage has its own type. */
export function fitsRole(
  role: SharedRole | undefined,
  wanted: WantedField,
  field: FieldBody,
  have?: OptionLabels,
): boolean {
  const holds = role !== undefined && HOLDERS[role].includes(field.type);
  return fitsField(holds ? { ...wanted, type: field.type } : wanted, field, have);
}

/** The field of a record type that holds the stage, with the closing options it really has. */
export interface StageField {
  fieldId: string;
  won?: string;
  lost?: string;
}
/** The hints as ids, by the id of the record type; only what is in `live` and can be used. */
export interface HintFields {
  stage: Map<string, StageField>;
  tags: Map<string, string>;
}

export function hintFields(live: readonly LiveObject[], hints: TemplateHints): HintFields {
  const byType = new Map<string, TemplateHints['types'][string]>();
  for (const o of live) {
    const hint = Object.hasOwn(hints.types, o.key) ? hints.types[o.key] : undefined;
    if (o.kind === 'record_type' && hint) byType.set(o.id, hint);
  }
  const found: HintFields = { stage: new Map(), tags: new Map() };
  for (const o of live) {
    if (o.kind !== 'field') continue;
    const { typeId } = o.body;
    const hint = byType.get(typeId);
    if (hint?.stage?.field === o.key && canHold('stage', o.body)) {
      found.stage.set(typeId, { fieldId: o.id, ...closing(hint.stage, o.body.options ?? []) });
    }
    if (hint?.tags === o.key && canHold('tags', o.body)) found.tags.set(typeId, o.id);
  }
  return found;
}

function closing(hint: StageHint, options: readonly FieldOption[]): Omit<StageField, 'fieldId'> {
  const has = (id: string): boolean => options.some((o) => o.id === id);
  return {
    ...(has(hint.won) ? { won: hint.won } : {}),
    ...(has(hint.lost) ? { lost: hint.lost } : {}),
  };
}

// ---------- won and lost ----------

export type PickOption = (option: WantedOption) => string | undefined;

/**
 * The `pick` of `planOptions` for the stage field: won goes to won, lost to lost. `wished` are the
 * stages of all wishes that share the field. One label is one option (P8), so a label that some
 * wish has to add, because its stage is open there, is not picked for any: all meet in the new one.
 * They come as the wishes have them: `wantedOptions` keeps one outcome of equal labels only.
 */
export function closingPick(
  field: StageField,
  wished: readonly (readonly WishOption[])[],
): PickOption {
  const outcomes = new Map<string, Set<WishOption['outcome']>>();
  for (const list of wished) {
    const own = new Map<string, WishOption['outcome']>();
    for (const { label, outcome } of list) {
      const key = labelKey(label);
      const set = outcomes.get(key) ?? new Set();
      outcomes.set(key, set.add(outcome));
      // Within one wish equal labels are one option, which cannot be both won and lost.
      const other = own.get(key);
      if (outcome !== undefined && other !== undefined && other !== outcome) set.add('open');
      own.set(key, outcome ?? other);
    }
  }
  const target = (outcome: WantedOption['outcome']): string | undefined =>
    outcome === 'won' || outcome === 'lost' ? field[outcome] : undefined;
  return ({ label, outcome }) => {
    const all = new Set(outcomes.get(labelKey(label))).add(outcome);
    const known = [...all].filter((o) => o !== undefined);
    if (known.some((o) => target(o) === undefined)) return undefined;
    // A stage without an outcome follows the others of its label when these agree.
    if (all.has(undefined) && known.length !== 1) return undefined;
    return target(outcome ?? known[0]);
  };
}

/** The wished stages of one item in the field it uses. */
export interface StageUse {
  fieldId: string;
  wished: readonly WishOption[];
  wanted: readonly WantedOption[];
  /** The options of the field the item can meet by a label. */
  options: readonly FieldOption[];
}

/**
 * For every use: whether one of its stages met another wished stage in one option by the label. Not
 * when all that met there are won, or all lost: these are one thing in every pipeline.
 */
export function sharedStages(uses: readonly StageUse[]): boolean[] {
  const met = new Map<string, WishOption['outcome'][]>();
  const places = uses.map(({ fieldId, wished, wanted, options }) => {
    const outcomes = new Map(wished.map((o) => [o.key, o.outcome]));
    const { optionIds } = planOptions(wanted, options, () => '');
    return Object.entries(optionIds).flatMap(([key, id]) => {
      if (id === '') return [];
      const place = `${fieldId}\n${id}`;
      const list = met.get(place) ?? [];
      list.push(outcomes.get(key));
      met.set(place, list);
      return [place];
    });
  });
  const shared = (place: string): boolean => {
    const [first, ...others] = met.get(place) ?? [];
    const closed = first === 'won' || first === 'lost';
    return others.length > 0 && !(closed && others.every((o) => o === first));
  };
  return places.map((list) => list.some(shared));
}
