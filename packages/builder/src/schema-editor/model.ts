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
import { BUILT_IN_TAGS, type FieldTypeKey, TAG_PATTERN } from '@erp/records/model';

export const OPTION_ID = /^[A-Za-z0-9_-]{1,64}$/;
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
  /** `orgUnit` only: a new record starts with the creator's primary unit. */
  orgUnitDefault: boolean;
  tags: string[];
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
  return {
    shortKey: '',
    type,
    name: { en: '' },
    required: false,
    options: [],
    targetTypeId: '',
    orgUnitDefault: false,
    tags: [],
  };
}

/**
 * The body of a field from the draft; options and target only where the type has them. Every
 * other member of `previous` (`unique`, `onDelete`, `autoNumber`, …) is kept as it was, and so is
 * a `required: false` or an absent target the draft leaves as they were: a field opened and saved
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
  if (OPTION_TYPES.includes(draft.type)) body.options = draft.options;
  else delete body.options;
  if (
    (draft.type === 'reference' || draft.type === 'multiReference') &&
    draft.targetTypeId !== ''
  ) {
    body.targetTypeId = draft.targetTypeId;
  } else delete body.targetTypeId;
  if (draft.type === 'orgUnit' && draft.orgUnitDefault) body.orgUnitDefault = 'creator';
  else delete body.orgUnitDefault;
  if (draft.tags.length > 0) body.tags = draft.tags;
  else delete body.tags;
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
    orgUnitDefault: body.orgUnitDefault === 'creator',
    tags: body.tags ?? [],
  };
}

/** The name a typed label becomes as a tag; `undefined` when it cannot be one. */
export function tagOf(label: string): string | undefined {
  const tag = label
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return TAG_PATTERN.test(tag) ? tag : undefined;
}

/** The workspace's own tags, used on any field or in any role rule, sorted. */
export function tagsInUse(objects: readonly LiveObject[]): string[] {
  const found = new Set<string>();
  for (const o of objects) {
    if (o.kind === 'field') for (const tag of o.body.tags ?? []) found.add(tag);
    if (o.kind !== 'role') continue;
    for (const tag of Object.keys(o.body.tagRules ?? {})) found.add(tag);
    for (const rule of Object.values(o.body.rules)) {
      for (const tag of Object.keys(rule.tags ?? {})) found.add(tag);
    }
  }
  for (const tag of BUILT_IN_TAGS) found.delete(tag);
  return [...found].sort();
}

/** What a change of a field's tags does to one role. */
export type TagEffect =
  | 'hidden'
  | 'readonly'
  | 'visible'
  | 'visibleReadonly'
  | 'writable'
  | 'willHide'
  | 'willLock';

export interface TagTouch {
  roleId: string;
  name: LocalizedText;
  effect: TagEffect;
}

type Access = 'none' | 'readonly' | 'hidden';
const RANK: Record<Access, number> = { none: 0, readonly: 1, hidden: 2 };

/**
 * The roles that see or change the field differently once its tags go from `before` to `after`,
 * judged from the draft's roles alone, as `expandTagRules` does it: the strictest of the role's
 * explicit entry, its `tagRules` and the type rule's `tags` wins. A role that cannot read the type
 * is not named, and read-only means nothing to a role that writes nothing. A field not yet added
 * has no `fieldId`. A computed field also carries the tags of what it reads, which are not known
 * here, so for one only the stricter effects are said.
 */
export function tagTouches(
  objects: readonly LiveObject[],
  typeId: string,
  fieldId: string | undefined,
  before: readonly string[],
  after: readonly string[],
  computed = false,
): TagTouch[] {
  const out: TagTouch[] = [];
  for (const role of objects) {
    if (role.kind !== 'role') continue;
    const rule = role.body.rules[typeId];
    if (!rule?.read?.allow) continue;
    const writes = rule.create?.allow === true || rule.update?.allow === true;
    const accessOf = (tags: readonly string[]): Access => {
      let access: Access = (fieldId && rule.fields?.[fieldId]) || 'none';
      for (const tag of tags) {
        for (const map of [role.body.tagRules, rule.tags]) {
          const byTag = map && Object.hasOwn(map, tag) ? map[tag] : undefined;
          if (byTag && RANK[byTag] > RANK[access]) access = byTag;
        }
      }
      return access === 'readonly' && !writes ? 'none' : access;
    };
    const was = accessOf(before);
    const is = accessOf(after);
    if (was === is) continue;
    const stricter = RANK[is] > RANK[was];
    if (computed && !stricter) continue;
    let effect: TagEffect;
    if (stricter) {
      const adding = fieldId === undefined;
      if (is === 'hidden') effect = adding ? 'willHide' : 'hidden';
      else effect = adding ? 'willLock' : 'readonly';
    } else if (was === 'hidden') effect = is === 'readonly' ? 'visibleReadonly' : 'visible';
    else effect = 'writable';
    out.push({ roleId: role.id, name: role.body.name, effect });
  }
  return out;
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
  // The first line-sized field of a type of the tenant's own labels its records.
  if (type.own && !type.body.labelFieldId && LABEL_TYPES.includes(draft.type)) {
    ops.push({ op: 'update', id: type.id, body: { ...type.body, labelFieldId: fieldId } });
  }
  return ops;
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
