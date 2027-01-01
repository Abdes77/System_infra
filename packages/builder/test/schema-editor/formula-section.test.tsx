// The formula settings of the field form (QU05.23 to QU05.29 and .38): computed value, default,
// show when, number pattern and index. The API is the app's own oRPC client with only its link
// faked, and the draft is the memory source that applies the operations as the server does.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import type { DraftOp, FieldBody, GrantKey, Grants } from '@erp/config';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { FIELD_TYPE_KEYS } from '@erp/records/model';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { allGrants, Builder, type BuilderApi, noGrants } from '../../src/index.tsx';
import { FieldForm } from '../../src/schema-editor/FieldForm.tsx';
import {
  addFieldOps,
  draftOf,
  emptyDraft,
  type FieldDraft,
  fieldBody,
} from '../../src/schema-editor/model.ts';
import { SchemaEditor } from '../../src/schema-editor/SchemaEditor.tsx';
import { i18n as english, setValue } from '../forms/helpers.tsx';
import { COMPANY, id, live, memorySource, SALES, type Source, settle } from './helpers.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const arabic = await initI18n({
  lang: 'ar-XB',
  fetcher: async () => ({
    ok: true,
    json: async () => JSON.parse(readFileSync('packages/i18n/locales/ar-XB.json', 'utf8')),
  }),
});
type I18n = typeof english;

const registry = createRegistry();
registerStandardBlocks(registry);

const AMOUNT = id(50);
const DAY = id(51);
const STAGE = id(52);
const CODE = id(53);
const PARENT = id(54);
const TOTAL = id(55);
const LABELLED = id(56);
const NUMBERED = id(57);
const DATELESS = id(59);

const field = (fieldId: string, key: string, body: Partial<FieldBody>): DraftOp => ({
  op: 'add',
  object: {
    id: fieldId,
    kind: 'field',
    key,
    body: {
      typeId: COMPANY,
      type: 'text',
      name: { en: key.slice(2) },
      order: 20,
      ...body,
    },
  },
});

const FIELDS: DraftOp[] = [
  field(AMOUNT, 'x_amount', { type: 'number' }),
  field(DAY, 'x_day', { type: 'date' }),
  field(STAGE, 'x_stage', { type: 'choice', options: [{ id: 'open', label: { en: 'Open' } }] }),
  field(CODE, 'x_code', {}),
  field(PARENT, 'x_parent', { type: 'reference', targetTypeId: COMPANY }),
  field(TOTAL, 'x_total', {
    type: 'number',
    computed: { formula: 'x_amount * 2' },
    showWhen: { formula: 'x_amount > 0' },
    indexed: true,
  }),
  field(LABELLED, 'x_labelled', {
    defaultValue: { formula: '"a"' },
    autoNumber: { pattern: 'A-{seq}', perFieldId: STAGE },
  }),
  field(NUMBERED, 'x_numbered', { autoNumber: { prefix: 'INV-', digits: 6 } }),
  // Allowed by the contract, though the date field says nothing here.
  field(DATELESS, 'x_dateless', { autoNumber: { pattern: 'D-{seq}', dateFieldId: DAY } }),
];

interface Input {
  formula: string;
  purpose: string;
  stored?: boolean;
  fieldType?: string;
}
/** The server's answers the tests need, told by the text. */
function answer(input: Input) {
  const { formula, purpose, stored } = input;
  const issue = (code: string) => ({
    ok: false,
    issues: [{ code, from: 0, to: formula.length }],
  });
  if (formula.includes('bad')) return issue('unknown_name');
  if (purpose !== 'computed') return { ok: true, resultType: 'boolean', issues: [] };
  if (stored && (formula.includes('NOW') || formula === 'own')) return issue('invalid_setting');
  const mode = formula.includes('rel') ? (stored ? 'job' : 'read') : stored ? 'job' : 'save';
  return { ok: true, resultType: 'number', mode, issues: [] };
}

const ON = ['core', 'builder', 'records.formulas'];
const only = (...keys: GrantKey[]): Grants => ({
  ...noGrants(),
  ...Object.fromEntries(keys.map((k) => [k, true])),
});

let cleanup: (() => void) | undefined;
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
});

interface Given {
  features?: string[];
  grants?: Grants;
  /** The staff app has no `api.formulas`. */
  staff?: boolean;
  lang?: I18n;
  fields?: DraftOp[];
  /** Shown in place of the builder's sections, on a tab of its own. */
  only?: () => ReactNode;
}

async function open(given: Given = {}) {
  const source = memorySource(given.grants ?? allGrants());
  const fields = given.fields ?? FIELDS;
  if (fields.length > 0) await source.apply(source.state(), fields);
  const checks: Input[] = [];
  const app = createRequire(join(import.meta.dirname, '../../../../apps/client/package.json'));
  const { createORPCClient } = app('@orpc/client') as {
    createORPCClient(link: { call(path: readonly string[], input: unknown): Promise<unknown> }): {
      me: unknown;
      builder: unknown;
    };
  };
  const client = createORPCClient({
    call: async (path, input) => {
      const name = path.join('.');
      if (name === 'me.get') return { features: given.features ?? ON };
      if (name === 'formulas.functions') return { functions: [] };
      if (name === 'formulas.check') {
        checks.push(input as Input);
        return answer(input as Input);
      }
      throw new Error(`unexpected call ${name}`);
    },
  });
  const api = given.staff ? { me: client.me, builder: client.builder } : client;

  const lang = given.lang ?? english;
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <I18nextProvider i18n={lang}>
        <Builder
          api={api as unknown as BuilderApi}
          registry={registry}
          source={source}
          // Without the right to change data the tab is not shown at all; here it is opened
          // by another right, to see that the editor itself then has no formula control.
          {...(given.only
            ? {
                sections: [
                  { key: 'data' as const, Component: given.only, grant: 'customize' as const },
                ],
              }
            : {})}
          {...(given.grants
            ? {
                sections: [
                  {
                    key: 'data' as const,
                    Component: SchemaEditor,
                    grant: 'config.edit.pages' as const,
                  },
                ],
              }
            : {})}
        />
      </I18nextProvider>,
    );
  });
  cleanup = () => {
    act(() => root.unmount());
    host.remove();
    document.body.replaceChildren();
  };
  await settle();
  const fixed = lang.getFixedT(null, 'builder');
  const t = (key: string, values: object = {}): string =>
    String(fixed(key, values as Record<string, string | number>));
  if (given.only) return { host, source, checks, t };
  // With one section only there may be no tab to press.
  const tab = all(host, 'button', t('sections.data'))[0];
  if (tab) await press(tab);
  await press(host.querySelector('[data-slot="type-list"] [data-type-key="company"]'));
  return { host, source, checks, t };
}

async function press(el: Element | null | undefined) {
  if (!el) throw new Error('press: no element');
  await act(async () => (el as HTMLElement).click());
  await settle();
}

// --- a `getByRole` for the controls of the form: the role and the accessible name of an element.

const CONTROLS = 'button, input, select, textarea, [role="switch"], [role="listbox"]';

function roleOf(el: Element): string {
  const explicit = el.getAttribute('role');
  if (explicit) return explicit;
  if (el.tagName === 'BUTTON') return 'button';
  if (el.tagName === 'SELECT') return 'combobox';
  if (el.tagName === 'TEXTAREA') return 'textbox';
  if (el.tagName === 'INPUT')
    return (el as HTMLInputElement).type === 'checkbox' ? 'checkbox' : 'textbox';
  if (el.tagName === 'SECTION') return 'region';
  return '';
}

function nameOf(el: Element): string {
  const textOf = (node: Node): string =>
    node instanceof Element && node.getAttribute('aria-hidden') === 'true'
      ? ''
      : node.nodeType === 3
        ? (node.textContent ?? '')
        : [...node.childNodes].map(textOf).join('');
  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    return labelledBy
      .split(' ')
      .map((x) => textOf(document.getElementById(x) ?? document.createTextNode('')))
      .join(' ')
      .trim();
  }
  const label = el.getAttribute('aria-label');
  if (label) return label;
  const forIt = el.id ? document.querySelector(`label[for="${el.id}"]`) : null;
  const named = forIt ?? el.closest('label');
  if (named) return textOf(named).trim();
  return el.tagName === 'BUTTON' ? textOf(el).trim() : '';
}

