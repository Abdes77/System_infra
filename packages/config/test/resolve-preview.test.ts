// `resolvePreview` (configuration.md §8.3): of a draft, the configuration the server works with
// (`config`) names no field only the draft has; what is drawn (`drawn`) has them, marked and bare,
// with the views that name them, and never a published field that is hidden or was moved.
import { describe, expect, it } from 'vitest';
import {
  type ConfigInput,
  type ConfigObject,
  effectiveConfig,
  resolveConfig,
  rolesOf,
} from '../src/index.ts';
import { resolvePreview } from '../src/resolve.ts';

const id = (n: number): string => `0190f420-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ITEM = id(1);
const OTHER = id(2);
const DRAFT_TYPE = id(3);
const NAME = id(10);
const SECRET = id(11);
const OTHER_NAME = id(12);
const NEW = id(13);
const NEW_HIDDEN = id(14);
const NEW_FORMULA = id(15);
const ROLE = id(20);
const VIEW_NAME = id(30);
const VIEW_NEW = id(31);
const VIEW_HIDDEN = id(32);
const user = { id: id(99) };
const allow = { allow: true };
const all = { read: allow, create: allow, update: allow, delete: allow };

type Hide = Record<string, 'hidden'>;
const type = (objectId: string, key: string): ConfigObject => ({
  id: objectId,
  kind: 'record_type',
  key,
  rev: 1,
  body: { name: { en: key }, pluralName: { en: key }, storage: 'json' },
});
const field = (objectId: string, typeId: string, key: string, more = {}): ConfigObject => ({
  id: objectId,
  kind: 'field',
  key,
  rev: 1,
  body: { typeId, type: 'text', name: { en: key }, order: 5, ...more },
});
const role = (fields: Hide, more = {}): ConfigObject => ({
  id: ROLE,
  kind: 'role',
  key: 'x_role',
  rev: 1,
  body: { name: { en: 'Role' }, grants: {}, rules: { [ITEM]: { ...all, fields }, ...more } },
});
const view = (objectId: string, key: string, column: string): ConfigObject => ({
  id: objectId,
  kind: 'view',
  key,
  rev: 1,
  body: { name: { en: key }, typeId: ITEM, columns: [column] },
});
const stack = (objects: ConfigObject[]): ConfigInput => ({
  layers: [],
  doc: { schemaVersion: 1, objects },
  features: ['views.core'],
});

const base = [type(ITEM, 'x_item'), type(OTHER, 'x_other'), field(NAME, ITEM, 'x_name')];
const published = stack([
  ...base,
  field(SECRET, ITEM, 'x_secret'),
  field(OTHER_NAME, OTHER, 'x_other_name'),
  role({ [SECRET]: 'hidden' }),
]);
const preview = (draft: ConfigObject[]) => {
  const effective = effectiveConfig(published);
  return resolvePreview(stack(draft), [ROLE], user, {
    effective,
    held: rolesOf(effective, [ROLE]),
  });
};
const viewIds = (views: { id: string }[] | undefined) => (views ?? []).map((v) => v.id);

describe('resolvePreview', () => {
  const { config, drawn } = preview([
    ...base,
    // Shown by the draft's role, and moved to the other type: a published id, never added.
    field(SECRET, ITEM, 'x_secret'),
    field(OTHER_NAME, ITEM, 'x_other_name'),
    field(NEW, ITEM, 'x_new', { order: 1, required: true, indexed: true, unique: true }),
    field(NEW_HIDDEN, ITEM, 'x_new_hidden'),
    field(NEW_FORMULA, ITEM, 'x_new_formula', {
      order: 9,
      computed: { formula: 'x_secret' },
    }),
    type(DRAFT_TYPE, 'x_draft_type'),
    field(id(40), DRAFT_TYPE, 'x_draft_name'),
    field(id(41), OTHER, 'x_not_seen'),
    role({ [NEW_HIDDEN]: 'hidden' }, { [OTHER]: all, [DRAFT_TYPE]: all }),
    view(VIEW_NAME, 'x_view_a', NAME),
    view(VIEW_NEW, 'x_view_b', NEW),
    view(VIEW_HIDDEN, 'x_view_c', NEW_HIDDEN),
  ]);

  it('keeps the configuration of the server without the fields only the draft has', () => {
    const live = resolveConfig(published, [ROLE], user);
    expect(config.recordTypes).toEqual(live.recordTypes);
    expect(config.recordTypes[0]?.fields.map((f) => f.id)).toEqual([NAME]);
    expect(viewIds(config.views)).toEqual([VIEW_NAME]);
  });

  it('draws them in their order, bare, read-only and marked, and the views that name them', () => {
    const [item, ...others] = drawn.recordTypes;
    expect(others).toEqual([]);
    const bare = { typeId: ITEM, type: 'text', readonly: true, unpublished: true };
    expect(item?.fields).toEqual([
      { ...bare, id: NEW, key: 'x_new', name: { en: 'x_new' }, order: 1 },
      config.recordTypes[0]?.fields[0],
      { ...bare, id: NEW_FORMULA, key: 'x_new_formula', name: { en: 'x_new_formula' }, order: 9 },
    ]);
    expect(viewIds(drawn.views)).toEqual([VIEW_NAME, VIEW_NEW]);
    expect({ ...drawn, recordTypes: [], views: [] }).toEqual({
      ...config,
      recordTypes: [],
      views: [],
    });
  });

  it('draws no field that makes a hidden published field again under another id', () => {
    const again = (key: string) =>
      preview([...base, field(NEW, ITEM, key), role({})]).drawn.recordTypes[0]?.fields;
    expect(again('x_secret')?.map((f) => f.id)).toEqual([NAME]);
    // Control: the key of a field of another type, or of a field that is shown, is no hidden one.
    expect(again('x_other_name')?.map((f) => f.id)).toEqual([NAME, NEW]);
    const replaced = preview([type(ITEM, 'x_item'), field(NEW, ITEM, 'x_name'), role({})]);
    expect(replaced.drawn.recordTypes[0]?.fields.map((f) => f.id)).toEqual([NAME, NEW]);
  });

  it('draws none for a type the draft no longer shows to the drawn roles', () => {
    const closed = preview([
      ...base,
      field(NEW, ITEM, 'x_new'),
      { ...role({}), body: { name: { en: 'Role' }, grants: {}, rules: {} } } as ConfigObject,
    ]);
    expect(closed.drawn.recordTypes).toEqual(closed.config.recordTypes);
  });
});
