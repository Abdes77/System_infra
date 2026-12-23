// The decisions of the record type and field editors, and the navigation tree operations, apart
// from the screen: each result is checked against the real `applyOps` and `stackIssues`.
import {
  applyOps,
  type ConfigDoc,
  DEFAULT_CONFIG_LIMITS,
  effectiveConfig,
  type LiveObject,
  stackIssues,
} from '@erp/config';
import { schemaIssues } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import {
  addOps,
  buildNav,
  indentOps,
  moveOps,
  outdentOps,
  placeOps,
  removeOps,
} from '../../src/nav-editor/tree.ts';
import {
  addFieldOps,
  addTypeOps,
  draftOf,
  emptyDraft,
  fieldIssues,
  freeKey,
  removeFieldOps,
  slug,
  typePagesOps,
  typesOf,
  updateFieldOps,
} from '../../src/schema-editor/model.ts';
import {
  ADMIN,
  COMPANY,
  id,
  layer,
  NAV_COMPANIES,
  NAV_HOME,
  NAV_SALES,
  SALES,
} from './helpers.tsx';

const EMPTY: ConfigDoc = { schemaVersion: 1, objects: [] };
const target = (doc: ConfigDoc) => ({
  owner: 'tenant' as const,
  layers: [layer],
  base: EMPTY,
  doc,
});
const stack = (doc: ConfigDoc) => ({ layers: [layer], doc });
const objects = (doc: ConfigDoc): LiveObject[] => effectiveConfig(stack(doc)).objects;

describe('navigation operations', () => {
  const tree = () => buildNav(objects(EMPTY));

  it('builds the tree from the live items, ordered', () => {
    expect(tree().map((n) => n.key)).toEqual(['nav_home', 'nav_sales']);
    expect(tree()[1]?.children.map((n) => n.key)).toEqual(['nav_companies']);
  });

  it('moves an item down: the template items become overrides with new orders', () => {
    const ops = moveOps(tree(), NAV_HOME, 1);
    expect(ops?.map((o) => (o.op === 'update' ? o.id : ''))).toEqual([NAV_SALES, NAV_HOME]);
    const doc = applyOps(target(EMPTY), ops ?? []);
    expect(buildNav(objects(doc)).map((n) => n.key)).toEqual(['nav_sales', 'nav_home']);
    expect(stackIssues(stack(doc))).toEqual([]);
    expect(moveOps(tree(), NAV_HOME, -1)).toBeUndefined();
  });

  it('nests under the item above and moves out again, after the old parent', () => {
    const nested = applyOps(target(EMPTY), indentOps(tree(), NAV_SALES) ?? []);
    const t = buildNav(objects(nested));
    expect(t.map((n) => n.key)).toEqual(['nav_home']);
    expect(t[0]?.children.map((n) => n.key)).toEqual(['nav_sales']);
    expect(t[0]?.children[0]?.children.map((n) => n.key)).toEqual(['nav_companies']);
    expect(stackIssues(stack(nested))).toEqual([]);

    const out = applyOps(target(nested), outdentOps(t, NAV_SALES) ?? []);
    expect(buildNav(objects(out)).map((n) => n.key)).toEqual(['nav_home', 'nav_sales']);
    expect(outdentOps(buildNav(objects(out)), NAV_HOME)).toBeUndefined();
  });

  it('refuses a place inside the item itself and a place deeper than the depth limit', () => {
    expect(placeOps(tree(), NAV_SALES, NAV_COMPANIES, 0)).toBeUndefined();
    let doc = EMPTY;
    let parent: string | undefined;
    for (let level = 1; level <= DEFAULT_CONFIG_LIMITS.navDepth; level++) {
      const item = id(500 + level);
      doc = applyOps(
        target(doc),
        addOps(buildNav(objects(doc)), {
          id: item,
          label: { en: `L${level}` },
          ...(parent ? { parentId: parent } : {}),
        }) ?? [],
      );
      parent = item;
    }
    expect(
      addOps(buildNav(objects(doc)), {
        id: id(510),
        label: { en: 'Deep' },
        parentId: parent as string,
      }),
    ).toBeUndefined();
    // A raised limit allows the place; a lowered one refuses an earlier level.
    const place = { id: id(510), label: { en: 'Deep' }, parentId: parent as string };
    expect(addOps(buildNav(objects(doc)), place, undefined, 12)).toBeDefined();
    expect(
      addOps(buildNav(objects(doc)), { ...place, parentId: id(502) }, undefined, 2),
    ).toBeUndefined();
  });

  it('adds a link at the end, and removes an item with everything below it', () => {
    const doc = applyOps(
      target(EMPTY),
      addOps(tree(), { id: id(600), label: { en: 'More' }, pageId: id(20) }) ?? [],
    );
    const added = objects(doc).find((o) => o.id === id(600));
    expect(added).toMatchObject({ kind: 'nav_item', body: { order: 30, pageId: id(20) } });
    expect(added?.key).toMatch(/^x_nav_[0-9a-f]{12}$/);
    const gone = applyOps(target(doc), removeOps(buildNav(objects(doc)), NAV_SALES));
    expect(buildNav(objects(gone)).map((n) => n.key)).toEqual(['nav_home', added?.key]);
    expect(stackIssues(stack(gone))).toEqual([]);
  });
});

