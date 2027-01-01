// Which names the inputs of a workflow offer: the draft in the browser holds the fields hidden from
// the person too, and no list may name one, on the record that starts it, behind a relation or on a
// record an earlier step made. The check behind it is the language's own, on the draft without what
// is hidden, as the server's `formulas.check` answers.
import { type DraftOp, effectiveConfig, type FieldBody, toSchemaView } from '@erp/config';
import { planFormula } from '@erp/records/formula/server';
import type { Step, WorkflowBody, WorkflowIssue } from '@erp/workflow';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { byLabel, click, type Mounted, setValue } from '../forms/helpers.tsx';
import '@erp/ui/formula-editor';
import { ALL_FEATURES, DEAL, flow, id, ON_DEAL, SALES, STEP, STEP_2 } from './fixtures.ts';
import { options, typeFormula } from './formula.ts';
import {
  button,
  dialog,
  memorySource,
  openMenu,
  openWorkflows,
  press,
  type Source,
  settle,
} from './helpers.tsx';
import { appears } from './wait.ts';

const [COMPANY, VAULT, STRAY] = [110, 111, 112].map(id) as [string, string, string];
const [SECRET, REF, VAULT_REF, SELLER, HIDDEN_SELLER, NEW, SUM] = [
  120, 121, 122, 123, 124, 125, 126,
].map(id) as [string, string, string, string, string, string, string];
const [CITY, COMPANY_SECRET, CODE, NOTE, INNER, HIDDEN_SPY] = [130, 131, 132, 133, 134, 135].map(
  id,
) as [string, string, string, string, string, string];

const type = (typeId: string, key: string): DraftOp => ({
  op: 'add',
  object: {
    id: typeId,
    kind: 'record_type',
    key,
    body: { name: { en: key }, pluralName: { en: key }, storage: 'json' },
  },
});
const field = (
  fieldId: string,
  key: string,
  typeId: string,
  more: Partial<FieldBody> = {},
): DraftOp => ({
  op: 'add',
  object: {
    id: fieldId,
    kind: 'field',
    key,
    // Told apart from the key, which a formula of the workflow's own may hold.
    body: { typeId, type: 'number', name: { en: key.toUpperCase() }, order: 50, ...more },
  },
});
const to = (targetTypeId: string): Partial<FieldBody> => ({ type: 'reference', targetTypeId });
const FIELDS: DraftOp[] = [
  type(COMPANY, 'x_company'),
  type(VAULT, 'x_vault'),
  // No relation leads to it.
  type(STRAY, 'x_stray'),
  field(SECRET, 'x_secret', DEAL),
  field(REF, 'x_buyer', DEAL, to(COMPANY)),
  field(VAULT_REF, 'x_safe', DEAL, to(VAULT)),
  field(SELLER, 'x_seller', DEAL, { type: 'user' }),
  field(HIDDEN_SELLER, 'x_scout', DEAL, { type: 'user' }),
  field(HIDDEN_SPY, 'x_spy', DEAL, { type: 'user' }),
  field(CITY, 'x_city', COMPANY),
  field(COMPANY_SECRET, 'x_rating', COMPANY),
  field(CODE, 'x_code', VAULT),
  // Only in the draft: one anybody may see, and one calculated from what is hidden.
  field(NEW, 'x_new', DEAL),
  field(NOTE, 'x_note', STRAY),
  field(INNER, 'x_inner', STRAY, { required: true, order: 40 }),
  field(SUM, 'x_sum', DEAL, { computed: { formula: 'x_secret + 1' } }),
];
const HIDDEN = new Set([SECRET, HIDDEN_SELLER, HIDDEN_SPY, COMPANY_SECRET, SUM, INNER]);
const ONLY_DRAFT = new Set([NEW, SUM, NOTE, INNER]);

const wait: Step = { id: STEP_2, type: 'wait', until: { formula: 'TODAY()' } } as Step;
const made: Step = {
  id: STEP,
  type: 'createRecord',
  typeId: STRAY,
  values: {},
  saveAs: 'made',
  next: STEP_2,
};