/** Elements of a role and name that are not hidden. */
const all = (root: ParentNode, role: string, name: string) =>
  [...root.querySelectorAll(`${CONTROLS}, section, [role]`)].filter(
    (el) => !el.closest('[hidden]') && roleOf(el) === role && nameOf(el) === name,
  ) as HTMLElement[];
function get(root: ParentNode, role: string, name: string): HTMLElement {
  const found = all(root, role, name);
  if (found.length !== 1) throw new Error(`${found.length} of ${role} "${name}"`);
  return found[0] as HTMLElement;
}

type Opened = Awaited<ReturnType<typeof open>>;

const form = ({ host }: Opened) => host.querySelector('[data-slot="field-form"]') as HTMLElement;
const editField = async ({ host, t }: Opened, name: string) =>
  press(get(host, 'button', t('data.field.edit', { name })));
const addField = async (opened: Opened, label: string, type?: string) => {
  await press(get(opened.host, 'button', opened.t('data.field.add')));
  await setValue(form(opened).querySelector('input[aria-label="Text in en"]'), label);
  if (type) await setValue(get(form(opened), 'combobox', opened.t('data.field.type')), type);
};
const section = (o: Opened, key: 'computed' | 'default' | 'showWhen' | 'pattern') =>
  get(form(o), 'region', o.t(`data.formula.${key}.title`));
/** Opens a closed section and turns its setting on. */
async function turnOn(o: Opened, key: 'computed' | 'default' | 'showWhen' | 'pattern') {
  const title = get(section(o, key), 'button', o.t(`data.formula.${key}.title`));
  if (title.getAttribute('aria-expanded') === 'false') await press(title);
  await press(get(section(o, key), 'switch', o.t(`data.formula.${key}.on`)));
}

/** Waits until the lazy editor of a section is drawn. */
async function areaOf(o: Opened, key: 'computed' | 'default' | 'showWhen'): Promise<HTMLElement> {
  for (let i = 0; i < 100; i++) {
    const area = section(o, key).querySelector('textarea');
    if (area) return area;
    await settle();
  }
  throw new Error(`no editor in ${key}`);
}
/** Types a formula and waits past the pause after which it is checked. */
async function write(o: Opened, key: 'computed' | 'default' | 'showWhen', formula: string) {
  await setValue(await areaOf(o, key), formula);
  await settle(400);
}

const saveButton = (o: Opened, mode: 'add' | 'edit') =>
  get(
    form(o),
    'button',
    o.t(mode === 'add' ? 'data.field.addSubmit' : 'data.field.save'),
  ) as HTMLButtonElement;
const bodyOf = (source: Source, key: string) =>
  live(source).find((x) => x.key === key)?.body as FieldBody;

const SECTIONS = ['computed', 'default', 'showWhen', 'pattern'] as const;
const shownSections = (o: Opened) =>
  [...form(o).querySelectorAll('[data-slot="formula-section"]')].map((s) =>
    s.getAttribute('data-section'),
  );

describe('a formula that is taken out', () => {
  it('counts where a tag is taken off as well: what reads the field opens as the form has it', async () => {
    const hides: DraftOp = {
      op: 'update',
      id: SALES,
      body: {
        name: { en: 'Sales' },
        grants: {},
        tagRules: { personal: 'hidden', secret: 'hidden' },
        rules: { [COMPANY]: { read: { allow: true } } },
      },
    };
    const o = await open({
      features: [...ON, 'access.tags'],
      fields: [
        field(AMOUNT, 'x_amount', { type: 'number', tags: ['secret'] }),
        field(TOTAL, 'x_total', {
          type: 'number',
          tags: ['personal'],
          computed: { formula: 'x_amount * 2' },
        }),
        field(CODE, 'x_code', { type: 'number', computed: { formula: 'x_total + 1' } }),
        hides,
      ],
    });
    await editField(o, 'total');
    const opens = () => form(o).querySelector('[data-slot="tag-touches"]')?.textContent;
    await press(get(form(o), 'checkbox', o.t('data.tags.builtIn.personal.name')));
    // The amount it reads still hides it, and so what reads it.
    expect(opens()).toBe('');
    await press(get(section(o, 'computed'), 'switch', o.t('data.formula.computed.on')));
    // The field itself opens too, and it is the engine that knows: its tags alone do not say so.
    expect(opens()).toBe(
      'Sales will see this field again.Sales will see these fields again, which are made from this one: code.',
    );
  });

  it('says of a calculated field itself that it opens with its tag, and not while an input hides it', async () => {
    const withTags = (amount: string[]) => ({
      features: [...ON, 'access.tags'],
      fields: [
        field(AMOUNT, 'x_amount', {
          type: 'number',
          ...(amount.length > 0 ? { tags: amount } : {}),
        }),
        field(TOTAL, 'x_total', {
          type: 'number',
          tags: ['personal'],
          computed: { formula: 'x_amount * 2' },
        }),
        {
          op: 'update',
          id: SALES,
          body: {
            name: { en: 'Sales' },
            grants: {},
            tagRules: { personal: 'hidden', secret: 'hidden' },
            rules: { [COMPANY]: { read: { allow: true } } },
          },
        } as DraftOp,
      ],
    });
    for (const [amount, words] of [
      [[], 'Sales will see this field again.'],
      [['secret'], ''],
    ] as const) {
      const o = await open(withTags([...amount]));
      await editField(o, 'total');
      await press(get(form(o), 'checkbox', o.t('data.tags.builtIn.personal.name')));
      expect(form(o).querySelector('[data-slot="tag-touches"]')?.textContent).toBe(words);
      cleanup?.();
    }
  });

  // What kept a role from a calculated field was in part what it was calculated from.
  it.each([
    ['with', [...ON, 'access.tags']],
    ['without', ON],
  ])(
    'says %s access.tags that the field is no longer hidden by what it read',
    async (_, features) => {
      const o = await open({ features });
      await editField(o, 'total');
      const said = () => form(o).querySelector('[data-slot="tags-uncomputed"]')?.textContent;
      expect(said()).toBeUndefined();
      const on = get(section(o, 'computed'), 'switch', o.t('data.formula.computed.on'));
      await press(on);
      expect(said()).toContain('is no longer hidden or read-only because of the fields it read');
      expect(said()).toContain('may then see it, with the results already stored in it');
      expect(form(o).querySelector('[data-slot="tags-computed"]')).toBeNull();
      await press(on);
      expect(said()).toBeUndefined();
    },
  );

  it('says nothing for a field that was never calculated', async () => {
    const o = await open({ features: [...ON, 'access.tags'] });
    await editField(o, 'amount');
    await turnOn(o, 'computed');
    await press(get(section(o, 'computed'), 'switch', o.t('data.formula.computed.on')));
    expect(form(o).querySelector('[data-slot="tags-uncomputed"]')).toBeNull();
  });
});

