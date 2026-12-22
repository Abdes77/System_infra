// `limitedPolicy` (configuration.md §8.3; T12DS06a): the policy of a `full` preview is what the
// previewer's draft roles allow within what their published ones do. The cases a request rarely
// meets: a draft that no publish accepts (another table, a column of another field, a field moved),
// a condition whose field the draft gives another meaning, a computed field over a hidden one, and
// the rules the draft leaves as they are. The API is `preview-rights.test.ts` of `@erp/server`.
import { buildAccessPolicy, type RoleDef } from '@erp/permissions';
import type { AccessPolicy, FieldDef, RecordTypeDef, SchemaView } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import { limitedPolicy, resolveConfig } from '../src/index.ts';

const id = (n: number): string => `0190f970-0000-7000-8000-${String(n).padStart(12, '0')}`;
const T = id(1);
const U = id(2);
const STATUS = id(11);
const HIDDEN = id(12);
const LINK = id(13);
const SUM = id(14);
const U_NAME = id(15);
const R = id(21);
const USER = id(31);
const allow = { allow: true };
const deny = { allow: false };
const all = { read: allow, create: allow, update: allow, delete: allow };

const text = (fieldId: string, key: string, more: Partial<FieldDef> = {}): FieldDef => ({
  id: fieldId,
  key,
  type: 'text',
  ...more,
});
const LINK_FIELD = text(LINK, 'link', { type: 'reference', targetTypeId: U });
const typeT = (fields: FieldDef[], more: Partial<RecordTypeDef> = {}): RecordTypeDef => ({
  id: T,
  key: 't',
  storage: 'json',
  fields,
  ...more,
});
const typeU: RecordTypeDef = { id: U, key: 'u', storage: 'json', fields: [text(U_NAME, 'name')] };
const FIELDS = [text(STATUS, 'status'), text(HIDDEN, 'hidden'), LINK_FIELD];
const schemaOf = (t: RecordTypeDef, u = typeU): SchemaView => ({ types: [t, u] });
const PUBLISHED = schemaOf(typeT(FIELDS));
const is = (field: string, value = 'x') => ({
  v: 1 as const,
  root: { op: 'eq' as const, left: { field }, right: { value } },
});
type Rules = RoleDef['rules'];
const policyOf = (rules: Rules): AccessPolicy =>
  buildAccessPolicy([{ id: R, grants: {}, rules }], { id: USER });
/** The preview of a role with `live` rules that the draft gives `draft` rules on `schema`. */
const limited = (live: Rules, draft: Rules, schema: SchemaView, published = PUBLISHED) =>
  limitedPolicy({ policy: policyOf(draft), schema }, { policy: policyOf(live), schema: published });