let view: Mounted | undefined;
afterEach(async () => {
  view?.unmount();
  view = undefined;
  await settle();
  document.body.innerHTML = '';
});

/** The page of a workflow with these steps, for a member (or staff, for whom nothing is hidden). */
interface Given {
  tools?: boolean;
  staff?: boolean;
  trigger?: WorkflowBody['trigger'];
  /** The answer of `workflows.check`. */
  issues?: WorkflowIssue[];
  /** The list stays open. */
  list?: boolean;
  /** `config.resolved` answers not before this. */
  until?: Promise<void>;
  /** `config.resolved` fails while this says so. */
  offline?: { now: boolean };
}
async function open(steps: Step[], given: Given = {}) {
  const trigger = given.trigger ?? { kind: 'record', typeId: DEAL, on: ['created'] };
  const body = flow('Tell sales', trigger, { start: steps[0]?.id, steps });
  const source = memorySource({ workflows: [{ id: ON_DEAL, key: 'w', body }] });
  await source.apply(await source.load(), FIELDS);
  const now = await source.load();
  const schema = toSchemaView(effectiveConfig({ layers: now.layers, doc: now.doc }));
  const visible = () => ({
    types: schema.types
      .filter((t) => t.id !== VAULT)
      .map((t) => ({ ...t, fields: t.fields.filter((f) => !HIDDEN.has(f.id)) })),
  });
  const answer = () => ({
    config: {
      recordTypes: schema.types.map((t) => ({
        id: t.id,
        access: { read: { allow: t.id !== VAULT } },
        fields: t.fields
          .filter((f) => !HIDDEN.has(f.id) && !ONLY_DRAFT.has(f.id))
          .map((f) => ({ id: f.id })),
      })),
    },
  });
  const resolved = vi.fn(async () => {
    await given.until;
    if (given.offline?.now) throw new Error('offline');
    return answer();
  });
  const check = vi.fn(async (input: { typeId: string; formula: string }) => {
    const planned = planFormula(visible(), input.typeId, input.formula, 'rule');
    return planned.ok ? { ok: true, issues: [] } : { ok: false, issues: planned.issues };
  });
  const opened = await openWorkflows({
    source,
    features: [...ALL_FEATURES, ...(given.tools === false ? [] : ['records.formulas'])],
    formulas: { check, functions: async () => ({ functions: [] }) },
    ...(given.staff ? {} : { resolved }),
    ...(given.issues ? { check: async () => ({ issues: given.issues, features: [] }) } : {}),
  });
  view = opened.view;
  if (!given.list) await press((await openMenu(opened.host, 'w'))('Open'), 'Enter');
  return { host: opened.host, resolved, check, source };
}

const area = () =>
  dialog()?.querySelector<HTMLTextAreaElement>('[data-slot="formula-input"] textarea') ?? null;
/** Opens what a button opens and waits for its formula. */
async function drawer(host: ParentNode, button: string, needsArea = true) {
  await press(host.querySelector<HTMLElement>(button), 'Enter');
  if (needsArea) await appears(area, 'no formula');
}
/** What the list offers for `text`, joined; with `known`, once that is in it: names come with an answer. */
async function suggested(text: string, known = ''): Promise<string> {
  area()?.focus();
  await typeFormula(area(), text);
  const names = () =>
    options()
      .map((o) => o.textContent)
      .join(' ');
  return appears(() => (names().includes(known) ? names() : null), `${known} is not offered`);
}
const UNNAMED = 'a field you may not see';
/** All that the drawer or dialog says, also to a screen reader. */
const told = () => {
  const all = [...(dialog()?.querySelectorAll('[aria-label]') ?? [])];
  return [dialog()?.textContent, ...all.map((e) => e.getAttribute('aria-label'))].join(' ');
};
const optionsOf = (select: Element | null | undefined) =>
  [...(select?.querySelectorAll('option') ?? [])].map((o) => o.textContent);
