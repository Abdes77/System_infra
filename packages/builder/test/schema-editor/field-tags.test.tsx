// The tags of a field in the field editor (TUI02S06): editable only with `access.tags`, the
// built-in ones, the workspace's others and new ones, the limits, and what a change does to the
// roles whose rules name them.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import type { DraftOp, FieldBody, RoleBody } from '@erp/config';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Builder, type BuilderApi } from '../../src/index.tsx';
import { tagOf, tagTouches } from '../../src/schema-editor/model.ts';
import { click, i18n, type Mounted, mount, setValue } from '../forms/helpers.tsx';
import {
  ADMIN,
  byName,
  COMPANY,
  id,
  live,
  memorySource,
  NAME_FIELD,
  SALES,
  type Source,
  settle,
} from './helpers.tsx';

const registry = createRegistry();
registerStandardBlocks(registry);
const PHONE = id(600);

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

const all = { read: { allow: true }, create: { allow: true }, update: { allow: true } };
const roleOp = (roleId: string, name: string, extra: Partial<RoleBody>): DraftOp => ({
  op: 'update',
  id: roleId,
  body: { name: { en: name }, grants: {}, rules: { [COMPANY]: all }, ...extra },
});

async function withPhone(body: Partial<FieldBody> = {}, roles: DraftOp[] = []) {
  const source = memorySource();
  const add: DraftOp = {
    op: 'add',
    object: {
      id: PHONE,
      kind: 'field',
      key: 'x_phone',
      body: { typeId: COMPANY, type: 'phone', name: { en: 'Phone' }, order: 20, ...body },
    },
  };
  await source.apply(await source.load(), [add, ...roles]);
  return source;
}

async function open(source: Source, features = ['access.tags']) {
  view = mount();
  const api = { me: { get: async () => ({ features: ['core', 'builder', ...features] }) } };
  await view.render(
    <Builder api={api as unknown as BuilderApi} registry={registry} source={source} />,
  );
  await settle();
  const tab = [...view.host.querySelectorAll('nav button')].find((b) => b.textContent === 'Data');
  await click(tab);
  await click(view.host.querySelector('[data-type-key="company"]'));
  await click(byName(view.host, 'Change field Phone'));
  await settle();
  return view.host.querySelector('[data-slot="field-form"]') as HTMLElement;
}

const button = (root: ParentNode, name: string) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent === name);
const check = (root: ParentNode, name: string) =>
  [...root.querySelectorAll('label')]
    .find((l) => l.textContent === name)
    ?.querySelector('input') as HTMLInputElement;
const addBox = (form: ParentNode) =>
  form.querySelector(
    `[id="${[...form.querySelectorAll('label')].find((l) => l.textContent === 'Add a tag')?.htmlFor}"]`,
  ) as HTMLInputElement;
const addTag = async (form: ParentNode, label: string) => {
  await setValue(addBox(form), label);
  await click(button(form, 'Add tag'));
};
const said = (form: ParentNode) =>
  [...form.querySelectorAll('[data-slot="tag-touches"] p')].map((p) => p.textContent);
const problem = (form: ParentNode) =>
  form.querySelector('[data-slot="field-tags"] [role="alert"]')?.textContent ?? '';
const problems = (form: ParentNode) =>
  [...form.querySelectorAll('[data-slot="field-tags"] [role="alert"] li')].map(
    (li) => li.textContent,
  );
const save = async (form: ParentNode, source: Source) => {
  await click(button(form, 'Save field'));
  await settle();
  return live(source).find((o) => o.id === PHONE)?.body as FieldBody;
};
const many = (n: number) => Array.from({ length: n }, (_, i) => `t${i}`);