describe('limitedPolicy', () => {
  it('allows what both allow; a type one side does not know is in it for nobody', () => {
    const live = { [T]: { read: allow, update: allow, fields: { [HIDDEN]: 'hidden' as const } } };
    const p = limited(live, { [T]: all, [U]: all }, PUBLISHED);
    expect(p).toEqual({
      types: {
        [T]: {
          read: allow,
          create: deny,
          update: allow,
          delete: deny,
          hidden: [HIDDEN],
          readonly: [],
        },
      },
    });
    // The draft's own narrower rule holds.
    expect(limited({ [T]: all }, { [T]: { read: allow } }, PUBLISHED).types[T]?.update).toEqual(
      deny,
    );
  });

  it('keeps a rule the draft leaves as it is, a link rule and a deep condition included', () => {
    const rules: Rules = {
      [T]: {
        read: { allow: true, when: is(STATUS), via: [{ field: LINK }] },
        actions: { export: { allow: true, when: is(STATUS) } },
      },
      [U]: { read: allow },
    };
    expect(limited(rules, rules, PUBLISHED)).toEqual(policyOf(rules));
    // One side wider: the join, without the branches.
    const wide = limited(rules, { [T]: all, [U]: all }, PUBLISHED).types[T];
    expect(wide?.read.allow).toBe(true);
    expect(wide?.read.when).toBeDefined();
    expect(wide?.read).not.toHaveProperty('via');
    expect(wide?.actions?.export).toEqual({ allow: true, when: is(STATUS) });
  });

  it('knows no type the draft reads from another storage or table', () => {
    const table = (name: string) => schemaOf(typeT(FIELDS, { storage: 'table', table: name }));
    const on = (published: SchemaView, draft: SchemaView) =>
      limited({ [T]: all }, { [T]: all }, draft, published).types[T];
    expect(on(table('t_a'), table('t_a'))?.read).toEqual(allow);
    expect(on(table('t_a'), table('t_b'))).toBeUndefined();
    expect(on(PUBLISHED, table('t_a'))).toBeUndefined();
    expect(on(table('t_a'), PUBLISHED)).toBeUndefined();
  });

  it('hides a field that reads the column of another, or that the draft moved to the type', () => {
    const typed = (...fields: FieldDef[]) =>
      schemaOf(typeT(fields, { storage: 'table', table: 't_a' }));
    const status = text(STATUS, 'status', { column: 'status' });
    const secret = text(HIDDEN, 'hidden', { column: 'secret' });
    const live: Rules = { [T]: { ...all, fields: { [HIDDEN]: 'hidden' } } };
    const hidden = (draft: SchemaView) =>
      limited(live, { [T]: all }, draft, typed(status, secret)).types[T]?.hidden;
    expect(hidden(typed(status, secret))).toEqual([HIDDEN]);
    // A new field, and a shown one, over the column of the hidden field.
    const spy = id(40);
    expect(hidden(typed(status, text(spy, 'spy', { column: 'secret' })))).toEqual([HIDDEN, spy]);
    expect(hidden(typed({ ...status, column: 'secret' }))).toEqual([STATUS, HIDDEN]);
    // Another type of value may read a second column (`<column>_currency`).
    expect(hidden(typed({ ...status, type: 'money' }))).toEqual([STATUS, HIDDEN]);
    // A field without a column of its own is a new field like any other.
    expect(hidden(typed(status, text(spy, 'spy')))).toEqual([HIDDEN]);
    // A field of the other type under its id.
    const moved = schemaOf(typeT([...FIELDS, text(U_NAME, 'name')]), { ...typeU, fields: [] });
    expect(limited({ [T]: all }, { [T]: all }, moved).types[T]?.hidden).toEqual([U_NAME]);
  });

  it('a live rule that decides by a field the draft gives another meaning allows nothing', () => {
    const live: Rules = {
      [T]: { read: { allow: true, when: is(STATUS) }, create: { allow: true, when: is(STATUS) } },
    };
    const read = (status: FieldDef[], draft: Rules = { [T]: all }) =>
      limited(live, draft, schemaOf(typeT([...status, text(HIDDEN, 'hidden'), LINK_FIELD]))).types[
        T
      ]?.read;
    const plain = text(STATUS, 'status');
    expect(read([plain])).toEqual({ allow: true, when: is(STATUS) });
    // A name, a mark or a tag changes nothing of what the condition reads.
    expect(read([{ ...plain, required: true, tags: ['a'] }]).allow).toBe(true);
    for (const draft of [{ [T]: all }, live]) {
      expect(read([{ ...plain, computed: { formula: '"x"', stored: true } }], draft)).toEqual(deny);
      expect(read([{ ...plain, defaultValue: { formula: '"x"' } }], draft)).toEqual(deny);
      expect(read([{ ...plain, type: 'number' }], draft)).toEqual(deny);
      expect(read([], draft)).toEqual(deny);
    }
    // A link rule whose field the draft points at another type.
    const byLink: Rules = { [T]: { read: { allow: true, via: [{ field: LINK }] } }, [U]: all };
    const elsewhere = schemaOf(
      typeT([plain, text(HIDDEN, 'hidden'), { ...LINK_FIELD, targetTypeId: T }]),
    );
    expect(limited(byLink, byLink, elsewhere).types[T]?.read).toEqual(deny);
  });

  it('a live rule over a computed field stands only while the published schema does', () => {
    const sum = text(SUM, 'sum', { computed: { formula: 'status', stored: true } });
    const published = schemaOf(typeT([...FIELDS, sum]));
    const live: Rules = { [T]: { read: { allow: true, when: is(SUM) } } };
    const read = (draft: SchemaView) => limited(live, live, draft, published).types[T]?.read;
    expect(read(published)).toEqual({ allow: true, when: is(SUM) });
    expect(read(schemaOf(typeT([...FIELDS, sum, text(id(41), 'more')])))?.allow).toBe(true);
    // Its formula reads `status` by key: another field may carry that key now.
    const swapped = FIELDS.map((f) =>
      f.id === STATUS ? { ...f, key: 'was' } : f.id === HIDDEN ? { ...f, key: 'status' } : f,
    );
    expect(read(schemaOf(typeT([...swapped, sum])))).toEqual(deny);
  });

  it('a computed field of the draft over a hidden one is hidden and decides nothing', () => {
    const spy = text(SUM, 'spy', { computed: { formula: 'hidden', stored: true } });
    const draft = schemaOf(typeT([...FIELDS, spy]));
    const live: Rules = { [T]: { read: allow, fields: { [HIDDEN]: 'hidden' } } };
    const shown = limited(live, { [T]: all }, draft).types[T];
    expect(shown?.read).toEqual(allow);
    expect(shown?.hidden).toEqual([HIDDEN, SUM]);
    // Which records this draft rule admits would tell what the hidden field holds.
    const asking = limited(live, { [T]: { read: { allow: true, when: is(SUM) } } }, draft);
    expect(asking.types[T]?.read).toEqual(deny);
    // A published computed field the reader does not see stays unseen without its formula.
    const plain = schemaOf(typeT([...FIELDS, text(SUM, 'spy')]));
    expect(limited(live, { [T]: all }, plain, draft).types[T]?.hidden).toEqual([HIDDEN, SUM]);
  });
});