describe('the sections of the field form', () => {
  it('QU05.23 offers each section for its types, closed unless set', async () => {
    const o = await open();
    await press(get(o.host, 'button', o.t('data.field.add')));
    const type = get(form(o), 'combobox', o.t('data.field.type'));
    const offered: Record<string, (string | null)[]> = {};
    for (const key of [
      'text',
      'number',
      'money',
      'boolean',
      'date',
      'dateTime',
      'choice',
      'reference',
    ]) {
      await setValue(type, key);
      offered[key] = shownSections(o);
    }
    const value = ['computed', 'default', 'showWhen'];
    expect(offered).toEqual({
      text: [...value, 'pattern'],
      number: value,
      money: value,
      boolean: value,
      date: value,
      dateTime: value,
      choice: ['default', 'showWhen'],
      reference: ['showWhen'],
    });
    for (const button of form(o).querySelectorAll('[data-slot="formula-section"] button')) {
      expect(button.getAttribute('aria-expanded')).toBe('false');
    }
    await press(get(form(o), 'button', o.t('data.cancel')));
    await editField(o, 'total');
    const expanded = (key: 'computed' | 'default' | 'showWhen') =>
      get(section(o, key), 'button', o.t(`data.formula.${key}.title`)).getAttribute(
        'aria-expanded',
      );
    expect([expanded('computed'), expanded('default'), expanded('showWhen')]).toEqual([
      'true',
      'false',
      'true',
    ]);
  });

  it('QU05.23 saves a computed value, a default and a condition into the body', async () => {
    const o = await open();
    await addField(o, 'Sum', 'number');
    await turnOn(o, 'computed');
    await write(o, 'computed', 'x_amount + 1');
    await turnOn(o, 'showWhen');
    await write(o, 'showWhen', 'x_amount > 1');
    expect(form(o).querySelector('[data-slot="formula-mode"]')?.textContent).toBe(
      o.t('data.formula.mode.save'),
    );
    await press(saveButton(o, 'add'));
    expect(bodyOf(o.source, 'x_sum')).toEqual({
      typeId: COMPANY,
      type: 'number',
      name: { en: 'Sum' },
      order: 30,
      computed: { formula: 'x_amount + 1' },
      showWhen: { formula: 'x_amount > 1' },
    });
    expect(o.checks).toContainEqual({
      typeId: COMPANY,
      formula: 'x_amount + 1',
      purpose: 'computed',
      fieldType: 'number',
    });
    expect(o.checks).toContainEqual({
      typeId: COMPANY,
      formula: 'x_amount > 1',
      purpose: 'showWhen',
    });

    await addField(o, 'Kind', 'choice');
    await press(get(form(o), 'button', o.t('data.option.add')));
    await setValue(get(form(o), 'textbox', o.t('data.option.label', { n: 1 })), 'New');
    await turnOn(o, 'default');
    expect(section(o, 'default').textContent).toContain(o.t('data.formula.default.optionHint'));
    await write(o, 'default', '"new"');
    await press(saveButton(o, 'add'));
    expect(bodyOf(o.source, 'x_kind').defaultValue).toEqual({ formula: '"new"' });
    expect(o.checks).toContainEqual({
      typeId: COMPANY,
      formula: '"new"',
      purpose: 'default',
      fieldType: 'choice',
    });
  });

  it('QU05.23 removes the member of a section that is turned off', async () => {
    const o = await open();
    await editField(o, 'labelled');
    await press(get(section(o, 'default'), 'switch', o.t('data.formula.default.on')));
    await press(get(section(o, 'pattern'), 'switch', o.t('data.formula.pattern.on')));
    await press(saveButton(o, 'edit'));
    const body = bodyOf(o.source, 'x_labelled');
    expect(body).not.toHaveProperty('defaultValue');
    expect(body).not.toHaveProperty('autoNumber');
  });

  it('QU05.23 gives back what a switch took away when it is turned on again', async () => {
    const o = await open();
    await editField(o, 'labelled');
    for (const key of ['default', 'pattern'] as const) {
      const on = () => get(section(o, key), 'switch', o.t(`data.formula.${key}.on`));
      await press(on());
      await press(on());
    }
    expect((await areaOf(o, 'default')).textContent).toBe('"a"');
    await settle(400);
    const input = get(form(o), 'textbox', o.t('data.formula.pattern.label')) as HTMLInputElement;
    expect(input.value).toBe('A-{seq}');
    const before = bodyOf(o.source, 'x_labelled');
    await press(saveButton(o, 'edit'));
    expect(bodyOf(o.source, 'x_labelled')).toEqual(before);
  });

  it('QU05.23 keeps a formula while another type is passed over, and saves none the type cannot have', async () => {
    const o = await open();
    await addField(o, 'Sum', 'number');
    await turnOn(o, 'computed');
    await write(o, 'computed', 'x_amount + 1');
    const type = () => get(form(o), 'combobox', o.t('data.field.type'));
    await setValue(type(), 'email');
    expect(shownSections(o)).toEqual(['default', 'showWhen']);
    expect(
      (get(form(o), 'checkbox', o.t('data.field.required')) as HTMLInputElement).disabled,
    ).toBe(false);
    await setValue(type(), 'money');
    expect((await areaOf(o, 'computed')).textContent).toBe('x_amount + 1');
    await setValue(type(), 'email');
    await press(saveButton(o, 'add'));
    expect(bodyOf(o.source, 'x_sum')).toEqual({
      typeId: COMPANY,
      type: 'email',
      name: { en: 'Sum' },
      order: 30,
    });
  });

  it('QU05.23 does not label the records of a type with a field calculated when it is shown', () => {
    const type = {
      id: COMPANY,
      key: 'x_type',
      own: true,
      body: { name: { en: 'A' }, pluralName: { en: 'A' }, storage: 'json' as const },
      fields: [],
    };
    const draft = { ...emptyDraft('text'), shortKey: 'a', computed: { formula: 'rel.name' } };
    const kinds = (d: FieldDraft) => addFieldOps(type, CODE, d).map((x) => x.op);
    expect(kinds({ ...draft, computedMode: 'read' })).toEqual(['add']);
    expect(kinds({ ...draft, computedMode: 'job' })).toEqual(['add', 'update']);
    expect(kinds(emptyDraft('text'))).toEqual(['add', 'update']);
  });

  it('QU05.38 the text of a switch has room for a second line on a phone', async () => {
    const o = await open();
    await addField(o, 'Note');
    await turnOn(o, 'showWhen');
    const on = get(section(o, 'showWhen'), 'switch', o.t('data.formula.showWhen.on'));
    const label = document.querySelector(`label[for="${on.id}"]`);
    expect(label?.classList.contains('leading-snug')).toBe(true);
    expect(label?.classList.contains('leading-none')).toBe(false);
  });

  it('QU05.23 says that a required field stays visible', async () => {
    const o = await open();
    await addField(o, 'Note');
    await press(get(form(o), 'checkbox', o.t('data.field.required')));
    await turnOn(o, 'showWhen');
    expect(section(o, 'showWhen').textContent).toContain(
      o.t('data.formula.showWhen.requiredShown'),
    );
  });

  it('QU05.23 offers a legal entity field a default and a condition, and checks the default as an id', async () => {
    const company = {
      type: 'legalEntity' as const,
      indexed: true,
      showWhen: { formula: 'true' },
      defaultValue: { formula: 'x_other' },
    };
    const o = await open({ fields: [field(id(60), 'x_entity', company)] });
    await editField(o, 'entity');
    expect(shownSections(o)).toEqual(['default', 'showWhen']);
    await areaOf(o, 'default');
    await settle(400);
    // Under its own name the server would take a result of any type for the default.
    expect(o.checks.filter((c) => c.purpose === 'default')).toEqual([
      { typeId: COMPANY, formula: 'x_other', purpose: 'default', fieldType: 'user' },
    ]);
    await write(o, 'default', 'x_next');
    await press(saveButton(o, 'edit'));
    expect(bodyOf(o.source, 'x_entity')).toEqual({
      typeId: COMPANY,
      name: { en: 'entity' },
      order: 20,
      ...company,
      defaultValue: { formula: 'x_next' },
    });
  });

  it('QU05.23 a field type this build does not know keeps its body and offers only show when', async () => {
    // A type a newer server might send: this build's draft operations would refuse it, so the
    // form is opened by itself and what it submits is turned into the body.
    const body: FieldBody = {
      typeId: COMPANY,
      type: 'x_no_such_type' as FieldBody['type'],
      name: { en: 'Entity' },
      order: 20,
      targetTypeId: COMPANY,
      showWhen: { formula: 'true' },
    };
    const submitted: FieldDraft[] = [];
    const o = await open({
      only: () => (
        <FieldForm
          mode="edit"
          typeId={COMPANY}
          initial={draftOf('x_entity', body)}
          taken={new Set()}
          targets={[]}
          onSubmit={async (draft) => submitted.push(draft) > 0}
          onCancel={() => undefined}
        />
      ),
    });
    expect(shownSections(o)).toEqual(['showWhen']);
    await areaOf(o, 'showWhen');
    await settle(400);
    await press(saveButton(o, 'edit'));
    expect(submitted.map((d) => fieldBody(COMPANY, d, 0, body))).toEqual([body]);
  });
});

