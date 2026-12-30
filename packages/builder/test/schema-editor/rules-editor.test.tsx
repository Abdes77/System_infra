// The rules of a record type (QU05.30) and the roles and names of their controls (QU05.38). The API
// is the app's own oRPC client with only its link faked, and the draft is the memory source that
// applies the operations as the server does.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import type { DraftOp, RecordTypeBody } from '@erp/config';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { Builder, type BuilderApi } from '../../src/index.tsx';
import { i18n as english, setValue } from '../forms/helpers.tsx';
import { COMPANY, id, live, memorySource, settle } from './helpers.tsx';

const arabic = await initI18n({
  lang: 'ar-XB',
  fetcher: async () => ({
    ok: true,
    json: async () => JSON.parse(readFileSync('packages/i18n/locales/ar-XB.json', 'utf8')),
  }),
});

const registry = createRegistry();
registerStandardBlocks(registry);

const AMOUNT = id(50);
const ENTITY = id(51);
const field = (fieldId: string, key: string, type: 'number' | 'legalEntity'): DraftOp => ({
  op: 'add',
  object: {
    id: fieldId,
    kind: 'field',
    key,
    body: { typeId: COMPANY, type, name: { en: key.slice(2) }, order: 20 },
  },
});

type Rule = NonNullable<RecordTypeBody['rules']>[number];
const rule = (n: number, more: Partial<Rule> = {}): Rule => ({
  id: id(200 + n),
  check: `x_amount > ${n}`,
  message: { en: `Too small ${n}` },
  ...more,
});

const ON = ['core', 'builder', 'records.formulas'];

let cleanup: (() => void) | undefined;
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
});

interface Given {
  rules?: Rule[];
  features?: string[];
  lang?: typeof english;
  /** The status the server answers. */
  status?: unknown[];
}

async function open(given: Given = {}) {
  const source = memorySource();
  const body = () => live(source).find((o) => o.id === COMPANY)?.body as RecordTypeBody;
  const seed: DraftOp[] = [
    field(AMOUNT, 'x_amount', 'number'),
    field(ENTITY, 'x_entity', 'legalEntity'),
  ];
  await source.apply(source.state(), seed);
  if (given.rules) {
    await source.apply(source.state(), [
      { op: 'update', id: COMPANY, body: { ...body(), rules: given.rules } },
    ]);
  }
  source.calls.length = 0;
  const checks: unknown[] = [];
  const app = createRequire(join(import.meta.dirname, '../../../../apps/client/package.json'));
  const { createORPCClient } = app('@orpc/client') as {
    createORPCClient(link: { call(path: readonly string[], input: unknown): Promise<unknown> }): {
      me: unknown;
    };
  };
  const api = createORPCClient({
    call: async (path, input) => {
      const name = path.join('.');
      if (name === 'me.get') return { features: given.features ?? ON };
      if (name === 'formulas.functions') return { functions: [] };
      if (name === 'formulas.status') return { fields: given.status ?? [] };
      if (name === 'formulas.check') {
        checks.push(input);
        const { formula } = input as { formula: string };
        return formula.includes('bad')
          ? { ok: false, issues: [{ code: 'unknown_name', from: 0, to: 3 }] }
          : { ok: true, resultType: 'boolean', issues: [] };
      }
      throw new Error(`unexpected call ${name}`);
    },
  });

  const lang = given.lang ?? english;
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <I18nextProvider i18n={lang}>
        <Builder api={api as unknown as BuilderApi} registry={registry} source={source} />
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
  await press(all(host, 'button', t('sections.data'))[0]);
  await press(host.querySelector('[data-slot="type-list"] [data-type-key="company"]'));
  return { host, source, checks, t, body };
}

async function press(el: Element | null | undefined) {
  if (!el) throw new Error('press: no element');
  await act(async () => {
    (el as HTMLElement).focus();
    (el as HTMLElement).click();
  });
  await settle();
}

// --- a `getByRole`: the role and the accessible name of an element.

const CONTROLS = 'button, input, select, textarea';