describe('limitedPolicy and what the store does on a save', () => {
  const live: Rules = { [T]: { ...all, fields: { [HIDDEN]: 'hidden', [STATUS]: 'readonly' } } };
  const writes = (draft: SchemaView, published = PUBLISHED, rules = live) => {
    const t = limited(rules, { [T]: all }, draft, published).types[T];
    return [t?.create.allow, t?.update.allow, t?.read.allow, t?.delete.allow];
  };
  const none = [false, false, true, true];
  const withField = (field: FieldDef) =>
    schemaOf(typeT(FIELDS.map((f) => (f.id === field.id ? field : f))));

  it('refuses a save that fills a field the user may not write by a value of the draft', () => {
    for (const [fieldId, key] of [
      [HIDDEN, 'hidden'],
      [STATUS, 'status'],
    ] as const) {
      const given = (more: Partial<FieldDef>) => writes(withField(text(fieldId, key, more)));
      expect(given({}), key).toEqual([true, true, true, true]);
      expect(given({ defaultValue: { formula: '"x"' } }), key).toEqual([false, true, true, true]);
      expect(given({ autoNumber: { prefix: 'X' } }), key).toEqual([false, true, true, true]);
      expect(given({ computed: { formula: '"x"' } }), key).toEqual(none);
    }
    // A default the published configuration gives already, and one on a field they may write.
    const same = withField(text(HIDDEN, 'hidden', { defaultValue: { formula: '"x"' } }));
    expect(writes(same, same)).toEqual([true, true, true, true]);
    const own = withField(text(STATUS, 'status', { defaultValue: { formula: '"x"' } }));
    expect(writes(own, PUBLISHED, { [T]: all })).toEqual([true, true, true, true]);
    // A formula nobody writes may change, and a new field may have one.
    const sum = (formula: string) =>
      schemaOf(typeT([...FIELDS, text(SUM, 'sum', { computed: { formula } })]));
    expect(writes(sum('"a"'), sum('"b"'))).toEqual([true, true, true, true]);
    expect(writes(sum('"a"'))).toEqual([true, true, true, true]);
  });

  it('refuses a save whose default for a locked field reads another field, or is gone', () => {
    const rules: Rules = { [T]: { ...all, fields: { [HIDDEN]: 'hidden' } } };
    const [A, B] = [id(41), id(42)];
    const given = text(HIDDEN, 'hidden', { defaultValue: { formula: 'x_a & "!"' } });
    const on = (...fields: FieldDef[]) => schemaOf(typeT(fields));
    const published = on(given, text(A, 'x_a'), text(B, 'x_b'));
    const saves = (draft: SchemaView) => writes(draft, published, rules);
    const usual = [true, true, true, true];
    const noCreate = [false, true, true, true];
    expect(saves(published)).toEqual(usual);
    // What the formula does not name may change: a key, a field removed, one added.
    expect(saves(on(given, text(A, 'x_a'), text(B, 'x_c'), text(id(43), 'x_')))).toEqual(usual);
    expect(saves(on(given, text(A, 'x_a')))).toEqual(usual);
    // The keys of two fields swapped, the field it reads removed, another type of value.
    expect(saves(on(given, text(A, 'x_b'), text(B, 'x_a')))).toEqual(noCreate);
    expect(saves(on(given, text(B, 'x_b')))).toEqual(noCreate);
    expect(saves(on({ ...given, type: 'number' }, text(A, 'x_a')))).toEqual(noCreate);
    // The default dropped, alone or with its field; a locked field without one may go.
    expect(saves(on(text(HIDDEN, 'hidden'), text(A, 'x_a')))).toEqual(noCreate);
    expect(saves(on(text(A, 'x_a'), text(B, 'x_b')))).toEqual(noCreate);
    const plain = on(text(HIDDEN, 'hidden'), text(A, 'x_a'));
    expect(writes(on(text(A, 'x_a')), plain, rules)).toEqual(usual);
  });

  it('refuses a save that copies a hidden value into a field the live roles show', () => {
    const rules: Rules = { [T]: { ...all, fields: { [HIDDEN]: 'hidden' } } };
    const usual = [true, true, true, true];
    const spy = (formula: string, more: FieldDef[] = []) =>
      schemaOf(typeT([...FIELDS, ...more, text(SUM, 'sum', { computed: { formula } })]));
    const step = text(id(44), 'step', { computed: { formula: 'hidden' } });
    // A new field, a plain one, and one the published schema computes from what they see.
    expect(writes(spy('hidden'), PUBLISHED, rules)).toEqual(none);
    const plain = schemaOf(typeT([...FIELDS, text(SUM, 'sum')]));
    expect(writes(spy('hidden'), plain, rules)).toEqual(none);
    expect(writes(spy('hidden'), spy('status'), rules)).toEqual(none);
    // Through another computed field, itself unseen already or new.
    expect(writes(spy('step', [step]), spy('status', [step]), rules)).toEqual(none);
    expect(writes(spy('step', [step]), PUBLISHED, rules)).toEqual(none);
    // Hidden live already, over nothing hidden, or for somebody who sees everything.
    expect(writes(spy('hidden'), spy('hidden'), rules)).toEqual(usual);
    expect(writes(spy('status'), plain, rules)).toEqual(usual);
    expect(writes(spy('hidden'), plain, { [T]: all })).toEqual(usual);
    // A number dated by a hidden field is given on create only.
    const day = text(id(45), 'day', { type: 'date' });
    const numbered = (more: Partial<FieldDef>) =>
      schemaOf(typeT([...FIELDS, day, text(SUM, 'no', more)]));
    const auto = { autoNumber: { pattern: '{YYYY}-{0000}', dateFieldId: day.id } };
    const noDay: Rules = { [T]: { ...all, fields: { [day.id]: 'hidden' } } };
    expect(writes(numbered(auto), numbered({}), noDay)).toEqual([false, true, true, true]);
    expect(writes(numbered(auto), numbered(auto), noDay)).toEqual(usual);
  });

  it('refuses a save that a rule of the draft judges by a hidden field', () => {
    const ruled = (check: string, fields = FIELDS) =>
      schemaOf(typeT(fields, { rules: [{ id: id(60), check, message: { en: 'No.' } }] }));
    expect(writes(ruled('hidden = "a"'))).toEqual(none);
    expect(writes(ruled('status = "a"'))).toEqual([true, true, true, true]);
    // The published rule itself holds as it does live; a changed one asks something else.
    const published = ruled('hidden = "a"');
    expect(writes(published, published)).toEqual([true, true, true, true]);
    expect(writes(ruled('hidden = "b"'), published)).toEqual(none);
    // The same text over another field: the draft gave the hidden field the key it reads.
    const swapped = FIELDS.map((f) =>
      f.id === STATUS ? { ...f, key: 'was' } : f.id === HIDDEN ? { ...f, key: 'status' } : f,
    );
    expect(writes(ruled('status = "a"', swapped), ruled('status = "a"'))).toEqual(none);
  });
});