const lists = (label: string) => [
  ...(dialog()?.querySelectorAll<HTMLSelectElement>(`select[aria-label="${label}"]`) ?? []),
];
/** The list of this name and place, once it offers `name`. */
const listWith = (label: string, name: string, nth = 0) =>
  appears(() => {
    const list = lists(label)[nth];
    return optionsOf(list).includes(name) ? list : null;
  }, `${label} does not offer ${name}`);
const save = async () => {
  await click(dialog()?.querySelector('[data-slot="drawer-save"]'));
  await settle();
  expect(dialog()).toBeNull();
};
const bodyOf = (source: Source) => source.live()[0]?.body as WorkflowBody;
const TRIGGER = '[data-slot="workflow-edit-trigger"]';
const last = `[data-step="${STEP_2}"] [data-slot="step-open"]`;

describe('the names a workflow offers', () => {
  it('leaves hidden fields out of a formula, also behind a relation', async () => {
    const { host } = await open([wait]);
    await drawer(host, TRIGGER);
    const own = await suggested('x', 'x_new');
    for (const key of ['x_buyer', 'x_seller', 'x_new']) expect(own).toContain(key);
    for (const key of ['x_secret', 'x_scout', 'x_sum']) expect(own).not.toContain(key);
    const behind = await suggested('x_buyer.');
    expect(behind).toContain('x_city');
    expect(behind).not.toContain('x_rating');
    // A relation to a record type the person may not read is no way into it.
    expect(await suggested('x_safe.')).not.toContain('x_code');
  });

  it('leaves them out of a record that an earlier step made', async () => {
    const { host } = await open([made, wait]);
    await drawer(host, last);
    const names = await suggested('made.', 'x_note');
    expect(names).not.toContain('x_inner');
  });

  it('leaves them out of "Insert a value"', async () => {
    const email = { id: STEP_2, type: 'email', to: [], subject: { en: 'S' }, body: { en: 'B' } };
    const { host } = await open([made, email as unknown as Step]);
    await drawer(host, last, false);
    // The form of a step is loaded when it is first opened.
    const insert = () => dialog()?.querySelector<HTMLElement>('[data-slot="insert-value"]');
    await press(await appears(insert, 'no "Insert a value"'), 'Enter');
    const items = await appears(() => {
      const all = [...document.body.querySelectorAll('[role="menuitem"] code')];
      const paths = all.map((c) => c.textContent);
      return paths.includes('made.x_note') ? paths : null;
    }, 'made.x_note is not offered');
    expect(items).toEqual(
      expect.arrayContaining(['title', 'x_new', 'x_buyer', 'x_buyer.x_city', 'made.x_note']),
    );
    expect(items.join(' ')).not.toMatch(/x_secret|x_scout|x_sum|x_rating|x_code|x_inner/);
  });

  it('leaves them out of the people of the record, and keeps a stored one without its name', async () => {
    const notify = {
      id: STEP_2,
      type: 'notify',
      to: { roles: [SALES], userFields: [{ formula: 'x_scout' }] },
      title: { en: 'T' },
    };
    const path = `steps.${STEP_2}.to.userFields.0`;
    const { host, source } = await open([notify as unknown as Step], {
      issues: [{ path, code: 'unknown_name', from: 0, to: 7 }],
    });
    const gone = 'Something it names no longer exists, or you may not see it.';
    await appears(() => host.querySelector('[data-code="unknown_name"]'), 'no problem');
    expect(host.textContent).toContain(gone);
    expect(host.textContent).not.toMatch(/x_scout/i);
    await drawer(host, last, false);
    const people = () => dialog()?.querySelector('[data-slot="recipient-record"]');
    const offered = await appears(() => {
      const paths = [...(people()?.querySelectorAll('option') ?? [])].map((o) => o.value);
      return paths.includes('x_seller') ? paths : null;
    }, 'x_seller is not offered');
    const record = people();
    expect(offered).not.toContain('x_spy');
    expect(record?.querySelector('li')?.textContent).toContain(UNNAMED);
    await appears(() => dialog()?.querySelector('[data-slot="drawer-issues"] li'), 'no problem');
    const issues = dialog()?.querySelector('[data-slot="drawer-issues"]');
    expect(issues?.classList.contains('list-disc')).toBe(true);
    expect(record?.querySelector('li')?.textContent).toContain(gone);
    expect(record?.querySelector('li textarea')).toBeNull();
    expect(told()).not.toMatch(/x_scout|x_spy/i);
    await setValue(people()?.querySelector('select'), 'x_seller');
    expect(record?.textContent).toContain('X_SELLER');
    await save();
    expect(bodyOf(source).steps[0]).toMatchObject({
      to: { roles: [SALES], userFields: [{ formula: 'x_scout' }, { formula: 'x_seller' }] },
    });
  });

  it('without the formula tools offers what is published and no more', async () => {
    const { host, check } = await open([wait], { tools: false });
    await drawer(host, TRIGGER);
    const names = await suggested('x', 'x_buyer');
    expect(names).not.toMatch(/x_secret|x_new|x_sum/);
    expect(check).not.toHaveBeenCalled();
  });

  it('asks once for a drawer, however many inputs it has, and nothing before one is open', async () => {
    const email = {
      id: STEP_2,
      type: 'email',
      to: [{ formula: '"a@b.test"' }, { formula: '"c@d.test"' }],
      subject: { en: 'S' },
      body: { en: 'B' },
    };
    const { host, resolved } = await open([email as unknown as Step]);
    expect(resolved).not.toHaveBeenCalled();
    await drawer(host, last);
    expect(resolved).toHaveBeenCalledTimes(1);
  });

  it('offers staff every name of the draft', async () => {
    const { host } = await open([wait], { staff: true });
    await drawer(host, TRIGGER);
    expect(await suggested('x')).toContain('x_secret');
    expect(await suggested('x_buyer.')).toContain('x_rating');
  });

  const watching = (fields: string[]): WorkflowBody['trigger'] => ({
    kind: 'record',
    typeId: DEAL,
    on: ['updated'],
    fields,
  });

  it('leaves them out of "Fields to watch", and keeps a stored one without its name', async () => {
    const { host, source } = await open([wait], { trigger: watching([SECRET, SELLER]) });
    const before = bodyOf(source);
    await drawer(host, TRIGGER, false);
    const stored = await listWith('Fields to watch', 'X_NEW');
    expect(stored.value).toBe(SECRET);
    expect(stored.selectedOptions[0]?.textContent).toBe(UNNAMED);
    expect(optionsOf(stored).filter((o) => o === UNNAMED)).toHaveLength(1);
    // In the other list it is not offered at all.
    expect(optionsOf(lists('Fields to watch')[1])).not.toContain(UNNAMED);
    expect(told()).not.toMatch(/x_secret|x_scout|x_spy|x_sum/i);
    // Untouched, nothing is sent.
    await save();
    expect(source.calls).toHaveLength(1);
    // Another change leaves it where it is; a new row starts with a field that is offered.
    await drawer(host, TRIGGER, false);
    await listWith('Fields to watch', 'X_NEW');
    await click(button('Add', dialog() as HTMLElement));
    const added = lists('Fields to watch')[2];
    expect(added?.selectedOptions[0]?.textContent).not.toBe(UNNAMED);
    await save();
    expect(bodyOf(source)).toEqual({
      ...before,
      trigger: watching([SECRET, SELLER, added?.value ?? '']),
    });
  });

  it('leaves them out of the values of a step, and keeps a stored one without its name', async () => {
    const values = { [INNER]: { formula: '1' } };
    const { host, source } = await open([{ ...made, values } as Step, wait]);
    const before = bodyOf(source);
    await drawer(host, `[data-step="${STEP}"] [data-slot="step-open"]`);
    // The record type of the values stands nowhere but in this step; its field only in the draft.
    const stored = await listWith('Field 1', 'X_NOTE');
    expect(stored.value).toBe(INNER);
    expect(stored.selectedOptions[0]?.textContent).toBe(UNNAMED);
    expect(told()).toContain(`Remove the value for ${UNNAMED}`);
    expect(told()).toContain(`Value for ${UNNAMED}`);
    expect(told()).not.toMatch(/x_inner/i);
    // Untouched, a save leaves it as it is.
    await save();
    expect(bodyOf(source)).toEqual(before);
    await drawer(host, `[data-step="${STEP}"] [data-slot="step-open"]`);
    await listWith('Field 1', 'X_NOTE');
    await click(button('Add a field', dialog() as HTMLElement));
    expect((await listWith('Field 2', 'X_NOTE')).value).toBe(NOTE);
    // No field is left that may be told.
    expect(dialog()?.querySelector('[data-slot="value-add"]')?.getAttribute('aria-disabled')).toBe(
      'true',
    );
    await save();
    expect(bodyOf(source)).toEqual({
      ...before,
      steps: [{ ...made, values: { ...values, [NOTE]: { formula: '' } } }, wait],
    });
  });

  it('says without its name that a new record needs a hidden field', async () => {
    const { host } = await open([made, wait]);
    await drawer(host, `[data-step="${STEP}"] [data-slot="step-open"]`, false);
    const needs = await appears(
      () => dialog()?.querySelector('[data-slot="values-missing"]'),
      'nothing is needed',
    );
    expect(needs.textContent).toBe(`A new record also needs: ${UNNAMED}.`);
    // The first field of the type is the hidden one; the row begins with the first that is offered.
    await click(button('Add a field', dialog() as HTMLElement));
    expect((await listWith('Field 1', 'X_NOTE')).value).toBe(NOTE);
    expect(optionsOf(lists('Field 1')[0])).toEqual(['X_NOTE']);
  });

  it('leaves them out of the dialog of a new workflow', async () => {
    const { host } = await open([wait], { list: true });
    await click(button('New workflow', host));
    await click(dialog()?.querySelector('input[value="fieldChanged"]'));
    await setValue(byLabel(dialog() as HTMLElement, 'Record type') as HTMLSelectElement, DEAL);
    const add = button('Add', dialog() as HTMLElement);
    await click(add);
    await listWith('Fields to watch', 'X_NEW');
    expect(told()).not.toMatch(/x_secret|x_scout|x_spy|x_sum/i);
    expect(told()).not.toContain(UNNAMED);
  });

  it('tells none in the list and on the page, and every other one', async () => {
    const when = (stepId: string, formula: string, next?: string) =>
      ({ id: stepId, type: 'condition', when: { formula }, else: next }) as unknown as Step;
    const { host } = await open(
      [when(STEP, 'x_secret = "1"', STEP_2), when(STEP_2, 'x_new = "1"')],
      {
        trigger: watching([SECRET, NEW]),
        list: true,
      },
    );
    const words = `When any Deal is changed (${UNNAMED} and X_NEW)`;
    await appears(() => host.textContent?.includes(words) || null, words);
    await press((await openMenu(host, 'w'))('Open'), 'Enter');
    await appears(() => host.textContent?.includes(words) || null, words);
    const tree = host.querySelector('[data-slot="workflow-tree"]');
    // The formula of the workflow itself is what it is; the name is not told beside it.
    expect(tree?.textContent).toContain('x_secret = "1"');
    expect(tree?.textContent).toContain('If X_NEW is 1');
    expect(host.textContent).not.toContain('X_SECRET');
  });

  it('calls no field hidden before there is an answer, and asks again when there was none', async () => {
    const offline = { now: true };
    let answer = () => {};
    const until = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const { host } = await open([wait], {
      trigger: watching([SELLER]),
      tools: false,
      until,
      offline,
    });
    await drawer(host, TRIGGER, false);
    const list = () => lists('Fields to watch')[0];
    expect(optionsOf(list())).toEqual(['Loading…']);
    expect(list()?.value).toBe(SELLER);
    answer();
    const alert = await appears(
      () => dialog()?.querySelector('[data-slot="names-not-loaded"]'),
      'no failure said',
    );
    expect(optionsOf(list())).toEqual(['a field whose name could not be loaded']);
    offline.now = false;
    await click(alert.querySelector('button'));
    await listWith('Fields to watch', 'X_SELLER');
    expect(dialog()?.querySelector('[data-slot="names-not-loaded"]')).toBeNull();
    expect(list()?.value).toBe(SELLER);
  });
});
