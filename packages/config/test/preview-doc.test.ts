// `previewDoc` (T04S03, configuration.md §8.3): the document of a preview for a user who may not
// publish. Pages, navigation items and the theme come from the draft; every other kind from the
// published document; an id that is of one of those kinds in either document takes the draft's
// entry only when it is of one of those kinds there too, so no id can change kind to carry a
// role, record type or field of the draft into the preview.
import { describe, expect, it } from 'vitest';
import {
  type ConfigDoc,
  type ConfigObject,
  effectiveConfig,
  OBJECT_KINDS,
  type ObjectKind,
  PREVIEW_DRAFT_KINDS,
  parseConfigDoc,
  previewDoc,
  resolveConfig,
  toSchemaView,
} from '../src/index.ts';

const id = (n: number): string => `0190f400-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TYPE = id(1);
const FIELD = id(2);
const ROLE = id(3);
const PAGE = id(4);
const NAV = id(5);
const THEME = id(6);

const block = (n: number, settings: Record<string, unknown> = { text: { en: 'Hi' } }) => ({
  id: id(1000 + n),
  type: 'text',
  v: 1,
  settings,
});
const recordType = (objectId: string, key: string): ConfigObject => ({
  id: objectId,
  kind: 'record_type',
  key,
  rev: 1,
  body: { name: { en: key }, pluralName: { en: `${key}s` }, storage: 'json' },
});
const field = (objectId: string, key: string, typeId = TYPE): ConfigObject => ({
  id: objectId,
  kind: 'field',
  key,
  rev: 1,
  body: { typeId, type: 'text', name: { en: key }, order: 1 },
});
const role = (objectId: string, key: string, typeId = TYPE): ConfigObject => ({
  id: objectId,
  kind: 'role',
  key,
  rev: 1,
  body: {
    name: { en: key },
    grants: {},
    rules: { [typeId]: { read: { allow: true }, create: { allow: true } } },
  },
});
const page = (objectId: string, key: string, extra: Record<string, unknown> = {}): ConfigObject =>
  ({
    id: objectId,
    kind: 'page',
    key,
    rev: 1,
    body: { title: { en: key }, params: [], vars: [], root: block(1), ...extra },
  }) as ConfigObject;
const nav = (objectId: string, key: string, pageId: string, roles?: string[]): ConfigObject => ({
  id: objectId,
  kind: 'nav_item',
  key,
  rev: 1,
  body: { label: { en: key }, order: 1, pageId, ...(roles ? { roles } : {}) },
});
/** An entry of the kind `theme` (format 2). */
const theme = (objectId: string, key: string): ConfigObject => ({
  id: objectId,
  kind: 'theme',
  key,
  rev: 1,
  body: { appName: key },
});
const tombstone = (objectId: string, kind: string, key: string): ConfigObject =>
  ({
    id: objectId,
    kind,
    key,
    rev: 2,
    base: { layer: 'tpl', rev: 1 },
    removed: true,
  }) as ConfigObject;

const doc = (...objects: ConfigObject[]): ConfigDoc => ({ schemaVersion: 1, objects });
const ids = (d: ConfigDoc): string[] => d.objects.map((o) => o.id);
const entry = (d: ConfigDoc, objectId: string) => d.objects.find((o) => o.id === objectId);

describe('previewDoc', () => {
  it('decides the side of every kind of format 2, so a new kind without a rule fails here', () => {
    // Where a preview takes each kind from; a kind missing here fails the check below.
    const side: Record<ObjectKind, 'draft' | 'published'> = {
      record_type: 'published',
      field: 'published',
      nav_item: 'draft',
      page: 'draft',
      role: 'published',
      theme: 'draft',
      // Part 8: a preview never runs or shows an unpublished workflow.
      workflow: 'published',
      // Part 9: a `pages` preview takes views from the published document.
      view: 'published',
      // T09F: and data sources too, so an unpublished one is never offered.
      data_source: 'published',
    };
    expect([...OBJECT_KINDS].sort()).toEqual(Object.keys(side).sort());
    expect([...PREVIEW_DRAFT_KINDS].sort()).toEqual(['nav_item', 'page', 'theme']);
    for (const kind of OBJECT_KINDS) {
      const entry = (rev: number, key: string) =>
        ({ id: id(70), kind, key, rev, body: { name: key } }) as unknown as ConfigObject;
      const out = previewDoc(doc(entry(1, 'x_published')), doc(entry(2, 'x_draft')));
      const expected = side[kind] === 'draft' ? entry(2, 'x_draft') : entry(1, 'x_published');
      expect(out.objects, kind).toEqual([expected]);
    }
  });

  it('takes pages, navigation items and the theme from the draft, the rest from the published document', () => {
    const published = doc(
      recordType(TYPE, 'x_thing'),
      field(FIELD, 'x_name'),
      role(ROLE, 'x_role'),
      page(PAGE, 'x_old'),
      nav(NAV, 'x_old_nav', PAGE),
      theme(THEME, 'x_old_theme'),
    );
    const draft = doc(
      { ...recordType(TYPE, 'x_thing_in_draft'), rev: 2 },
      { ...field(FIELD, 'x_name_in_draft'), rev: 2 },
      {
        id: ROLE,
        kind: 'role',
        key: 'x_role',
        rev: 2,
        body: { name: { en: 'Draft' }, grants: { 'config.publish': true }, rules: {} },
      },
      page(PAGE, 'x_new'),
      nav(NAV, 'x_new_nav', PAGE),
      theme(THEME, 'x_new_theme'),
    );
    const out = previewDoc(published, draft);
    expect(entry(out, TYPE)).toEqual(entry(published, TYPE));
    expect(entry(out, FIELD)).toEqual(entry(published, FIELD));
    expect(entry(out, ROLE)).toEqual(entry(published, ROLE));
    expect(entry(out, PAGE)).toEqual(entry(draft, PAGE));
    expect(entry(out, NAV)).toEqual(entry(draft, NAV));
    expect(entry(out, THEME)).toEqual(entry(draft, THEME));
    expect(ids(out)).toEqual([TYPE, FIELD, ROLE, PAGE, NAV, THEME]);
  });

  it('takes an id that is only in one document by the same rule', () => {
    const published = doc(page(PAGE, 'x_gone'), field(FIELD, 'x_kept'), theme(THEME, 'x_t'));
    const draft = doc(
      page(id(40), 'x_added'),
      nav(id(50), 'x_added_nav', id(40)),
      theme(id(60), 'x_added_theme'),
      recordType(id(10), 'x_draft_type'),
      field(id(20), 'x_draft_field'),
      role(id(30), 'x_draft_role'),
    );
    const out = previewDoc(published, draft);
    // A page and a theme the draft removed are gone; a field only published stays.
    expect(entry(out, PAGE)).toBeUndefined();
    expect(entry(out, THEME)).toBeUndefined();
    expect(entry(out, FIELD)).toEqual(entry(published, FIELD));
    // Of the draft's own objects only the page, the navigation item and the theme come in.
    expect(ids(out).sort()).toEqual([FIELD, id(40), id(50), id(60)].sort());
  });

  it('never lets an id change kind to carry an object of another kind in or out', () => {
    // A page in the draft that is a field in the published document: the draft's page.
    const pageOverField = previewDoc(doc(field(FIELD, 'x_f')), doc(page(FIELD, 'x_p')));
    expect(pageOverField.objects).toEqual([page(FIELD, 'x_p')]);
    // The reverse: a field, a role or a record type in the draft under the id of a published
    // page, navigation item or theme: none of the two.
    for (const [kindOf, make] of [
      ['page', (i: string) => page(i, 'x_p')],
      ['nav_item', (i: string) => nav(i, 'x_n', PAGE)],
      ['theme', (i: string) => theme(i, 'x_t')],
    ] as const) {
      for (const carried of [field(FIELD, 'x_f'), role(FIELD, 'x_r'), recordType(FIELD, 'x_rt')]) {
        const out = previewDoc(doc(make(FIELD)), doc(carried));
        expect(out.objects, `${carried.kind} over ${kindOf}`).toEqual([]);
      }
    }
    // A role in the published document and a navigation item in the draft: the draft's item,
    // and the published role is not kept under it.
    const navOverRole = previewDoc(doc(role(ROLE, 'x_r')), doc(nav(ROLE, 'x_n', PAGE)));
    expect(navOverRole.objects).toEqual([nav(ROLE, 'x_n', PAGE)]);
  });

  it('handles tombstones by the same rule', () => {
    // A tombstone of a template page in the draft hides it in the preview.
    const hidden = previewDoc(doc(), doc(tombstone(PAGE, 'page', 'x_tpl_page')));
    expect(hidden.objects).toEqual([tombstone(PAGE, 'page', 'x_tpl_page')]);
    // A page the published document removed and the draft brings back: the draft's page.
    const back = previewDoc(doc(tombstone(PAGE, 'page', 'x_p')), doc(page(PAGE, 'x_p')));
    expect(back.objects).toEqual([page(PAGE, 'x_p')]);
    // A field or a role the published document removed stays removed whatever the draft does.
    for (const [kind, live] of [
      ['field', field(FIELD, 'x_f')],
      ['role', role(FIELD, 'x_r')],
      ['record_type', recordType(FIELD, 'x_rt')],
    ] as const) {
      const out = previewDoc(doc(tombstone(FIELD, kind, 'x')), doc(live));
      expect(out.objects, kind).toEqual([tombstone(FIELD, kind, 'x')]);
    }
    // A tombstone of a field in the draft does not remove the published field.
    const kept = previewDoc(doc(field(FIELD, 'x_f')), doc(tombstone(FIELD, 'field', 'x_f')));
    expect(kept.objects).toEqual([field(FIELD, 'x_f')]);
    // A tombstone of kind page in the draft under the id of a published field: the tombstone,
    // which only removes; the field is not kept.
    const removed = previewDoc(doc(field(FIELD, 'x_f')), doc(tombstone(FIELD, 'page', 'x_f')));
    expect(removed.objects).toEqual([tombstone(FIELD, 'page', 'x_f')]);
  });

  it('orders by id and changes neither argument', () => {
    const published = doc(page(id(9), 'x_b'), field(id(3), 'x_f'), role(id(7), 'x_r'));
    const draft = doc(nav(id(8), 'x_n', id(1)), page(id(1), 'x_a'), recordType(id(2), 'x_t'));
    const before = structuredClone({ published, draft });
    const out = previewDoc(published, draft);
    expect(ids(out)).toEqual([id(1), id(3), id(7), id(8)]);
    expect({ published, draft }).toEqual(before);
    expect(out.schemaVersion).toBe(published.schemaVersion);
    // The result is a copy: changing it changes neither argument.
    (out.objects[0] as { key: string }).key = 'x_changed';
    expect(draft.objects[1]?.key).toBe('x_a');
  });

  it('resolves a draft page that names draft-only roles, record types and fields, and holds nothing of them', () => {
    const DRAFT_ROLE = id(30);
    const DRAFT_TYPE = id(10);
    const DRAFT_FIELD = id(20);
    const published = doc(
      recordType(TYPE, 'x_thing'),
      field(FIELD, 'x_name'),
      role(ROLE, 'x_role'),
    );
    const dangling = block(2, { typeId: DRAFT_TYPE, fields: [DRAFT_FIELD, FIELD] });
    const draft = doc(
      recordType(TYPE, 'x_thing'),
      field(FIELD, 'x_name'),
      role(ROLE, 'x_role'),
      recordType(DRAFT_TYPE, 'x_draft_type'),
      field(DRAFT_FIELD, 'x_draft_field', DRAFT_TYPE),
      role(DRAFT_ROLE, 'x_draft_role', DRAFT_TYPE),
      // Only for the draft's role: shown to nobody in the preview.
      page(id(40), 'x_for_draft_role', { roles: [DRAFT_ROLE] }),
      nav(id(41), 'x_nav_for_draft_role', id(40), [DRAFT_ROLE]),
      // For everyone, with a block on the draft's record type and field.
      page(id(42), 'x_open', {
        root: { ...block(3), children: [dangling] },
      }),
      nav(id(43), 'x_nav_open', id(42)),
      nav(id(44), 'x_nav_draft_role_only', id(42), [DRAFT_ROLE]),
    );
    const out = previewDoc(published, draft);
    expect(() => parseConfigDoc(out)).not.toThrow();
    for (const gone of [DRAFT_ROLE, DRAFT_TYPE, DRAFT_FIELD]) {
      expect(entry(out, gone), gone).toBeUndefined();
    }
    const input = { layers: [], doc: out, features: ['core'] };
    // The user holds the published role, and is also assigned the draft's role id.
    const resolved = resolveConfig(input, [ROLE, DRAFT_ROLE], { id: id(99) });
    expect(resolved.heldRoleIds).toEqual([ROLE]);
    expect(resolved.pages.map((p) => p.id)).toEqual([id(42)]);
    expect(resolved.navigation.map((n) => n.id)).toEqual([id(43)]);
    expect(resolved.recordTypes.map((t) => t.id)).toEqual([TYPE]);
    expect(resolved.recordTypes[0]?.fields.map((f) => f.id)).toEqual([FIELD]);
    expect(resolved.roles.map((r) => r.id)).toEqual([ROLE]);
    const schema = toSchemaView(effectiveConfig(input));
    expect(schema.types.map((t) => t.id)).toEqual([TYPE]);
    expect(schema.types[0]?.fields.map((f) => f.id)).toEqual([FIELD]);
  });
});