describe('resolveConfig with the access of a preview', () => {
  const en = (t: string) => ({ en: t });
  const doc = (rules: Rules) => ({
    schemaVersion: 2,
    objects: [
      {
        id: T,
        kind: 'record_type',
        key: 'x_t',
        rev: 1,
        body: { name: en('T'), pluralName: en('T'), storage: 'json' },
      },
      {
        id: STATUS,
        kind: 'field',
        key: 'x_status',
        rev: 1,
        body: { typeId: T, name: en('S'), order: 1, type: 'text' },
      },
      {
        id: HIDDEN,
        kind: 'field',
        key: 'x_hidden',
        rev: 1,
        body: { typeId: T, name: en('H'), order: 2, type: 'text' },
      },
      { id: R, kind: 'role', key: 'x_r', rev: 1, body: { name: en('R'), grants: {}, rules } },
    ],
  });
  const resolved = (draft: Rules, live: Rules) => {
    const roles = [draft, live].map((rules): RoleDef => ({ id: R, grants: {}, rules }));
    const member = { id: USER, orgUnits: [id(50)] };
    const [d, l] = roles.map((r) => buildAccessPolicy([r], member)) as [AccessPolicy, AccessPolicy];
    const policy = limitedPolicy(
      { policy: d, schema: PUBLISHED },
      { policy: l, schema: PUBLISHED },
    );
    const input = { layers: [], doc: doc(draft), features: [] };
    return resolveConfig(input, [R], { id: USER }, { policy, roles }).recordTypes[0];
  };

  it('names no field and no action beyond the policy, export included', () => {
    const live: Rules = {
      [T]: { read: allow, actions: { export: deny }, fields: { [HIDDEN]: 'hidden' } },
    };
    const t = resolved({ [T]: all }, live);
    expect(t?.fields.map((f) => f.id)).toEqual([STATUS]);
    expect(t?.access).toEqual({
      read: allow,
      create: deny,
      update: deny,
      delete: deny,
      export: deny,
    });
  });

  it('never gives the browser the attributes a live rule stands for', () => {
    const when = {
      v: 1 as const,
      root: { op: 'in' as const, left: { field: STATUS }, right: [{ var: 'user.orgUnits' }] },
    } as unknown as NonNullable<Rules[string]['read']>['when'];
    const t = resolved({ [T]: all }, { [T]: { read: { allow: true, ...(when ? { when } : {}) } } });
    expect(t?.access.read).toEqual({ allow: true, opaque: true });
    expect(JSON.stringify(t)).not.toContain(id(50));
  });
});