function roleOf(el: Element): string {
  const explicit = el.getAttribute('role');
  if (explicit) return explicit;
  const tags: Record<string, string> = {
    BUTTON: 'button',
    SELECT: 'combobox',
    TEXTAREA: 'textbox',
    INPUT: 'textbox',
    SECTION: 'region',
    H3: 'heading',
  };
  return tags[el.tagName] ?? '';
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
  return ['BUTTON', 'H3'].includes(el.tagName) ? textOf(el).trim() : '';
}

const all = (root: ParentNode, role: string, name: string) =>
  [...root.querySelectorAll(`${CONTROLS}, section, h3, [role]`)].filter(
    (el) => !el.closest('[hidden]') && roleOf(el) === role && nameOf(el) === name,
  ) as HTMLElement[];
function get(root: ParentNode, role: string, name: string): HTMLElement {
  const found = all(root, role, name);
  if (found.length !== 1) throw new Error(`${found.length} of ${role} "${name}"`);
  return found[0] as HTMLElement;
}
/** Every control under `root` has a name by which `get` finds it; answers them as `role name`. */
function controls(root: Element): string[] {
  return [...root.querySelectorAll(CONTROLS)].map((el) => {
    const name = nameOf(el);
    expect(name, el.outerHTML).not.toBe('');
    expect(all(root, roleOf(el), name)).toContain(el);
    return `${roleOf(el)} ${name}`;
  });
}

type Opened = Awaited<ReturnType<typeof open>>;
const editor = ({ host, t }: Opened) => get(host, 'region', t('data.rules.title'));
const addButton = (o: Opened) =>
  get(editor(o), 'button', o.t('data.rules.add')) as HTMLButtonElement;
const ruleForm = ({ host }: Opened) => host.querySelector<HTMLElement>('[data-slot="rule-form"]');
const dialog = () => document.querySelector<HTMLElement>('[data-slot="rule-remove"]');
const save = (o: Opened) =>
  get(ruleForm(o) as HTMLElement, 'button', o.t('data.rules.save')) as HTMLButtonElement;

async function area(o: Opened): Promise<HTMLElement> {
  for (let i = 0; i < 100; i++) {
    const found = ruleForm(o)?.querySelector('textarea');
    if (found) return found;
    await settle();
  }
  throw new Error('no editor');
}
/** Types a formula and waits past the pause after which it is checked. */
async function write(o: Opened, formula: string) {
  await setValue(await area(o), formula);
  await settle(400);
}
const message = (o: Opened, value: string) => setValue(ruleForm(o)?.querySelector('input'), value);
const sentBody = (o: Opened) => {
  const ops = o.source.calls.at(-1) as Extract<DraftOp, { op: 'update' }>[];
  expect(ops.map((x) => [x.op, x.id])).toEqual([['update', COMPANY]]);
  return ops[0]?.body as RecordTypeBody;
};