describe('what a computed field cannot have', () => {
  it('QU05.24 disables required, default and numbering with a reason, and removes them', async () => {
    const o = await open();
    await editField(o, 'labelled');
    await press(get(form(o), 'checkbox', o.t('data.field.required')));
    await turnOn(o, 'computed');
    const reason = o.t('data.formula.computed.excludes');
    const required = get(form(o), 'checkbox', o.t('data.field.required')) as HTMLInputElement;
    expect(required.disabled).toBe(true);
    expect(required.checked).toBe(false);
    expect(
      document.getElementById(required.getAttribute('aria-describedby') ?? '')?.textContent,
    ).toBe(reason);
    for (const key of ['default', 'pattern'] as const) {
      const on = get(section(o, key), 'switch', o.t(`data.formula.${key}.on`)) as HTMLButtonElement;
      expect(on.disabled).toBe(true);
      expect(on.getAttribute('aria-checked')).toBe('false');
      expect(document.getElementById(on.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
        reason,
      );
      expect(section(o, key).querySelector('textarea, input')).toBeNull();
    }
    await write(o, 'computed', 'x_amount');
    await press(saveButton(o, 'edit'));
    expect(bodyOf(o.source, 'x_labelled')).toEqual({
      typeId: COMPANY,
      type: 'text',
      name: { en: 'labelled' },
      order: 20,
      computed: { formula: 'x_amount' },
    });
  });

  it('QU05.24 removes the index only when the field is calculated as it is shown', async () => {
    const o = await open();
    await editField(o, 'total');
    await write(o, 'computed', 'x_amount * 3');
    await areaOf(o, 'showWhen');
    await settle(400);
    await press(saveButton(o, 'edit'));
    expect(bodyOf(o.source, 'x_total').indexed).toBe(true);
    await editField(o, 'total');
    await write(o, 'computed', 'rel.amount');
    await settle(400);
    await press(saveButton(o, 'edit'));
    expect(bodyOf(o.source, 'x_total')).not.toHaveProperty('indexed');
  });
});

describe('storing the result', () => {
  it('QU05.25 is offered for a formula calculated when shown, and asks before it is turned on', async () => {
    const o = await open();
    await addField(o, 'Sum', 'number');
    await turnOn(o, 'computed');
    await write(o, 'computed', 'x_amount');
    expect(all(form(o), 'switch', o.t('data.formula.stored.label'))).toEqual([]);
    await write(o, 'computed', 'rel.amount');
    const stored = () => get(form(o), 'switch', o.t('data.formula.stored.label'));
    // Its text has room for a second line on a phone (QU05.38).
    const label = document.querySelector(`label[for="${stored().id}"]`);
    expect(label?.classList.contains('leading-snug')).toBe(true);
    await press(stored());
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).toContain(o.t('data.formula.stored.confirm'));
    await press(get(dialog, 'button', o.t('data.formula.stored.cancel')));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(stored().getAttribute('aria-checked')).toBe('false');
    expect(o.checks.some((c) => c.stored)).toBe(false);

    await press(stored());
    await press(
      get(
        document.querySelector('[role="dialog"]') as HTMLElement,
        'button',
        o.t('data.formula.stored.accept'),
      ),
    );
    expect(saveButton(o, 'add').disabled).toBe(true);
    await settle(400);
    expect(o.checks.at(-1)).toMatchObject({ formula: 'rel.amount', stored: true });
    await press(saveButton(o, 'add'));
    expect(bodyOf(o.source, 'x_sum').computed).toEqual({ formula: 'rel.amount', stored: true });
  });

  it('QU05.25 says that a formula over its own record needs no storing', async () => {
    const o = await open();
    await addField(o, 'Sum', 'number');
    await turnOn(o, 'computed');
    await write(o, 'computed', 'rel.amount');
    await press(get(form(o), 'switch', o.t('data.formula.stored.label')));
    await press(
      get(
        document.querySelector('[role="dialog"]') as HTMLElement,
        'button',
        o.t('data.formula.stored.accept'),
      ),
    );
    await write(o, 'computed', 'own');
    expect(section(o, 'computed').querySelector('[role="alert"]')?.textContent).toContain(
      o.t('data.formula.stored.ownRecord'),
    );
    // The mode of the text before it is not shown for a refused one.
    expect(form(o).querySelector('[data-slot="formula-mode"]')).toBeNull();
    expect(saveButton(o, 'add').disabled).toBe(true);
    await press(get(form(o), 'switch', o.t('data.formula.stored.label')));
    await settle(400);
    await press(saveButton(o, 'add'));
    expect(bodyOf(o.source, 'x_sum').computed).toEqual({ formula: 'own' });
  });

  it('QU05.25 says why a formula cannot be stored, and does not save it', async () => {
    const o = await open();
    await addField(o, 'Sum', 'number');
    await turnOn(o, 'computed');
    await write(o, 'computed', 'rel.NOW');
    await press(get(form(o), 'switch', o.t('data.formula.stored.label')));
    await press(
      get(
        document.querySelector('[role="dialog"]') as HTMLElement,
        'button',
        o.t('data.formula.stored.accept'),
      ),
    );
    await settle(400);
    expect(get.bind(null, form(o), 'switch', o.t('data.formula.stored.label'))).not.toThrow();
    expect(section(o, 'computed').textContent).toContain(o.t('data.formula.stored.refused'));
    expect(saveButton(o, 'add').disabled).toBe(true);
    // Turning it off needs no question, and the formula can be saved again.
    await press(get(form(o), 'switch', o.t('data.formula.stored.label')));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await settle(400);
    expect(saveButton(o, 'add').disabled).toBe(false);
  });
});