describe('tags of a field', () => {
  it('turns a label into a tag, shows both and stores the tag', async () => {
    const source = await withPhone();
    const form = await open(source);
    await setValue(addBox(form), 'Salary data');
    const preview = () => form.querySelector('[data-slot="tag-preview"]')?.textContent;
    expect(preview()).toBe('“Salary data” will be saved as salary_data.');
    await click(button(form, 'Add tag'));
    expect(preview()).toBe('Added “Salary data” as salary_data.');
    await click(check(form, 'Personal data'));
    expect((await save(form, source)).tags).toEqual(['salary_data', 'personal']);
  });

  it('adds with Enter and offers the tags used elsewhere in the workspace', async () => {
    const source = await withPhone({}, [
      roleOp(SALES, 'Sales', { tagRules: { payroll: 'hidden' } }),
    ]);
    const form = await open(source);
    await click(button(form, 'Add payroll'));
    await setValue(addBox(form), 'Extra');
    await act(async () => {
      addBox(form).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect((await save(form, source)).tags).toEqual(['payroll', 'extra']);
  });

  it('refuses a bad name at the box and keeps what was typed', async () => {
    const form = await open(await withPhone());
    for (const bad of ['1st', '!!!', 'x'.repeat(41)]) {
      await addTag(form, bad);
      expect(problem(form)).toContain('A tag starts with a letter');
      expect(addBox(form).value).toBe(bad);
    }
    expect(tagOf('x'.repeat(40))).toBe('x'.repeat(40));
    expect(tagOf('Données privées')).toBe('donnees_privees');
  });

  it('takes a 20th tag and refuses the 21st at the box', async () => {
    const source = await withPhone({ tags: many(19) });
    const form = await open(source);
    await addTag(form, 'twentieth');
    expect(problem(form)).toBe('');
    await addTag(form, 'one more');
    expect(problem(form)).toBe('A field has at most 20 tags. Remove one first.');
    await click(check(form, 'Secret'));
    expect(check(form, 'Secret').checked).toBe(false);
    expect((await save(form, source)).tags).toHaveLength(20);
  });

  it('says it at the tags when two people together set too many, and saves once enough are gone', async () => {
    const source = await withPhone({ tags: many(18) });
    const form = await open(source);
    await addTag(form, 'mine');
    await setValue(addBox(form), '1st');
    await click(button(form, 'Add tag'));
    expect(addBox(form).getAttribute('aria-invalid')).toBe('true');
    // Somebody else adds two meanwhile: the save is refused and their tags join these.
    const now = await source.load();
    const body = live(source).find((o) => o.id === PHONE)?.body as FieldBody;
    await source.apply(now, [
      { op: 'update', id: PHONE, body: { ...body, tags: [...many(18), 'one', 'two'] } },
    ]);
    // A browser takes the focus from a button that is switched off; jsdom does not.
    (document.activeElement as HTMLElement | null)?.blur();
    expect((await save(form, source)).tags).toHaveLength(20);
    // The button stays off, so the focus goes to where the tags can be removed, never to the page.
    expect(document.activeElement).toBe(form.querySelector('[data-slot="field-tags"]'));
    expect(byName(form, 'Remove tag mine')).toBeTruthy();
    expect(byName(form, 'Remove tag two')).toBeTruthy();
    // Both are said: the box is still marked for the name it holds.
    const tooMany = 'This field has more than 20 tags. Remove tags until 20 are left, then save.';
    expect(problems(form)).toEqual([
      tooMany,
      'A tag starts with a letter and has at most 40 letters (a to z), digits or underscores.',
    ]);
    expect(addBox(form).getAttribute('aria-invalid')).toBe('true');
    await setValue(addBox(form), '');
    expect(problem(form)).toBe(tooMany);
    expect(button(form, 'Save field')?.disabled).toBe(true);
    await click(byName(form, 'Remove tag t0'));
    expect(problem(form)).toBe('');
    expect((await save(form, source)).tags).toEqual([...many(18).slice(1), 'one', 'two', 'mine']);
  });

  it('moves the focus to the next tag when one is removed, then to the box', async () => {
    const form = await open(await withPhone({ tags: ['a', 'b'] }));
    await click(byName(form, 'Remove tag a'));
    expect(document.activeElement).toBe(byName(form, 'Remove tag b'));
    await click(byName(form, 'Remove tag b'));
    expect(document.activeElement).toBe(addBox(form));
  });

  it('takes the name of a built-in tag for that tag, never for a second one', async () => {
    const source = await withPhone({}, [
      roleOp(SALES, 'Sales', { tagRules: { personal: 'hidden' } }),
    ]);
    const form = await open(source);
    await setValue(addBox(form), ' personal Data ');
    expect(form.querySelector('[data-slot="tag-preview"]')?.textContent).toBe(
      '“personal Data” will be saved as personal.',
    );
    await click(button(form, 'Add tag'));
    expect(check(form, 'Personal data').checked).toBe(true);
    expect(said(form)).toEqual(['Sales will no longer see this field.']);
    expect((await save(form, source)).tags).toEqual(['personal']);
  });

  it('moves the focus to the next suggestion when one is added, then to the box', async () => {
    const form = await open(
      await withPhone({}, [roleOp(SALES, 'Sales', { tagRules: { a: 'hidden', b: 'hidden' } })]),
    );
    const add = async (name: string) => {
      button(form, name)?.focus();
      await click(button(form, name));
    };
    await add('Add a');
    expect(document.activeElement).toBe(button(form, 'Add b'));
    await add('Add b');
    expect(document.activeElement).toBe(addBox(form));
  });

  it('without access.tags shows the tags as text and keeps them', async () => {
    const source = await withPhone({ tags: ['personal', 'salary_data'] });
    const form = await open(source, ['access.rules', 'org.units']);
    expect(form.querySelector('[data-slot="field-tags"]')?.textContent).toBe(
      'Tags: Personal data, salary_data',
    );
    expect(
      form.querySelector('[data-slot="field-tags"] input, [data-slot="field-tags"] button'),
    ).toBeNull();
    expect((await save(form, source)).tags).toEqual(['personal', 'salary_data']);
  });

  it('says where a field is computed that it carries the tags it reads', async () => {
    const form = await open(await withPhone({ computed: { formula: '"x"' } }));
    expect(form.querySelector('[data-slot="tags-computed"]')?.textContent).toContain(
      'tags of the fields it reads',
    );
  });
});

describe('the form of a field in the row below it', () => {
  const change = () => byName(view?.host as HTMLElement, 'Change field Phone');

  it('names its field, takes the focus, and gives it back when it closes', async () => {
    const source = await withPhone();
    let form = await open(source);
    const heading = form.querySelector('h3');
    expect(heading?.textContent).toBe('Change field Phone');
    expect(form.getAttribute('aria-labelledby')).toBe(heading?.id);
    expect(document.activeElement).toBe(heading);
    await click(button(form, 'Cancel'));
    expect(document.activeElement).toBe(change());
    await click(change());
    form = view?.host.querySelector('[data-slot="field-form"]') as HTMLElement;
    await save(form, source);
    expect(view?.host.querySelector('[data-slot="field-form"]')).toBeNull();
    expect(document.activeElement).toBe(change());
  });

  it('says at the form that a refused change was not saved, and keeps what was chosen', async () => {
    const source = await withPhone();
    const form = await open(source);
    await click(check(form, 'Secret'));
    source.refuse = true;
    (document.activeElement as HTMLElement | null)?.blur();
    expect((await save(form, source)).tags).toBeUndefined();
    const alert = () => form.querySelector(':scope > [role="alert"]')?.textContent ?? '';
    expect(alert()).toContain('The field was not saved.');
    expect(check(form, 'Secret').checked).toBe(true);
    expect(document.activeElement).toBe(button(form, 'Save field'));
    source.refuse = false;
    expect((await save(form, source)).tags).toEqual(['secret']);
    expect(view?.host.querySelector('[data-slot="field-form"]')).toBeNull();
  });

  it('gives the focus back once: a later save takes it from nobody', async () => {
    const source = await withPhone();
    await source.apply(source.state(), [
      {
        op: 'add',
        object: {
          id: id(601),
          kind: 'field',
          key: 'x_fax',
          body: { typeId: COMPANY, type: 'phone', name: { en: 'Fax' }, order: 30 },
        },
      },
    ]);
    const form = await open(source);
    await click(check(form, 'Secret'));
    source.refuse = true;
    (document.activeElement as HTMLElement | null)?.blur();
    await save(form, source);
    expect(document.activeElement).toBe(button(form, 'Save field'));
    // The person leaves the button, and another change of the draft is written.
    (document.activeElement as HTMLElement).blur();
    source.refuse = false;
    // Slow enough that the builder is drawn while it saves.
    const apply = source.apply;
    source.apply = async (now, ops) => {
      await new Promise((r) => setTimeout(r, 10));
      return apply(now, ops);
    };
    vi.stubGlobal('confirm', () => true);
    await click(byName(view?.host as HTMLElement, 'Remove field Fax'));
    vi.unstubAllGlobals();
    await settle();
    expect(byName(view?.host as HTMLElement, 'Remove field Fax')).toBeNull();
    expect(form.isConnected).toBe(true);
    expect(form.textContent).toContain('The field was not saved.');
    expect(document.activeElement).toBe(document.body);
  });

  // `held`: the answer comes before the browser took the focus from the button that is now disabled.
  it.each([
    ['', false],
    [', also while the disabled button still has the focus', true],
  ])('that adds one goes to the key when somebody else took it meanwhile%s', async (_, held) => {
    const source = memorySource();
    view = mount();
    const api = { me: { get: async () => ({ features: ['core', 'builder'] }) } };
    await view.render(
      <Builder api={api as unknown as BuilderApi} registry={registry} source={source} />,
    );
    await settle();
    const { host } = view;
    await click([...host.querySelectorAll('nav button')].find((b) => b.textContent === 'Data'));
    await click(host.querySelector('[data-type-key="company"]'));
    await click(button(host, 'Add a field'));
    const form = host.querySelector('[data-slot="field-form"]') as HTMLElement;
    const label = [...form.querySelectorAll('label')].find((l) => l.textContent === 'Short key');
    const key = form.querySelector(`[id="${label?.htmlFor}"]`) as HTMLInputElement;
    await setValue(byName(form, 'Text in en') ?? form.querySelector('input'), 'Phone');
    expect(key.value).toBe('phone');
    // The same key, by somebody else.
    await source.apply(await source.load(), [
      {
        op: 'add',
        object: {
          id: PHONE,
          kind: 'field',
          key: 'x_phone',
          body: { typeId: COMPANY, type: 'phone', name: { en: 'Phone' }, order: 20 },
        },
      },
    ]);
    (document.activeElement as HTMLElement | null)?.blur();
    if (held) button(form, 'Add field')?.focus();
    await click(button(form, 'Add field'));
    await settle();
    expect(button(form, 'Add field')?.disabled).toBe(true);
    expect(document.activeElement).toBe(key);
    expect(key.getAttribute('aria-invalid')).toBe('true');
  });

  it('is never contradicted by what the page says about a draft that moved', () => {
    // Only what was changed on a page goes when the draft moved; the form keeps what it holds.
    expect(i18n.t('builder:draftMoved')).toBe(
      'The draft was changed meanwhile, so your last change was not saved. Changes on pages that were not saved yet are gone.',
    );
    expect(i18n.t('builder:data.field.refused')).toBe(
      'The field was not saved. What you entered in this form is still here; the message at the top of the page says why.',
    );
  });
});

describe('what a tag touches', () => {
  it('names the role whose own tag rule hides the field, and again when it is taken off', async () => {
    const source = await withPhone({}, [
      roleOp(SALES, 'Sales', { tagRules: { personal: 'hidden' } }),
    ]);
    const form = await open(source);
    await click(check(form, 'Personal data'));
    expect(said(form)).toEqual(['Sales will no longer see this field.']);
    await click(check(form, 'Personal data'));
    expect(said(form)).toEqual([]);
    await click(check(form, 'Personal data'));
    await save(form, source);
    await click(byName(view?.host as HTMLElement, 'Change field Phone'));
    const again = view?.host.querySelector('[data-slot="field-form"]') as HTMLElement;
    await click(check(again, 'Personal data'));
    expect(said(again)).toEqual(['Sales will see this field again.']);
  });

  it('names the calculated fields that open with it, and none that stay as they were', async () => {
    const calculated = (fieldId: string, key: string, formula: string, extra = {}): DraftOp => ({
      op: 'add',
      object: {
        id: fieldId,
        kind: 'field',
        key,
        body: {
          typeId: COMPANY,
          type: 'text',
          name: { en: key },
          order: 30,
          computed: { formula },
          ...extra,
        },
      },
    });
    const source = await withPhone({ type: 'text', tags: ['personal'] }, [
      calculated(id(601), 'x_line', 'x_phone & "!"'),
      // Reads nothing of it, and one with a tag of its own that the role may not see either.
      calculated(id(602), 'x_other', '"x"'),
      calculated(id(603), 'x_kept', 'x_phone & "?"', { tags: ['financial'] }),
      roleOp(SALES, 'Sales', { tagRules: { personal: 'hidden', financial: 'hidden' } }),
      roleOp(ADMIN, 'Admin', {}),
    ]);
    const form = await open(source);
    expect(said(form)).toEqual([]);
    await click(check(form, 'Personal data'));
    expect(said(form)).toEqual([
      'Sales will see this field again.',
      'Sales will see these fields again, which are made from this one: x_line.',
    ]);
    await click(check(form, 'Personal data'));
    expect(said(form)).toEqual([]);
  });

  it('follows the tag rule of the record type', async () => {
    const source = await withPhone({}, [
      roleOp(SALES, 'Sales', {
        rules: { [COMPANY]: { ...all, tags: { financial: 'readonly' } } },
      }),
    ]);
    const form = await open(source);
    await click(check(form, 'Financial data'));
    expect(said(form)).toEqual(['Sales will no longer change this field.']);
  });

  it('says nothing where an explicit entry stays stricter', async () => {
    const source = await withPhone({ tags: ['personal'] }, [
      roleOp(SALES, 'Sales', {
        rules: { [COMPANY]: { ...all, fields: { [PHONE]: 'hidden' } } },
        tagRules: { personal: 'readonly' },
      }),
    ]);
    const form = await open(source);
    await click(check(form, 'Personal data'));
    expect(said(form)).toEqual([]);
  });

  it('says nothing for a tag no role has a rule for', async () => {
    const form = await open(await withPhone({}, [roleOp(ADMIN, 'Admin', {})]));
    await click(check(form, 'Secret'));
    expect(said(form)).toEqual([]);
  });

  it('judges added, loosened and computed fields from the roles alone', () => {
    const role = (body: Partial<RoleBody>) => [
      {
        id: SALES,
        kind: 'role' as const,
        key: 'sales',
        rev: 1,
        body: { name: { en: 'Sales' }, grants: {}, rules: { [COMPANY]: all }, ...body },
      },
    ];
    const effects = (...args: Parameters<typeof tagTouches>) =>
      tagTouches(...args).map((x) => x.effect);
    const hide = role({ tagRules: { a: 'hidden', b: 'readonly' } });
    expect(effects(hide as never, COMPANY, undefined, [], ['a'])).toEqual(['willHide']);
    expect(effects(hide as never, COMPANY, undefined, [], ['b'])).toEqual(['willLock']);
    expect(effects(hide as never, COMPANY, NAME_FIELD, ['a', 'b'], ['b'])).toEqual([
      'visibleReadonly',
    ]);
    expect(effects(hide as never, COMPANY, NAME_FIELD, ['b'], [])).toEqual(['writable']);
    expect(effects(hide as never, COMPANY, NAME_FIELD, ['a'], [], true)).toEqual([]);
    // A role that reads nothing of the type is not named; read-only means nothing to a reader.
    expect(
      effects(
        role({ rules: {}, tagRules: { a: 'hidden' } }) as never,
        COMPANY,
        NAME_FIELD,
        [],
        ['a'],
      ),
    ).toEqual([]);
    const reader = role({
      rules: { [COMPANY]: { read: { allow: true } } },
      tagRules: { b: 'readonly' },
    });
    expect(effects(reader as never, COMPANY, NAME_FIELD, [], ['b'])).toEqual([]);
  });
});