describe('the rules of a record type', () => {
  it('QU05.30 adds a rule with a checked formula, a message and a field', async () => {
    const o = await open();
    const before = o.body();
    expect(editor(o).textContent).toContain(o.t('data.rules.none'));
    await press(addButton(o));
    expect(save(o).disabled).toBe(true);

    await message(o, 'Too small');
    expect(save(o).disabled).toBe(true);
    await write(o, 'bad');
    expect(save(o).disabled).toBe(true);
    await write(o, 'x_amount > 0');
    expect(o.checks.at(-1)).toEqual({ typeId: COMPANY, formula: 'x_amount > 0', purpose: 'rule' });
    expect(save(o).disabled).toBe(false);
    await message(o, ' ');
    expect(save(o).disabled).toBe(true);
    await message(o, 'Too small');

    const select = get(ruleForm(o) as HTMLElement, 'combobox', o.t('data.rules.field'));
    expect([...select.querySelectorAll('option')].map((x) => x.textContent)).toEqual([
      o.t('data.rules.wholeRecord'),
      'Name',
      'amount',
      'entity',
    ]);
    await setValue(select, AMOUNT);
    await press(save(o));

    const sent = sentBody(o);
    expect(sent).toEqual({
      ...before,
      rules: [
        {
          id: expect.stringMatching(/^[0-9a-f-]{36}$/),
          check: 'x_amount > 0',
          message: { en: 'Too small' },
          fieldId: AMOUNT,
        },
      ],
    });
    expect(ruleForm(o)).toBeNull();
    expect(document.activeElement).toBe(addButton(o));
    const listed = editor(o).querySelector('[data-slot="rule"]') as HTMLElement;
    expect(listed.textContent).toContain('Too small');
    expect(listed.querySelector('code')?.textContent).toBe('x_amount > 0');
    expect(listed.textContent).toContain('amount');
  });

  it('QU05.30 changes a rule and keeps its id; the whole record has no field', async () => {
    const o = await open({ rules: [rule(1, { fieldId: AMOUNT }), rule(2)] });
    await press(get(editor(o), 'button', o.t('data.rules.edit', { n: 1 })));
    expect(((await area(o)) as HTMLTextAreaElement).value).toBe('x_amount > 1');
    await settle(400);
    expect(save(o).disabled).toBe(false);
    await message(o, 'Changed');
    await setValue(ruleForm(o)?.querySelector('select'), '');
    await press(save(o));
    expect(sentBody(o).rules).toEqual([
      { id: id(201), check: 'x_amount > 1', message: { en: 'Changed' } },
      rule(2),
    ]);
    expect(document.activeElement).toBe(addButton(o));
  });

  it('QU05.30 shows the rule chosen last in the form, and Cancel writes nothing', async () => {
    const o = await open({ rules: [rule(1), rule(2)] });
    await press(get(editor(o), 'button', o.t('data.rules.edit', { n: 1 })));
    await area(o);
    const second = get(editor(o), 'button', o.t('data.rules.edit', { n: 2 }));
    await press(second);
    expect(((await area(o)) as HTMLTextAreaElement).value).toBe('x_amount > 2');
    await press(get(ruleForm(o) as HTMLElement, 'button', o.t('data.cancel')));
    expect(ruleForm(o)).toBeNull();
    expect(document.activeElement).toBe(second);
    expect(o.source.calls).toEqual([]);
  });

  it('QU05.30 keeps the form and what was typed when the draft refuses the rule', async () => {
    const o = await open();
    await press(addButton(o));
    await message(o, 'Kept');
    await write(o, 'x_amount > 0');
    o.source.refuse = true;
    await press(save(o));
    expect(ruleForm(o)?.querySelector('input')?.value).toBe('Kept');
    expect(ruleForm(o)?.querySelector('textarea')?.value).toBe('x_amount > 0');
    expect(o.host.querySelector('[data-slot="builder-error"]')?.textContent).toBe('refused');
  });

  it("QU05.30 a save that meets somebody else's change loses neither the text nor their rule", async () => {
    const o = await open({ rules: [rule(1)] });
    await press(addButton(o));
    await message(o, 'Mine');
    await write(o, 'x_amount > 9');
    // Somebody else adds a rule to the draft in the meantime: this draft is an old one now.
    await o.source.apply(o.source.state(), [
      { op: 'update', id: COMPANY, body: { ...o.body(), rules: [rule(1), rule(2)] } },
    ]);
    await press(save(o));
    expect(o.host.querySelector('[data-slot="builder-error"]')?.textContent).toBe('stale rev');
    expect(ruleForm(o)?.querySelector('input')?.value).toBe('Mine');
    expect(o.body().rules).toEqual([rule(1), rule(2)]);
    expect(editor(o).textContent).toContain('Too small 2');
    await press(save(o));
    expect(sentBody(o).rules).toEqual([
      rule(1),
      rule(2),
      { id: expect.any(String), check: 'x_amount > 9', message: { en: 'Mine' } },
    ]);
  });

  it('QU05.30 a save that touches nothing sends the record type as it is stored', async () => {
    const rules: Rule[] = [
      rule(1),
      { ...rule(2), message: { en: 'Two', fr: 'Deux', ar: 'اثنان' } },
      { ...rule(3), fieldId: '0190f000-0000-7000-8000-000000000077' },
    ];
    const o = await open({ rules });
    const before = structuredClone(o.body());
    for (const n of [1, 2, 3]) {
      await press(get(editor(o), 'button', o.t('data.rules.edit', { n })));
      await area(o);
      await settle(400);
      await press(save(o));
      expect(sentBody(o)).toStrictEqual(before);
    }
  });

  it("QU05.30 puts nothing old over somebody else's change of the same rule", async () => {
    const o = await open({ rules: [rule(1)] });
    await press(get(editor(o), 'button', o.t('data.rules.edit', { n: 1 })));
    await area(o);
    await message(o, 'Mine');
    await settle(400);
    await o.source.apply(o.source.state(), [
      {
        op: 'update',
        id: COMPANY,
        body: { ...o.body(), rules: [{ ...rule(1), check: 'x_amount > 7' }] },
      },
    ]);
    await press(save(o));
    await settle(400);
    // The form shows what it will save.
    expect(ruleForm(o)?.querySelector('textarea')?.value).toBe('x_amount > 7');
    await press(save(o));
    expect(sentBody(o).rules).toEqual([
      { ...rule(1), check: 'x_amount > 7', message: { en: 'Mine' } },
    ]);
  });

  it("QU05.30 merges each language, and lets a person put somebody else's change back", async () => {
    const before = rule(1, { message: { en: 'Old', fr: 'Ancien' }, fieldId: AMOUNT });
    const o = await open({ rules: [before] });
    await press(get(editor(o), 'button', o.t('data.rules.edit', { n: 1 })));
    await area(o);
    await message(o, 'Mine');
    await settle(400);
    const theirs = rule(1, {
      check: 'x_amount > 7',
      message: { en: 'Old', fr: 'Nouveau' },
      fieldId: ENTITY,
    });
    await o.source.apply(o.source.state(), [
      { op: 'update', id: COMPANY, body: { ...o.body(), rules: [theirs] } },
    ]);
    const typed = ruleForm(o)?.querySelector('input') as HTMLInputElement;
    typed.focus();
    // Not `press`: the focus stays in the text, as when the draft is loaded again by itself.
    await act(async () => save(o).click());
    await settle(400);
    expect(document.activeElement).toBe(typed);
    const shown = () =>
      [...(ruleForm(o)?.querySelectorAll('input, textarea, select') ?? [])]
        .slice(0, 4)
        .map((x) => (x as HTMLInputElement).value);
    expect(shown()).toEqual(['x_amount > 7', 'Mine', 'Nouveau', expect.any(String)]);
    const at = ruleForm(o)?.querySelector<HTMLSelectElement>(
      `#${CSS.escape(get(ruleForm(o) as HTMLElement, 'combobox', o.t('data.rules.field')).id)}`,
    );
    expect(at?.value).toBe(ENTITY);
    // Back to what they were when the form was opened, on purpose.
    await write(o, 'x_amount > 1');
    await setValue(at, AMOUNT);
    expect(((await area(o)) as HTMLTextAreaElement).value).toBe('x_amount > 1');
    expect(at?.value).toBe(AMOUNT);
    await press(save(o));
    expect(sentBody(o).rules).toStrictEqual([
      { ...before, message: { en: 'Mine', fr: 'Nouveau' } },
    ]);
  });

  it('QU05.30 keeps the form of a rule somebody else removed or moved', async () => {
    const o = await open({ rules: [rule(1), rule(2)] });
    await press(get(editor(o), 'button', o.t('data.rules.edit', { n: 1 })));
    await area(o);
    await message(o, 'Typed');
    const others = async (rules: Rule[]) => {
      await o.source.apply(o.source.state(), [
        { op: 'update', id: COMPANY, body: { ...o.body(), rules } },
      ]);
      await press(save(o));
      expect(ruleForm(o)?.querySelector('input')?.value).toBe('Typed');
    };
    await settle(400);
    await others([rule(2), rule(1)]);
    expect(ruleForm(o)?.querySelector('h4')?.textContent).toBe(o.t('data.rules.edit', { n: 2 }));
    await others([rule(2)]);
    expect(ruleForm(o)?.querySelector('h4')?.textContent).toBe(o.t('data.rules.add'));
    await press(save(o));
    expect(sentBody(o).rules).toEqual([
      rule(2),
      { id: expect.any(String), check: 'x_amount > 1', message: { en: 'Typed' } },
    ]);
  });

  it('QU05.38 gives the focus to Add when the rule that was opened is gone', async () => {
    const o = await open({ rules: [rule(1)] });
    await press(get(editor(o), 'button', o.t('data.rules.edit', { n: 1 })));
    await area(o);
    await settle(400);
    const { rules: _gone, ...body } = o.body();
    await o.source.apply(o.source.state(), [{ op: 'update', id: COMPANY, body }]);
    await press(save(o));
    await press(get(ruleForm(o) as HTMLElement, 'button', o.t('data.cancel')));
    expect(document.activeElement).toBe(addButton(o));
  });

  it('QU05.30 lets no change of a field go out while a rule is saved: it would undo the rule', async () => {
    const o = await open();
    const removeField = () =>
      get(o.host, 'button', o.t('data.field.remove', { name: 'amount' })) as HTMLButtonElement;
    await press(get(o.host, 'button', o.t('data.field.edit', { name: 'amount' })));
    const saveField = () => get(o.host, 'button', o.t('data.field.save')) as HTMLButtonElement;
    await press(addButton(o));
    await message(o, 'Mine');
    await write(o, 'x_amount > 9');
    expect([removeField().disabled, saveField().disabled]).toEqual([false, false]);
    const apply = o.source.apply;
    let go = () => {};
    o.source.apply = async (...args) => {
      await new Promise<void>((resolve) => {
        go = resolve;
      });
      return apply(...args);
    };
    await press(save(o));
    expect([removeField().disabled, saveField().disabled]).toEqual([true, true]);
    go();
    await settle();
    expect(o.body().rules).toHaveLength(1);
    expect([removeField().disabled, saveField().disabled]).toEqual([false, false]);
  });

  it('QU05.30 says when a message is too long', async () => {
    const o = await open();
    await press(addButton(o));
    await write(o, 'x_amount > 0');
    await message(o, 'm'.repeat(200));
    expect(save(o).disabled).toBe(false);
    expect(ruleForm(o)?.querySelector('[data-slot="field-errors"]')).toBeNull();
    await message(o, 'm'.repeat(201));
    expect(save(o).disabled).toBe(true);
    expect(ruleForm(o)?.querySelector('[data-slot="field-errors"]')?.textContent).toBe(
      o.t('theme.tooLong', { max: 200 }),
    );
  });

  it('QU05.38 moves the focus to the form, which stands under a long list', async () => {
    const o = await open({ rules: [rule(1), rule(2)] });
    await press(get(editor(o), 'button', o.t('data.rules.edit', { n: 1 })));
    expect(document.activeElement).toBe(ruleForm(o)?.querySelector('h4'));
    expect(document.activeElement?.textContent).toBe(o.t('data.rules.edit', { n: 1 }));
    await press(addButton(o));
    expect(document.activeElement).toBe(ruleForm(o)?.querySelector('h4'));
    expect(document.activeElement?.textContent).toBe(o.t('data.rules.add'));
  });

  it('QU05.30 removes a rule after asking; the last one takes `rules` with it', async () => {
    const o = await open({ rules: [rule(1), rule(2)] });
    const remove = () => get(editor(o), 'button', o.t('data.rules.remove', { n: 1 }));
    const first = remove();
    await press(first);
    expect(dialog()?.textContent).toContain(o.t('data.rules.confirmRemove'));
    await press(get(dialog() as HTMLElement, 'button', o.t('data.cancel')));
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(first);
    expect(o.source.calls).toEqual([]);

    await press(remove());
    await press(get(dialog() as HTMLElement, 'button', o.t('forms.removeShort')));
    expect(sentBody(o).rules).toEqual([rule(2)]);
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(addButton(o));

    await press(remove());
    await press(get(dialog() as HTMLElement, 'button', o.t('forms.removeShort')));
    expect('rules' in sentBody(o)).toBe(false);
    expect(editor(o).textContent).toContain(o.t('data.rules.none'));
  });

  it('QU05.30 closes the form of a rule that is removed', async () => {
    const o = await open({ rules: [rule(1)] });
    await press(get(editor(o), 'button', o.t('data.rules.edit', { n: 1 })));
    await press(get(editor(o), 'button', o.t('data.rules.remove', { n: 1 })));
    await press(get(dialog() as HTMLElement, 'button', o.t('forms.removeShort')));
    expect(ruleForm(o)).toBeNull();
  });

  it('QU05.30 offers no 51st rule', async () => {
    const o = await open({ rules: Array.from({ length: 49 }, (_, n) => rule(n)) });
    expect(addButton(o).disabled).toBe(false);
    expect(editor(o).textContent).not.toContain(o.t('data.rules.full'));
    await press(addButton(o));
    await message(o, 'The fiftieth');
    await write(o, 'x_amount > 0');
    await press(save(o));
    expect(sentBody(o).rules).toHaveLength(50);
    expect(addButton(o).disabled).toBe(true);
    expect(editor(o).textContent).toContain(o.t('data.rules.full'));
    // The disabled button cannot take the focus: the heading of the rules does.
    expect(document.activeElement).toBe(get(editor(o), 'heading', o.t('data.rules.title')));
  });

  it('QU05.30 lists the rules read-only without the formula tools', async () => {
    const o = await open({ rules: [rule(1)], features: ['core', 'builder'] });
    expect(editor(o).textContent).toContain('Too small 1');
    expect(editor(o).textContent).toContain('x_amount > 1');
    expect(editor(o).querySelectorAll(CONTROLS)).toHaveLength(0);
    cleanup?.();
    const none = await open({ features: ['core', 'builder'] });
    expect(none.host.querySelector('[data-slot="rules-editor"]')).toBeNull();
  });
});