describe('the number pattern', () => {
  it('QU05.26 is checked while typing, shows an example and offers date and counter', async () => {
    const o = await open();
    await addField(o, 'Number');
    await turnOn(o, 'pattern');
    expect(saveButton(o, 'add').disabled).toBe(true);
    const input = get(form(o), 'textbox', o.t('data.formula.pattern.label')) as HTMLInputElement;
    const dates = () => all(form(o), 'combobox', o.t('data.formula.pattern.dateField'));

    await setValue(input, 'INV-{YYYY}');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(section(o, 'pattern').textContent).toContain(o.t('data.formula.pattern.invalid'));
    expect(saveButton(o, 'add').disabled).toBe(true);

    await setValue(input, 'INV-{YYYY}-{seq:5}');
    expect(input.getAttribute('aria-invalid')).toBeNull();
    const year = new Date().toISOString().slice(0, 4);
    expect(form(o).querySelector('[data-slot="pattern-example"]')?.textContent).toBe(
      o.t('data.formula.pattern.example', { number: `INV-${year}-00001` }),
    );
    const date = dates()[0] as HTMLSelectElement;
    expect([...date.options].map((x) => x.value)).toEqual(['', DAY]);
    const per = get(form(o), 'combobox', o.t('data.formula.pattern.perField')) as HTMLSelectElement;
    expect([...per.options].map((x) => x.value)).toEqual(['', STAGE, PARENT]);
    await setValue(date, DAY);
    await setValue(per, STAGE);
    await press(saveButton(o, 'add'));
    expect(bodyOf(o.source, 'x_number').autoNumber).toEqual({
      pattern: 'INV-{YYYY}-{seq:5}',
      dateFieldId: DAY,
      perFieldId: STAGE,
    });

    // A pattern without a date in it has no date field.
    await editField(o, 'Number');
    await setValue(get(form(o), 'textbox', o.t('data.formula.pattern.label')), 'INV-{seq}');
    expect(dates()).toEqual([]);
    await press(saveButton(o, 'edit'));
    expect(bodyOf(o.source, 'x_number').autoNumber).toEqual({
      pattern: 'INV-{seq}',
      perFieldId: STAGE,
    });
  });

  it('QU05.26 keeps the date field while the pattern is retyped', async () => {
    const o = await open({
      fields: [
        ...FIELDS,
        field(id(58), 'x_dated', { autoNumber: { pattern: '{YYYY}-{seq}', dateFieldId: DAY } }),
      ],
    });
    await editField(o, 'dated');
    const input = () => get(form(o), 'textbox', o.t('data.formula.pattern.label'));
    await setValue(input(), '-{seq}');
    await setValue(input(), '{YY}-{seq}');
    await press(saveButton(o, 'edit'));
    expect(bodyOf(o.source, 'x_dated').autoNumber).toEqual({
      pattern: '{YY}-{seq}',
      dateFieldId: DAY,
    });
  });

  it('QU05.26 does not save a field whose pattern was cleared', async () => {
    const o = await open();
    await editField(o, 'labelled');
    await areaOf(o, 'default');
    await settle(400);
    expect(saveButton(o, 'edit').disabled).toBe(false);
    await setValue(get(form(o), 'textbox', o.t('data.formula.pattern.label')), '');
    expect(saveButton(o, 'edit').disabled).toBe(true);
  });

  it('QU05.26 shows a removed field that a numbering still names, so that it can be changed', async () => {
    const gone = id(77);
    const o = await open({
      fields: [
        ...FIELDS,
        field(id(58), 'x_dangling', { autoNumber: { pattern: 'A{seq}', perFieldId: gone } }),
      ],
    });
    await editField(o, 'dangling');
    const per = get(form(o), 'combobox', o.t('data.formula.pattern.perField')) as HTMLSelectElement;
    expect(per.selectedOptions[0]?.textContent).toBe(o.t('forms.unknownOption', { id: gone }));
    await setValue(per, '');
    await press(saveButton(o, 'edit'));
    expect(bodyOf(o.source, 'x_dangling').autoNumber).toEqual({ pattern: 'A{seq}' });
  });

  it('QU05.26 counts per legal entity, with its code and fiscal year in the pattern', async () => {
    const [REQUIRED, OPTIONAL] = [id(60), id(61)];
    const o = await open({
      fields: [
        ...FIELDS,
        field(REQUIRED, 'x_entity', { type: 'legalEntity', required: true }),
        field(OPTIONAL, 'x_maybe', { type: 'legalEntity' }),
      ],
    });
    await addField(o, 'Number');
    await turnOn(o, 'pattern');
    const input = get(form(o), 'textbox', o.t('data.formula.pattern.label'));
    const per = get(form(o), 'combobox', o.t('data.formula.pattern.perField')) as HTMLSelectElement;
    const told = () => section(o, 'pattern').querySelector('[data-slot="pattern-entity"]');
    expect([...per.options].map((x) => x.value)).toEqual(['', STAGE, PARENT, REQUIRED, OPTIONAL]);
    expect(told()?.getAttribute('role')).toBeNull();

    await setValue(input, '{ENTITY}-{FYY}-{seq:3}');
    const year = new Date().toISOString().slice(2, 4);
    expect(form(o).querySelector('[data-slot="pattern-example"]')?.textContent).toBe(
      o.t('data.formula.pattern.example', { number: `ABC-${year}-001` }),
    );
    // The server refuses such a pattern without a required company field.
    for (const value of ['', STAGE, OPTIONAL]) {
      await setValue(per, value);
      expect(told()?.getAttribute('role')).toBe('alert');
      expect(told()?.textContent).toBe(o.t('data.formula.pattern.entity'));
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(input.getAttribute('aria-describedby')).toContain(told()?.id);
      expect(saveButton(o, 'add').disabled).toBe(true);
    }
    await setValue(per, REQUIRED);
    expect(told()?.getAttribute('role')).toBeNull();
    expect(input.getAttribute('aria-invalid')).toBeNull();
    await setValue(input, '{ENTITY}-{FY}-{MM}-{seq}');
    expect(saveButton(o, 'add').disabled).toBe(true);
    await setValue(input, '{ENTITY}-{FY}-{seq}');
    await press(saveButton(o, 'add'));
    expect(bodyOf(o.source, 'x_number').autoNumber).toEqual({
      pattern: '{ENTITY}-{FY}-{seq}',
      perFieldId: REQUIRED,
    });
  });

  it('QU05.26 is not offered for a field whose values must be unique, and says why', async () => {
    const o = await open({ fields: [field(CODE, 'x_code', { unique: true })] });
    await editField(o, 'code');
    await press(get(section(o, 'pattern'), 'button', o.t('data.formula.pattern.title')));
    const on = get(section(o, 'pattern'), 'switch', o.t('data.formula.pattern.on'));
    expect((on as HTMLButtonElement).disabled).toBe(true);
    expect(document.getElementById(on.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      o.t('data.formula.pattern.unique'),
    );
    await press(saveButton(o, 'edit'));
    expect(bodyOf(o.source, 'x_code').unique).toBe(true);
  });

  it('QU05.24 removes unique from a field that is now calculated', async () => {
    const o = await open({ fields: [...FIELDS, field(id(58), 'x_only', { unique: true })] });
    await editField(o, 'only');
    await turnOn(o, 'computed');
    await write(o, 'computed', 'x_code');
    await press(saveButton(o, 'edit'));
    const body = bodyOf(o.source, 'x_only');
    expect(body.computed).toEqual({ formula: 'x_code' });
    expect(body).not.toHaveProperty('unique');
  });

  it('QU05.26 replaces prefix and digits, which stay while there is no pattern', async () => {
    const o = await open();
    await editField(o, 'numbered');
    await press(saveButton(o, 'edit'));
    expect(bodyOf(o.source, 'x_numbered').autoNumber).toEqual({ prefix: 'INV-', digits: 6 });
    await editField(o, 'numbered');
    await setValue(get(form(o), 'textbox', o.t('data.formula.pattern.label')), 'N{seq}');
    await press(saveButton(o, 'edit'));
    expect(bodyOf(o.source, 'x_numbered').autoNumber).toEqual({ pattern: 'N{seq}' });
  });
});

describe('a save that touches nothing', () => {
  const NAME = { en: 'Kept', fr: 'Gardé', ar: 'محفوظ' };
  const more = (type: FieldBody['type']): Partial<FieldBody> => ({
    ...(type === 'choice' || type === 'multiChoice'
      ? { options: [{ id: 'open', label: { en: 'Open', fr: 'Ouvert' } }] }
      : {}),
    ...(type === 'reference' || type === 'multiReference'
      ? { targetTypeId: COMPANY, onDelete: 'block' }
      : {}),
    ...(type === 'orgUnit' ? { orgUnitDefault: 'creator' } : {}),
  });
  const KEPT: Partial<FieldBody>[] = [
    ...FIELD_TYPE_KEYS.flatMap((type) => [
      { ...more(type), type, required: true, indexed: true, tags: ['pii'] } as Partial<FieldBody>,
      { ...more(type), type, required: false, indexed: false, unique: false } as Partial<FieldBody>,
    ]),
    { type: 'text', unique: true, defaultValue: { formula: ' "a" ' } },
    { type: 'number', computed: { formula: 'x_amount * 2', stored: false }, indexed: true },
    { type: 'number', computed: { formula: 'rel.amount', stored: true }, indexed: true },
    { type: 'number', computed: { formula: 'rel.amount' }, indexed: false, required: false },
    { autoNumber: {} },
    { autoNumber: { prefix: 'A', digits: 3, dateFieldId: DAY } },
    { autoNumber: { pattern: 'A{seq}', dateFieldId: DAY, perFieldId: STAGE } },
  ];

  it.each([
    ['with the formula tools', {}],
    ['without them', { features: ['core', 'builder'] }],
  ])(
    'QU05.28 sends every field as it is stored, %s',
    async (_name, given) => {
      const o = await open({
        ...given,
        fields: [
          ...FIELDS,
          ...KEPT.map((body, i) =>
            field(id(100 + i), `x_kept${i}`, {
              name: NAME,
              order: 33.5,
              showWhen: { formula: 'x_amount > 0' },
              ...body,
            }),
          ),
        ],
      });
      for (const i of KEPT.keys()) {
        const before = structuredClone(bodyOf(o.source, `x_kept${i}`));
        const calls = o.source.calls.length;
        await press(o.host.querySelector(`[data-field-key="x_kept${i}"] [data-field-edit]`));
        await vi.waitFor(async () => {
          await settle();
          expect(saveButton(o, 'edit').disabled).toBe(false);
        });
        await press(saveButton(o, 'edit'));
        expect(o.source.calls.slice(calls), JSON.stringify(KEPT[i])).toStrictEqual([
          [{ op: 'update', id: id(100 + i), body: before }],
        ]);
      }
    },
    60_000,
  );

  it("QU05.28 puts nothing old over somebody else's change of the same field", async () => {
    const o = await open({
      fields: [
        ...FIELDS,
        field(id(58), 'x_dated', {
          autoNumber: { pattern: 'A{seq}', dateFieldId: DAY, perFieldId: STAGE },
        }),
      ],
    });
    const others = (key: string, fieldId: string, change: Partial<FieldBody>) =>
      o.source.apply(o.source.state(), [
        { op: 'update', id: fieldId, body: { ...bodyOf(o.source, key), ...change } },
      ]);
    const saveTwice = async () => {
      // The first save is refused: the draft is an old one. The form stays, on the new state.
      await press(saveButton(o, 'edit'));
      await settle(400);
      await press(saveButton(o, 'edit'));
      expect(o.host.querySelector('[data-slot="field-form"]')).toBeNull();
    };

    await editField(o, 'labelled');
    await areaOf(o, 'default');
    await press(get(form(o), 'checkbox', o.t('data.field.required')));
    await settle(400);
    await others('x_labelled', LABELLED, {
      name: { en: 'Theirs' },
      showWhen: { formula: 'x_amount > 7' },
      defaultValue: { formula: '"theirs"' },
    });
    const theirs = bodyOf(o.source, 'x_labelled');
    await saveTwice();
    expect(bodyOf(o.source, 'x_labelled')).toStrictEqual({ ...theirs, required: true });

    await editField(o, 'dated');
    await settle(400);
    await others('x_dated', id(58), { tags: ['pii'] });
    const dated = bodyOf(o.source, 'x_dated');
    await saveTwice();
    expect(bodyOf(o.source, 'x_dated')).toStrictEqual(dated);
  });

  /** The form of `key`, open and ready, and somebody else's change that a refused save shows. */
  async function met(
    fields: DraftOp[],
    key: string,
    mine: (o: Opened) => Promise<void>,
    theirs: (body: FieldBody) => FieldBody | null,
  ) {
    const o = await open({ fields: [...FIELDS, ...fields] });
    await editField(o, key.slice(2));
    await mine(o);
    await settle(400);
    const { id: fieldId } = live(o.source).find((x) => x.key === key) as { id: string };
    const body = theirs(bodyOf(o.source, key));
    await o.source.apply(o.source.state(), [
      body ? { op: 'update', id: fieldId, body } : { op: 'remove', id: fieldId },
    ]);
    await press(saveButton(o, 'edit'));
    expect(o.host.querySelector('[data-slot="builder-error"]')?.textContent).toBe('stale rev');
    await settle(400);
    return o;
  }
  const textIn = (o: Opened, lang: string) =>
    form(o).querySelector(`input[aria-label="Text in ${lang}"]`) as HTMLInputElement;
  const required = (o: Opened) =>
    get(form(o), 'checkbox', o.t('data.field.required')) as HTMLInputElement;
  const saved = async (o: Opened, key: string) => {
    await press(saveButton(o, 'edit'));
    expect(form(o)).toBeNull();
    return bodyOf(o.source, key);
  };

  it("QU05.28 lets a person put somebody else's change back to what it was", async () => {
    const o = await met(
      [],
      'x_code',
      async () => undefined,
      (body) => ({ ...body, name: { en: 'Theirs' }, required: true }),
    );
    expect(textIn(o, 'en').value).toBe('Theirs');
    expect(required(o).checked).toBe(true);
    await press(required(o));
    expect(required(o).checked).toBe(false);
    await setValue(textIn(o, 'en'), 'code');
    expect(textIn(o, 'en').value).toBe('code');
    const body = await saved(o, 'x_code');
    expect(body.name).toEqual({ en: 'code' });
    expect(body).not.toHaveProperty('required');
  });

  it('QU05.28 keeps the language each side changed, and shows both', async () => {
    const o = await met(
      [field(id(58), 'x_named', { name: { en: 'named', fr: 'Ancien', de: 'Alt' } })],
      'x_named',
      async (o) => setValue(textIn(o, 'en'), 'Mine'),
      (body) => ({ ...body, name: { en: 'named', fr: 'Nouveau', ar: 'جديد' } }),
    );
    expect([textIn(o, 'en').value, textIn(o, 'fr').value, textIn(o, 'ar').value]).toEqual([
      'Mine',
      'Nouveau',
      'جديد',
    ]);
    expect(textIn(o, 'de')).toBeNull();
    expect((await saved(o, 'x_named')).name).toEqual({ en: 'Mine', fr: 'Nouveau', ar: 'جديد' });
  });

  it('QU05.28 keeps the options each side changed, and shows them', async () => {
    const option = (key: string, en: string) => ({ id: key, label: { en } });
    const o = await met(
      [
        field(id(58), 'x_state', {
          type: 'choice',
          options: [option('a', 'A'), option('b', 'B'), option('c', 'C')],
        }),
      ],
      'x_state',
      async (o) => {
        await setValue(get(form(o), 'textbox', o.t('data.option.label', { n: 1 })), 'Mine');
        await press(get(form(o), 'button', o.t('data.option.remove', { n: 2 })));
        await press(get(form(o), 'button', o.t('data.option.add')));
        await setValue(get(form(o), 'textbox', o.t('data.option.label', { n: 3 })), 'New');
      },
      (body) => ({
        ...body,
        options: [option('a', 'A'), option('b', 'B'), option('c', 'Theirs'), option('d', 'D')],
      }),
    );
    const want = [
      option('a', 'Mine'),
      option('c', 'Theirs'),
      option('d', 'D'),
      option('new', 'New'),
    ];
    expect(
      want.map(
        (_, i) =>
          (get(form(o), 'textbox', o.t('data.option.label', { n: i + 1 })) as HTMLInputElement)
            .value,
      ),
    ).toEqual(want.map((x) => x.label.en));
    expect((await saved(o, 'x_state')).options).toEqual(want);
  });

  it("QU05.28 keeps the focus and the typed text when somebody else's option comes in above", async () => {
    let typed: HTMLElement | undefined;
    const o = await met(
      [
        field(id(58), 'x_state', {
          type: 'choice',
          options: [{ id: 'a', label: { en: 'A' } }],
        }),
      ],
      'x_state',
      async (o) => {
        await press(get(form(o), 'button', o.t('data.option.add')));
        typed = get(form(o), 'textbox', o.t('data.option.label', { n: 2 }));
        typed.focus();
        // While it is typed the id is that of the option above for a moment.
        await setValue(typed, 'A');
        await setValue(typed, 'Apple');
      },
      (body) => ({
        ...body,
        options: [...(body.options ?? []), { id: 'b', label: { en: 'B' } }],
      }),
    );
    expect(document.activeElement).toBe(typed);
    expect(get(form(o), 'textbox', o.t('data.option.label', { n: 3 }))).toBe(typed);
    expect((await saved(o, 'x_state')).options).toEqual([
      { id: 'a', label: { en: 'A' } },
      { id: 'b', label: { en: 'B' } },
      { id: 'apple', label: { en: 'Apple' } },
    ]);
  });

  it("QU05.28 turned off and on again, a setting is somebody else's newest one", async () => {
    const flip = async (o: Opened) => {
      await press(get(section(o, 'default'), 'switch', o.t('data.formula.default.on')));
      await press(get(section(o, 'pattern'), 'switch', o.t('data.formula.pattern.on')));
    };
    const o = await met([], 'x_labelled', flip, (body) => ({
      ...body,
      defaultValue: { formula: '"theirs"' },
      autoNumber: { pattern: 'T-{seq}' },
    }));
    // Turned off here, so off; what comes back is no old state.
    expect(section(o, 'default').querySelector('textarea')).toBeNull();
    await flip(o);
    expect(((await areaOf(o, 'default')) as HTMLTextAreaElement).value).toBe('"theirs"');
    await settle(400);
    const body = await saved(o, 'x_labelled');
    expect(body.defaultValue).toEqual({ formula: '"theirs"' });
    expect(body.autoNumber).toEqual({ pattern: 'T-{seq}' });
  });

  it('QU05.28 turned off and on again, a setting typed here is there again', async () => {
    const flip = async (o: Opened) =>
      press(get(section(o, 'default'), 'switch', o.t('data.formula.default.on')));
    const o = await met(
      [],
      'x_labelled',
      async (o) => {
        await write(o, 'default', '"mine"');
        await flip(o);
      },
      (body) => ({ ...body, defaultValue: { formula: '"theirs"' } }),
    );
    await flip(o);
    await areaOf(o, 'default');
    await settle(400);
    expect((await saved(o, 'x_labelled')).defaultValue).toEqual({ formula: '"mine"' });
  });

  it('QU05.29 an index ticked and unticked here is not touched', async () => {
    const box = (o: Opened) =>
      get(form(o), 'checkbox', o.t('data.formula.indexed')) as HTMLInputElement;
    const o = await met(
      [],
      'x_parent',
      async (o) => {
        await press(box(o));
        await press(box(o));
      },
      (body) => ({ ...body, indexed: true }),
    );
    expect(box(o).checked).toBe(true);
    expect((await saved(o, 'x_parent')).indexed).toBe(true);
  });

  it("QU05.28 what was emptied here stays empty over somebody else's change", async () => {
    const o = await met(
      [],
      'x_labelled',
      async (o) => press(get(section(o, 'default'), 'switch', o.t('data.formula.default.on'))),
      (body) => ({ ...body, defaultValue: { formula: '"theirs"' }, required: true }),
    );
    const body = await saved(o, 'x_labelled');
    expect(body).not.toHaveProperty('defaultValue');
    expect(body.required).toBe(true);
  });

  it("QU05.28 checks and shows somebody else's formula, also in a section closed here", async () => {
    const o = await met(
      [],
      'x_total',
      async (o) => {
        await areaOf(o, 'showWhen');
        await settle(400);
        await press(get(section(o, 'showWhen'), 'button', o.t('data.formula.showWhen.title')));
      },
      (body) => ({ ...body, computed: { formula: 'rel.sum' }, showWhen: { formula: 'bad' } }),
    );
    expect(((await areaOf(o, 'showWhen')) as HTMLTextAreaElement).value).toBe('bad');
    expect(((await areaOf(o, 'computed')) as HTMLTextAreaElement).value).toBe('rel.sum');
    await settle(400);
    expect(form(o).querySelector('[data-slot="formula-mode"]')?.textContent).toBe(
      o.t('data.formula.mode.read'),
    );
    expect(saveButton(o, 'edit').disabled).toBe(true);
    await write(o, 'showWhen', 'x_amount > 1');
    const body = await saved(o, 'x_total');
    expect(body.computed).toEqual({ formula: 'rel.sum' });
    // Calculated when shown: such a field has no index.
    expect(body).not.toHaveProperty('indexed');
  });

  it('QU05.28 says so when somebody else removed the field whose form is open', async () => {
    const o = await met(
      [],
      'x_code',
      async (o) => {
        textIn(o, 'en').focus();
        await setValue(textIn(o, 'en'), 'Mine');
      },
      () => null,
    );
    expect(form(o)).toBeNull();
    const told = o.host.querySelector('[data-slot="field-gone"]') as HTMLElement;
    expect(told?.querySelector('[role="alert"]')?.textContent).toBe(
      o.t('data.field.gone', { name: 'code' }),
    );
    const close = get(told, 'button', o.t('common:close'));
    expect(document.activeElement).toBe(close);
    await press(close);
    expect(o.host.querySelector('[data-slot="field-gone"]')).toBeNull();
    expect(document.activeElement).toBe(get(o.host, 'button', o.t('data.field.add')));
    expect(o.source.calls.flat().filter((x) => x.op === 'add').length).toBe(FIELDS.length);
  });

  it('QU05.28 says nothing when the field was removed here', async () => {
    const o = await open();
    await editField(o, 'code');
    vi.stubGlobal('confirm', () => true);
    const told: Element[] = [];
    const seen = new MutationObserver(() => {
      told.push(...o.host.querySelectorAll('[data-slot="field-gone"]'));
    });
    seen.observe(o.host, { childList: true, subtree: true });
    await press(get(o.host, 'button', o.t('data.field.remove', { name: 'code' })));
    vi.unstubAllGlobals();
    seen.disconnect();
    expect(told).toEqual([]);
    expect(bodyOf(o.source, 'x_code')).toBeUndefined();
    expect(form(o)).toBeNull();
    expect(o.host.querySelector('[data-slot="field-gone"]')).toBeNull();
  });
});

describe('a formula that is not checked', () => {
  it('QU05.27 keeps the form from being saved while unchecked or refused', async () => {
    const o = await open();
    await addField(o, 'Note');
    await turnOn(o, 'showWhen');
    expect(saveButton(o, 'add').disabled).toBe(true);
    await setValue(await areaOf(o, 'showWhen'), 'true');
    expect(saveButton(o, 'add').disabled).toBe(true);
    await settle(400);
    expect(saveButton(o, 'add').disabled).toBe(false);
    await write(o, 'showWhen', 'bad');
    expect(saveButton(o, 'add').disabled).toBe(true);
    await turnOn(o, 'default');
    await write(o, 'default', '"x"');
    expect(saveButton(o, 'add').disabled).toBe(true);
    await write(o, 'showWhen', 'true');
    expect(saveButton(o, 'add').disabled).toBe(false);
    // Changed and closed at once: the new text was never checked.
    await setValue(await areaOf(o, 'default'), '"y"');
    await press(get(section(o, 'default'), 'button', o.t('data.formula.default.title')));
    await settle(400);
    expect(saveButton(o, 'add').disabled).toBe(true);
    // The closed section says that it is the one that holds back the save.
    expect(section(o, 'default').querySelector('[role="status"]')?.textContent).toBe(
      o.t('invalidSettings'),
    );
    expect(section(o, 'pattern').querySelector('[role="status"]')).toBeNull();
    await press(get(section(o, 'default'), 'button', o.t('data.formula.default.title')));
    await areaOf(o, 'default');
    await settle(400);
    expect(saveButton(o, 'add').disabled).toBe(false);
  });

  it('QU05.27 does not wait for a formula the form has no section for', async () => {
    const o = await open({
      fields: [
        field(PARENT, 'x_parent', {
          type: 'reference',
          targetTypeId: COMPANY,
          defaultValue: { formula: 'id' },
        }),
      ],
    });
    const before = bodyOf(o.source, 'x_parent');
    await editField(o, 'parent');
    await press(saveButton(o, 'edit'));
    expect(form(o)).toBeNull();
    expect(bodyOf(o.source, 'x_parent')).toEqual(before);
  });

  it('QU05.27 checks again when the type of a new field changes, in a closed section too', async () => {
    const o = await open();
    await addField(o, 'Sum', 'number');
    await turnOn(o, 'computed');
    await write(o, 'computed', 'x_amount');
    expect(saveButton(o, 'add').disabled).toBe(false);
    await press(get(section(o, 'computed'), 'button', o.t('data.formula.computed.title')));
    await setValue(get(form(o), 'combobox', o.t('data.field.type')), 'money');
    expect(saveButton(o, 'add').disabled).toBe(true);
    await press(get(section(o, 'computed'), 'button', o.t('data.formula.computed.title')));
    await areaOf(o, 'computed');
    await settle(400);
    expect(o.checks.at(-1)).toMatchObject({ fieldType: 'money' });
    expect(saveButton(o, 'add').disabled).toBe(false);
  });
});

describe('without the formula tools', () => {
  it.each([
    ['without the feature records.formulas', { features: ['core', 'builder'] }],
    ['without config.edit.data', { grants: only('config.edit.pages', 'customize') }],
    ['without api.formulas (staff)', { staff: true }],
  ] as [string, Given][])(
    'QU05.28 %s: no control, and the body goes back as it was',
    async (_n, given) => {
      const o = await open(given);
      for (const [name, key] of [
        ['total', 'x_total'],
        ['labelled', 'x_labelled'],
        ['numbered', 'x_numbered'],
        ['dateless', 'x_dateless'],
        ['parent', 'x_parent'],
      ] as const) {
        const before = structuredClone(bodyOf(o.source, key));
        await editField(o, name);
        expect(form(o).querySelector('[data-slot="formula-section"]')).toBeNull();
        expect(form(o).querySelector('[role="switch"], textarea')).toBeNull();
        expect(form(o).textContent).not.toContain(o.t('data.formula.indexed'));
        const readOnly = form(o).querySelector('[data-slot="computed-read-only"]');
        const required = get(form(o), 'checkbox', o.t('data.field.required')) as HTMLInputElement;
        if (key === 'x_total') {
          expect(readOnly?.textContent).toBe(
            o.t('data.formula.computed.readOnly', { formula: 'x_amount * 2' }),
          );
          expect(readOnly?.querySelector('code')?.textContent).toBe('x_amount * 2');
        } else expect(readOnly).toBeNull();
        expect(required.disabled).toBe(key === 'x_total');
        await press(saveButton(o, 'edit'));
        // It was saved: a form that cannot be saved would leave the body as it was, too.
        expect(form(o)).toBeNull();
        expect(bodyOf(o.source, key)).toEqual(before);
        await editField(o, name);
        await setValue(form(o).querySelector('input[aria-label="Text in en"]'), 'Renamed');
        await press(saveButton(o, 'edit'));
        expect(bodyOf(o.source, key)).toEqual({ ...before, name: { en: 'Renamed' } });
      }
      expect(o.checks).toEqual([]);
    },
  );
});

describe('the index of a reference', () => {
  it('QU05.29 can be set and taken away', async () => {
    const o = await open();
    await editField(o, 'parent');
    const index = () => get(form(o), 'checkbox', o.t('data.formula.indexed'));
    await press(index());
    await press(saveButton(o, 'edit'));
    expect(bodyOf(o.source, 'x_parent').indexed).toBe(true);
    await editField(o, 'parent');
    expect((index() as HTMLInputElement).checked).toBe(true);
    await press(index());
    await press(saveButton(o, 'edit'));
    expect(bodyOf(o.source, 'x_parent')).not.toHaveProperty('indexed');
  });
});

describe('names, roles and keys of every state', () => {
  /** Every control of `root` as `role name`; a control without either fails. */
  const controls = (root: ParentNode) =>
    [...root.querySelectorAll(CONTROLS)]
      .filter((el) => !el.closest('[hidden]'))
      .map((el) => {
        const role = roleOf(el);
        const name = nameOf(el);
        expect(name, el.outerHTML).not.toBe('');
        expect(all(root, role, name)).toContain(el);
        return `${role} ${name}`;
      });

  it.each([
    ['en', english],
    ['ar-XB', arabic],
  ])(
    'QU05.38 finds every control by role and name, closed, open and in the dialog (%s)',
    async (code, lang) => {
      const o = await open({ lang });
      const t = o.t;
      if (code === 'ar-XB') expect(t('data.formula.computed.title')).not.toBe('Computed value');
      await editField(o, 'code');
      const base = [
        `textbox ${t('forms.languageText', { lang: 'en' })}`,
        `checkbox ${t('data.field.required')}`,
        `button ${t('data.formula.computed.title')}`,
        `button ${t('data.formula.default.title')}`,
        `button ${t('data.formula.showWhen.title')}`,
        `button ${t('data.formula.pattern.title')}`,
        `button ${t('data.field.save')}`,
        `button ${t('data.cancel')}`,
      ];
      expect(controls(form(o))).toEqual(expect.arrayContaining(base));
      for (const key of SECTIONS) section(o, key);

      for (const key of ['default', 'showWhen', 'pattern'] as const) await turnOn(o, key);
      await write(o, 'default', '"a"');
      await write(o, 'showWhen', 'true');
      await setValue(get(form(o), 'textbox', t('data.formula.pattern.label')), '{YY}{seq}');
      for (const key of ['default', 'showWhen'] as const) {
        expect(controls(section(o, key))).toEqual(
          expect.arrayContaining([
            `switch ${t(`data.formula.${key}.on`)}`,
            `textbox ${t(`data.formula.${key}.label`)}`,
          ]),
        );
      }
      expect(controls(section(o, 'pattern'))).toEqual([
        `button ${t('data.formula.pattern.title')}`,
        `switch ${t('data.formula.pattern.on')}`,
        `textbox ${t('data.formula.pattern.label')}`,
        `combobox ${t('data.formula.pattern.dateField')}`,
        `combobox ${t('data.formula.pattern.perField')}`,
      ]);
      await turnOn(o, 'computed');
      await write(o, 'computed', 'rel.amount');
      expect(controls(form(o))).toEqual(
        expect.arrayContaining([
          `switch ${t('data.formula.computed.on')}`,
          `textbox ${t('data.formula.computed.label')}`,
          `switch ${t('data.formula.stored.label')}`,
        ]),
      );

      const stored = get(form(o), 'switch', t('data.formula.stored.label'));
      stored.focus();
      await press(stored);
      const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
      expect(nameOf(dialog)).toBe(t('data.formula.stored.confirmTitle'));
      expect(dialog.contains(document.activeElement)).toBe(true);
      // Without it the dialog stands outside the screen from right to left (seen in Chromium).
      expect(dialog.className).toContain('rtl:translate-x-[50%]');
      expect(controls(dialog)).toEqual([
        `button ${t('data.formula.stored.cancel')}`,
        `button ${t('data.formula.stored.accept')}`,
      ]);
      await act(async () => {
        document.activeElement?.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
        );
      });
      await settle();
      expect(document.querySelector('[role="dialog"]')).toBeNull();
      expect(document.activeElement).toBe(stored);
    },
  );

  it('QU05.38 keeps the form inside a narrow screen (390 and 1280 px)', async () => {
    const o = await open();
    await editField(o, 'code');
    // The classes that hold at both widths: the table scrolls by itself, the form has a row of
    // its own and is never wider than the screen.
    expect(o.host.querySelector('[data-slot="field-table"]')?.parentElement?.className).toContain(
      'overflow-x-auto',
    );
    const cell = form(o).closest('tr[data-slot="field-edit-row"] > td');
    expect(cell?.getAttribute('colspan')).toBe('4');
    expect(form(o).className).toContain('min-w-0');
    // The table may be scrolled to its "Change" buttons: the form stays where it is seen.
    expect(form(o).className).toContain('sticky start-0');
    expect(form(o).className).toContain('max-w-[calc(100vw-2rem)]');
  });
});
