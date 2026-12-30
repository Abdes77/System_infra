// What the record type and field editors decide, apart from the screen: keys, the checks a field
// must pass before it is sent, and the draft operations that create types, fields and their pages.
// Pure. The rules are those of docs/contracts/configuration.md §1.4 and records.md §3.2.
import {
  type Action,
  type DraftOp,
  type FieldBody,
  type FieldOption,
  KEY_PATTERN,
  type LiveObject,
  type LocalizedText,
  type RecordTypeBody,
  type RoleBody,
  TENANT_KEY_PREFIX,
} from '@erp/config';
import { FIELD_TYPE_KEYS, type FieldTypeKey, parsePattern } from '@erp/records/model';

export const OPTION_ID = /^(?=.{1,64}$)[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/;
export const TEXT_MAX = 200;
export const OPTIONS_MAX = 200;
/** Types that may label a record (records.md §3.2). */
export const LABEL_TYPES: readonly FieldTypeKey[] = ['text', 'email', 'phone', 'url'];
export const OPTION_TYPES: readonly FieldTypeKey[] = ['choice', 'multiChoice'];

export interface FieldDraft {
  /** The part of the key after the tenant prefix. */
  shortKey: string;
  type: FieldTypeKey;
  name: LocalizedText;
  required: boolean;
  options: FieldOption[];
  targetTypeId: string;
  computed?: NonNullable<FieldBody['computed']> | undefined;
  /** The mode the last check of the formula answered; it is not part of the body. */
  computedMode?: 'save' | 'read' | 'job' | undefined;
  defaultValue?: FieldBody['defaultValue'] | undefined;
  showWhen?: FieldBody['showWhen'] | undefined;
  autoNumber?: FieldBody['autoNumber'] | undefined;
  indexed?: boolean | undefined;
  /** Shown nowhere and never changed here: a field with unique values cannot be numbered. */
  unique?: boolean | undefined;
}

export type Issue =
  | 'name'
  | 'key'
  | 'keyTaken'
  | 'options'
  | 'optionId'
  | 'optionIdTaken'
  | 'optionLabel'
  | 'target';

export const fullKey = (shortKey: string, prefix: string = TENANT_KEY_PREFIX): string =>
  `${prefix}${shortKey}`;

/** A key proposed for a label: lower case letters, digits and underscores. */
export function slug(label: string, max = 30): string {
  const s = label
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return /^[a-z]/.test(s) ? s.slice(0, max).replace(/_+$/, '') : s ? `k_${s}`.slice(0, max) : '';
}

export function textValid(text: LocalizedText): boolean {
  return (
    (text.en ?? '').trim() !== '' &&
    Object.values(text).every((v) => v.trim().length >= 1 && v.length <= TEXT_MAX)
  );
}

export function keyIssue(
  shortKey: string,
  taken: ReadonlySet<string>,
  prefix: string = TENANT_KEY_PREFIX,
): Issue | undefined {
  if (!KEY_PATTERN.test(fullKey(shortKey, prefix)) || shortKey === '') return 'key';
  return taken.has(fullKey(shortKey, prefix)) ? 'keyTaken' : undefined;
}

/** Everything that keeps a field from being stored; `taken` is the keys of the type's fields. */
export function fieldIssues(
  draft: FieldDraft,
  mode: 'add' | 'edit',
  taken: ReadonlySet<string>,
  prefix: string = TENANT_KEY_PREFIX,
): Issue[] {
  const out: Issue[] = [];
  if (!textValid(draft.name)) out.push('name');
  if (mode === 'add') {
    const k = keyIssue(draft.shortKey, taken, prefix);
    if (k) out.push(k);
  }
  if (OPTION_TYPES.includes(draft.type)) {
    if (draft.options.length === 0) out.push('options');
    if (draft.options.some((o) => !OPTION_ID.test(o.id))) out.push('optionId');
    if (new Set(draft.options.map((o) => o.id)).size !== draft.options.length) {
      out.push('optionIdTaken');
    }
    if (draft.options.some((o) => !textValid(o.label))) out.push('optionLabel');
    if (draft.options.length > OPTIONS_MAX) out.push('options');
  }
  if (draft.type === 'reference' && draft.targetTypeId === '') out.push('target');
  return out;
}

export function emptyDraft(type: FieldTypeKey = 'text'): FieldDraft {
  return { shortKey: '', type, name: { en: '' }, required: false, options: [], targetTypeId: '' };
}

/** The types whose value a formula can give. */
export const COMPUTED_TYPES: readonly FieldTypeKey[] = [
  'text',
  'number',
  'money',
  'boolean',
  'date',
  'dateTime',
];
/** The types a default formula can be checked against. */
export const DEFAULT_TYPES: readonly FieldTypeKey[] = [
  ...COMPUTED_TYPES,
  'longText',
  'email',
  'phone',
  'url',
  'choice',
  'user',
  'legalEntity',
];

/**
 * A new field's draft with only the settings its type can have. The form keeps the others while the
 * type is being chosen, so that passing over another type loses no formula.
 */
export function forType(draft: FieldDraft): FieldDraft {
  const { type } = draft;
  return {
    ...draft,
    ...(COMPUTED_TYPES.includes(type) ? {} : { computed: undefined, computedMode: undefined }),
    ...(DEFAULT_TYPES.includes(type) ? {} : { defaultValue: undefined }),
    ...(type === 'text' ? {} : { autoNumber: undefined }),
    ...(type === 'reference' ? {} : { indexed: undefined }),
  };
}

/**
 * The body of a field from the draft; options and target only where the type has them (a type this
 * build does not know keeps what it had). The formula members and `autoNumber` are the draft's:
 * one the draft lacks is removed. A computed field loses what it cannot have, and a changed number
 * pattern replaces `prefix` and `digits` and keeps its date field only with a date in it. Every
 * other member of `previous` (`unique`, `onDelete`, …) is kept as it was, and so is a
 * `required: false` or an absent target the draft leaves as they were: a field opened and saved
 * without a change is sent back exactly as it was read.
 */
export function fieldBody(
  typeId: string,
  draft: FieldDraft,
  order: number,
  previous?: FieldBody,
): FieldBody {
  const body: FieldBody = {
    ...(previous ?? {}),
    typeId,
    type: draft.type,
    name: draft.name,
    order: previous?.order ?? order,
  };
  if (draft.required) body.required = true;
  else if (previous?.required !== false) delete body.required;
  if (FIELD_TYPE_KEYS.includes(draft.type)) {
    if (OPTION_TYPES.includes(draft.type)) body.options = draft.options;
    else delete body.options;
    if (
      (draft.type === 'reference' || draft.type === 'multiReference') &&
      draft.targetTypeId !== ''
    ) {
      body.targetTypeId = draft.targetTypeId;
    } else delete body.targetTypeId;
  }
  if (draft.computed) body.computed = draft.computed;
  else delete body.computed;
  if (draft.defaultValue) body.defaultValue = draft.defaultValue;
  else delete body.defaultValue;
  if (draft.showWhen) body.showWhen = draft.showWhen;
  else delete body.showWhen;
  if (draft.autoNumber) body.autoNumber = draft.autoNumber;
  else delete body.autoNumber;
  if (draft.indexed) body.indexed = true;
  else if (previous?.indexed !== false) delete body.indexed;
  if (body.autoNumber?.pattern !== undefined && !same(body.autoNumber, previous?.autoNumber)) {
    const { prefix: _prefix, digits: _digits, ...pattern } = body.autoNumber;
    if (parsePattern(pattern.pattern)?.period === 'none') delete pattern.dateFieldId;
    body.autoNumber = pattern;
  }
  if (body.computed) {
    delete body.defaultValue;
    delete body.autoNumber;
    if (body.required !== false) delete body.required;
    if (body.unique !== false) delete body.unique;
    if (draft.computedMode === 'read' && body.indexed !== false) delete body.indexed;
  }
  return body;
}

/** The draft of an existing field; its `shortKey` is the whole key, which is only shown. */
export function draftOf(shortKey: string, body: FieldBody): FieldDraft {
  return {
    shortKey,
    type: body.type,
    name: body.name,
    required: body.required === true,
    options: body.options ?? [],
    targetTypeId: body.targetTypeId ?? '',
    ...(body.computed ? { computed: body.computed } : {}),
    ...(body.defaultValue ? { defaultValue: body.defaultValue } : {}),
    ...(body.showWhen ? { showWhen: body.showWhen } : {}),
    ...(body.autoNumber ? { autoNumber: body.autoNumber } : {}),
    ...(body.indexed ? { indexed: true } : {}),
    ...(body.unique ? { unique: true } : {}),
  };
}

export interface TypeView {
  id: string;
  key: string;
  body: RecordTypeBody;
  /** Written in the tenant's own document, not by a template. */
  own: boolean;
  fields: { id: string; key: string; body: FieldBody }[];
}

export function typesOf(objects: readonly LiveObject[], ownIds: ReadonlySet<string>): TypeView[] {
  const fields = objects.flatMap((o) => (o.kind === 'field' ? [o] : []));
  return objects
    .flatMap((o) => (o.kind === 'record_type' ? [o] : []))
    .map((o) => ({
      id: o.id,
      key: o.key,
      body: o.body,
      own: ownIds.has(o.id),
      fields: fields
        .filter((f) => f.body.typeId === o.id)
        .sort((a, b) => a.body.order - b.body.order || (a.id < b.id ? -1 : 1))
        .map((f) => ({ id: f.id, key: f.key, body: f.body })),
    }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

const ALLOW_ALL = {
  read: { allow: true },
  create: { allow: true },
  update: { allow: true },
  delete: { allow: true },
} as const;

/**
 * Creates a record type (`json` storage). The roles that may customize get all four actions on
 * it; without a rule no role may even read the type, and the app would not show it.
 */
export function addTypeOps(
  input: { id: string; shortKey: string; name: LocalizedText; pluralName: LocalizedText },
  roles: readonly LiveObject[],
  prefix: string = TENANT_KEY_PREFIX,
): DraftOp[] {
  const ops: DraftOp[] = [
    {
      op: 'add',
      object: {
        id: input.id,
        kind: 'record_type',
        key: fullKey(input.shortKey, prefix),
        body: { name: input.name, pluralName: input.pluralName, storage: 'json' },
      },
    },
  ];
  for (const role of roles) {
    if (role.kind !== 'role' || role.body.grants.customize !== true) continue;
    const body: RoleBody = {
      ...role.body,
      rules: { ...role.body.rules, [input.id]: { ...ALLOW_ALL } },
    };
    ops.push({ op: 'update', id: role.id, body });
  }
  return ops;
}

export function addFieldOps(
  type: TypeView,
  fieldId: string,
  draft: FieldDraft,
  prefix: string = TENANT_KEY_PREFIX,
): DraftOp[] {
  const order = (type.fields.at(-1)?.body.order ?? 0) + 10;
  const ops: DraftOp[] = [
    {
      op: 'add',
      object: {
        id: fieldId,
        kind: 'field',
        key: fullKey(draft.shortKey, prefix),
        body: fieldBody(type.id, draft, order),
      },
    },
  ];
  // The first line-sized field of a type of the tenant's own labels its records. One that is only
  // calculated when it is shown cannot: a label is read from what is stored.
  const stored = !draft.computed || draft.computedMode !== 'read';
  if (type.own && !type.body.labelFieldId && LABEL_TYPES.includes(draft.type) && stored) {
    ops.push({ op: 'update', id: type.id, body: { ...type.body, labelFieldId: fieldId } });
  }
  return ops;
}

export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The languages changed in `mine` since `was`, over the text as it is `now`. */
function rebasedText(mine: LocalizedText, was: LocalizedText, now: LocalizedText): LocalizedText {
  const out: Record<string, string> = { ...now };
  for (const lang of new Set([...Object.keys(was), ...Object.keys(mine)])) {
    const text = mine[lang];
    if (text === was[lang]) continue;
    if (text === undefined) delete out[lang];
    else out[lang] = text;
  }
  return out;
}

/**
 * The options changed in `mine` since `was`, over those there are `now`: by id, and each label by
 * language. New ones come last; one that was removed meanwhile but changed here stays.
 */
function rebasedOptions(mine: FieldOption[], was: FieldOption[], now: FieldOption[]) {
  const before = new Map(was.map((o) => [o.id, o]));
  const kept = new Map<string, FieldOption>();
  const added: FieldOption[] = [];
  for (const o of mine) {
    // A second row with the id of a stored option is a new one, still being typed.
    if (before.has(o.id) && !kept.has(o.id)) kept.set(o.id, o);
    else added.push(o);
  }
  const out = now.flatMap((o) => {
    const old = before.get(o.id);
    if (old) {
      const here = kept.get(o.id);
      kept.delete(o.id);
      return here ? [{ ...o, label: rebasedText(here.label, old.label, o.label) }] : [];
    }
    // Added on both sides: one option.
    const twin = added.findIndex((x) => x.id === o.id);
    if (twin < 0) return [o];
    return added.splice(twin, 1).map((x) => ({ ...o, label: { ...o.label, ...x.label } }));
  });
  const again = [...kept.values()].filter((o) => !same(o, before.get(o.id)));
  return [...out, ...again, ...added];
}

/**
 * What was changed in `draft` since the state `was`, on the field as it is `now`: what nobody
 * touched here stays as somebody else has left it in the meantime. The name goes by language and
 * the options by id, as a template update merges them; every other member is one piece.
 */
export function rebased(draft: FieldDraft, was: FieldDraft, now: FieldDraft): FieldDraft {
  const { computedMode, name, options, ...members } = { ...was, ...draft };
  const touched = Object.entries(members).filter(
    ([key, value]) => !same(value, was[key as keyof FieldDraft]),
  );
  const out: FieldDraft = {
    ...now,
    ...Object.fromEntries(touched),
    name: rebasedText(name, was.name, now.name),
    options: rebasedOptions(options, was.options, now.options),
  };
  // The mode belongs to the formula it was answered for.
  return same(out.computed, draft.computed) ? { ...out, computedMode } : out;
}

/** A rule as its form holds it; without a field the message is shown at the whole record. */
export interface RuleDraft {
  check: string;
  message: LocalizedText;
  fieldId: string;
}

/** `rebased` for a rule; its message goes by language. */
export function rebasedRule(draft: RuleDraft, was: RuleDraft, now: RuleDraft): RuleDraft {
  return {
    check: draft.check === was.check ? now.check : draft.check,
    message: rebasedText(draft.message, was.message, now.message),
    fieldId: draft.fieldId === was.fieldId ? now.fieldId : draft.fieldId,
  };
}

export function updateFieldOps(
  type: TypeView,
  field: { id: string; body: FieldBody },
  draft: FieldDraft,
): DraftOp[] {
  return [{ op: 'update', id: field.id, body: fieldBody(type.id, draft, 0, field.body) }];
}

export function removeFieldOps(type: TypeView, fieldId: string): DraftOp[] {
  const ops: DraftOp[] = [{ op: 'remove', id: fieldId }];
  if (type.body.labelFieldId === fieldId) {
    const { labelFieldId: _gone, ...rest } = type.body;
    ops.unshift({ op: 'update', id: type.id, body: rest });
  }
  return ops;
}

/** A key that is free among `taken`: `base`, else `base` with the end of an id. */
export function freeKey(base: string, id: string, taken: ReadonlySet<string>): string {
  const clipped = base.slice(0, 34);
  if (!taken.has(clipped)) return clipped;
  return `${clipped.slice(0, 29)}_${id.replaceAll('-', '').slice(-5)}`;
}

export interface PageLabels {
  list: LocalizedText;
  form: LocalizedText;
}

/**
 * A list page and a form page that creates a record, for a record type: the list shows every
 * field, its "new record" button opens the form and the form returns to the list.
 */
export function typePagesOps(
  type: TypeView,
  ids: { list: string; form: string; listNode: string; formNode: string },
  titles: PageLabels,
  versions: { list: number; form: number },
  takenKeys: ReadonlySet<string>,
  prefix: string = TENANT_KEY_PREFIX,
): DraftOp[] {
  const base = type.key.startsWith(prefix) ? type.key : `${prefix}${type.key}`;
  const fieldIds = type.fields.slice(0, 30).map((f) => f.id);
  const open = (pageId: string): Action => ({ do: 'openPage', pageId });
  return [
    {
      op: 'add',
      object: {
        id: ids.form,
        kind: 'page',
        key: freeKey(`${base}_new`, ids.form, takenKeys),
        body: {
          title: titles.form,
          params: [],
          vars: [],
          root: {
            id: ids.formNode,
            type: 'form',
            v: versions.form,
            settings: {
              typeId: type.id,
              mode: 'create',
              sections: [{ fields: type.fields.slice(0, 60).map((f) => f.id) }],
            },
            on: { saved: open(ids.list), cancelled: open(ids.list) },
          },
        },
      },
    },
    {
      op: 'add',
      object: {
        id: ids.list,
        kind: 'page',
        key: freeKey(`${base}_list`, ids.list, takenKeys),
        body: {
          title: titles.list,
          params: [],
          vars: [],
          root: {
            id: ids.listNode,
            type: 'list',
            v: versions.list,
            settings: {
              typeId: type.id,
              columns: fieldIds.map((field) => ({ field })),
              sort: [],
              pageSize: 25,
              userFilter: true,
            },
            on: { create: open(ids.form) },
          },
        },
      },
    },
  ];
}