describe('roles and names', () => {
  it.each([
    ['en', english],
    ['ar-XB', arabic],
  ] as const)(
    'QU05.38 finds every control by role and name, empty, full and while removing (%s)',
    async (_code, lang) => {
      const empty = await open({ lang });
      const t = empty.t;
      expect(controls(editor(empty))).toEqual([`button ${t('data.rules.add')}`]);
      await press(addButton(empty));
      await area(empty);
      get(ruleForm(empty) as HTMLElement, 'textbox', t('data.rules.formula'));
      get(ruleForm(empty) as HTMLElement, 'combobox', t('data.rules.field'));
      get(ruleForm(empty) as HTMLElement, 'button', t('data.rules.save'));
      get(ruleForm(empty) as HTMLElement, 'button', t('data.cancel'));
      controls(editor(empty));
      cleanup?.();

      const full = await open({ lang, rules: Array.from({ length: 50 }, (_, n) => rule(n)) });
      const names = controls(editor(full));
      expect(names).toHaveLength(101);
      expect(names).toContain(`button ${t('data.rules.edit', { n: 50 })}`);
      expect(names).toContain(`button ${t('data.rules.remove', { n: 50 })}`);
      await press(get(editor(full), 'button', t('data.rules.remove', { n: 50 })));
      expect(get(document.body, 'dialog', t('data.rules.remove', { n: 50 }))).toBe(dialog());
      expect(dialog()?.contains(document.activeElement)).toBe(true);
      expect(controls(dialog() as HTMLElement)).toEqual([
        `button ${t('data.cancel')}`,
        `button ${t('forms.removeShort')}`,
      ]);
    },
  );

  it.each([
    ['en', english],
    ['ar-XB', arabic],
  ] as const)('QU05.38 says "being calculated" as a status (%s)', async (_code, lang) => {
    const o = await open({
      lang,
      status: [
        { fieldId: AMOUNT, typeId: COMPANY, state: 'filling', done: 0, total: null, error: null },
      ],
    });
    const line = o.host.querySelector('[data-field-key="x_amount"] [role="status"]');
    expect(line?.textContent).toBe(o.t('data.status.fillingOpen'));
  });
});