describe('record types and fields', () => {
  const roles = () => objects(EMPTY).filter((o) => o.kind === 'role');

  it('proposes keys from labels', () => {
    expect(slug('Employees')).toBe('employees');
    expect(slug('Café (cm)')).toBe('cafe_cm');
    expect(slug('2nd')).toBe('k_2nd');
    expect(slug('')).toBe('');
  });

  it('creates a json record type and gives the roles that customize all four actions', () => {
    const doc = applyOps(
      target(EMPTY),
      addTypeOps(
        {
          id: id(700),
          shortKey: 'project',
          name: { en: 'Project' },
          pluralName: { en: 'Projects' },
        },
        roles(),
      ),
    );
    const type = objects(doc).find((o) => o.id === id(700));
    expect(type).toMatchObject({ key: 'x_project', body: { storage: 'json' } });
    const admin = objects(doc).find((o) => o.id === ADMIN);
    expect(admin?.kind === 'role' && Object.keys(admin.body.rules)).toEqual([COMPANY, id(700)]);
    const sales = objects(doc).find((o) => o.id === SALES);
    expect(sales?.kind === 'role' && sales.body.rules).toEqual({});
    expect(stackIssues(stack(doc))).toEqual([]);
  });

  it('adds a field to a template record type as an own object, and labels a type of its own', () => {
    const company = typesOf(objects(EMPTY), new Set())[0];
    const draft = { ...emptyDraft('number'), shortKey: 'employees', name: { en: 'Employees' } };
    const doc = applyOps(target(EMPTY), addFieldOps(company as never, id(701), draft));
    const added = doc.objects.find((o) => o.id === id(701));
    expect(added).toMatchObject({
      key: 'x_employees',
      body: { typeId: COMPANY, type: 'number', order: 20 },
    });
    expect(added && 'base' in added).toBe(false);
    expect(doc.objects).toHaveLength(1);
    expect(stackIssues(stack(doc))).toEqual([]);

    const own = applyOps(
      target(EMPTY),
      addTypeOps({ id: id(702), shortKey: 'p', name: { en: 'P' }, pluralName: { en: 'Ps' } }, []),
    );
    const type = typesOf(objects(own), new Set([id(702)])).find((t) => t.id === id(702));
    const text = { ...emptyDraft('text'), shortKey: 'title', name: { en: 'Title' } };
    const ops = addFieldOps(type as never, id(703), text);
    expect(ops).toHaveLength(2);
    const both = applyOps(target(own), ops);
    expect(objects(both).find((o) => o.id === id(702))).toMatchObject({
      body: { labelFieldId: id(703) },
    });
    expect(stackIssues(stack(both))).toEqual([]);
  });

  it('checks a field before it is sent', () => {
    const taken = new Set(['name']);
    const base = { ...emptyDraft('text'), shortKey: 'x', name: { en: 'X' } };
    expect(fieldIssues(base, 'add', taken)).toEqual([]);
    expect(fieldIssues({ ...base, name: { en: ' ' } }, 'add', taken)).toEqual(['name']);
    expect(fieldIssues({ ...base, shortKey: 'Bad Key' }, 'add', taken)).toEqual(['key']);
    expect(fieldIssues({ ...base, shortKey: 'name' }, 'add', new Set(['x_name']))).toEqual([
      'keyTaken',
    ]);
    expect(fieldIssues({ ...base, shortKey: '' }, 'edit', taken)).toEqual([]);
    const choice = { ...base, type: 'choice' as const };
    expect(fieldIssues(choice, 'add', taken)).toEqual(['options']);
    expect(
      fieldIssues(
        {
          ...choice,
          options: [
            { id: 'a', label: { en: 'A' } },
            { id: 'a', label: { en: 'B' } },
          ],
        },
        'add',
        taken,
      ),
    ).toEqual(['optionIdTaken']);
    expect(
      fieldIssues({ ...choice, options: [{ id: 'a b', label: { en: '' } }] }, 'add', taken).sort(),
    ).toEqual(['optionId', 'optionLabel']);
    expect(fieldIssues({ ...base, type: 'reference' }, 'add', taken)).toEqual(['target']);
  });

  it('takes the option ids the record model takes, dots between characters included', () => {
    const TYPE = id(702);
    const issuesOf = (option: string) => {
      const options = [{ id: option, label: { en: 'A' } }];
      const draft = { ...emptyDraft('choice'), shortKey: 'x', name: { en: 'X' }, options };
      const fields = [{ id: id(703), key: 'x_x', type: 'choice' as const, options }];
      const type = { id: TYPE, key: 'x_t', storage: 'json' as const, fields };
      return {
        editor: fieldIssues(draft, 'add', new Set()),
        model: schemaIssues({ types: [type] }).map((i) => i.code),
      };
    };
    const good = ['a', 'a_b-C1', 'x'.repeat(64), 'a.b', 'bs.assets.cash', `a.${'b'.repeat(62)}`];
    for (const option of good) {
      expect([option, issuesOf(option)]).toEqual([option, { editor: [], model: [] }]);
    }
    const bad = ['', '.', '.a', 'a.', 'a..b', 'a b', 'a/b', 'x'.repeat(65), `a.${'b'.repeat(63)}`];
    for (const option of bad) {
      const refused = { editor: ['optionId'], model: ['invalid_options'] };
      expect([option, issuesOf(option)]).toEqual([option, refused]);
    }
  });

  it('changes a field whole (label, options) and removes it, clearing the label field', () => {
    const company = typesOf(objects(EMPTY), new Set())[0];
    const field = company?.fields[0];
    const change = updateFieldOps(company as never, field as never, {
      shortKey: 'name',
      type: 'text',
      name: { en: 'Title' },
      required: false,
      options: [],
      targetTypeId: '',
    });
    const doc = applyOps(target(EMPTY), change);
    expect(doc.objects[0]).toMatchObject({
      base: { layer: layer.templateId },
      body: { name: { en: 'Title' }, order: 10 },
    });
    expect((doc.objects[0] as { body: { required?: boolean } }).body.required).toBeUndefined();
    const removed = applyOps(target(EMPTY), removeFieldOps(company as never, field?.id as string));
    expect(removed.objects.find((o) => o.id === field?.id)).toMatchObject({ removed: true });
    expect(objects(removed).find((o) => o.id === COMPANY)).toMatchObject({ kind: 'record_type' });
    expect(stackIssues(stack(removed))).toEqual([]);
  });

  it('keeps the target and the options of a multiReference field when it is changed', () => {
    // A multiReference field written by configuration (the editor does not offer the type yet).
    const field = {
      id: id(710),
      kind: 'field' as const,
      key: 'x_related',
      body: {
        typeId: COMPANY,
        type: 'multiReference' as const,
        name: { en: 'Related' },
        order: 50,
        targetTypeId: COMPANY,
        onDelete: 'block' as const,
      },
    };
    const own = applyOps(target(EMPTY), [{ op: 'add', object: field }]);
    expect(stackIssues(stack(own))).toEqual([]);
    const company = typesOf(objects(own), new Set()).find((t) => t.id === COMPANY);
    const draft = { ...draftOf('related', field.body), name: { en: 'Linked companies' } };
    const changed = applyOps(target(own), updateFieldOps(company as never, field, draft));
    expect(objects(changed).find((o) => o.id === id(710))).toMatchObject({
      body: { name: { en: 'Linked companies' }, targetTypeId: COMPANY, onDelete: 'block' },
    });
    expect(stackIssues(stack(changed))).toEqual([]);
  });

  it('keeps the tags of a field when it is saved; the editor offers no control for them (T12DS01)', () => {
    // A field whose tags were written by configuration: the editor saves it with its tags.
    const field = {
      id: id(720),
      kind: 'field' as const,
      key: 'x_salary',
      body: {
        typeId: COMPANY,
        type: 'number' as const,
        name: { en: 'Salary' },
        order: 60,
        tags: ['financial', 'personal', 'payroll_2026'],
      },
    };
    const own = applyOps(target(EMPTY), [{ op: 'add', object: field }]);
    expect(stackIssues(stack(own))).toEqual([]);
    const company = typesOf(objects(own), new Set()).find((t) => t.id === COMPANY);
    const draft = { ...draftOf('salary', field.body), name: { en: 'Pay' }, required: true };
    const ops = updateFieldOps(company as never, field, draft);
    expect(ops).toEqual([
      {
        op: 'update',
        id: id(720),
        body: { ...field.body, name: { en: 'Pay' }, required: true },
      },
    ]);
    const changed = applyOps(target(own), ops);
    expect(stackIssues(stack(changed))).toEqual([]);
    expect(objects(changed).find((o) => o.id === id(720))?.body).toEqual({
      ...field.body,
      name: { en: 'Pay' },
      required: true,
    });
  });

  it('builds a list page and a form page that pass the soundness rules', () => {
    const company = typesOf(objects(EMPTY), new Set())[0] as never;
    const ids = { list: id(710), form: id(711), listNode: id(712), formNode: id(713) };
    const doc = applyOps(
      target(EMPTY),
      typePagesOps(
        company,
        ids,
        { list: { en: 'Companies' }, form: { en: 'New Company' } },
        { list: 1, form: 1 },
        new Set(['x_company_list']),
      ),
    );
    const list = objects(doc).find((o) => o.id === ids.list);
    expect(list?.key).toMatch(/^x_company_list_[0-9a-f]{5}$/);
    expect(objects(doc).find((o) => o.id === ids.form)?.key).toBe('x_company_new');
    expect(stackIssues(stack(doc))).toEqual([]);
    expect(freeKey('x_a', id(1), new Set())).toBe('x_a');
  });
});
