// Which names the inputs of a workflow offer: the draft in the browser holds the fields hidden from
// the person too, and no list may name one, on the record that starts it, behind a relation or on a
// record an earlier step made. The check behind it is the language's own, on the draft without what
// is hidden, as the server's `formulas.check` answers.
import { type DraftOp, effectiveConfig, type FieldBody, toSchemaView } from '@erp/config';
import { planFormula } from '@erp/records/formula/server';
import type { Step, WorkflowBody } from '@erp/workflow';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Mounted } from '../forms/helpers.tsx';
import '@erp/ui/formula-editor';
import { ALL_FEATURES, DEAL, flow, id, ON_DEAL, SALES, STEP, STEP_2 } from './fixtures.ts';
import { options, typeFormula } from './formula.ts';
import { dialog, memorySource, openMenu, openWorkflows, press, settle } from './helpers.tsx';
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
    body: { typeId, type: 'number', name: { en: key }, order: 50, ...more },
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
  field(INNER, 'x_inner', STRAY),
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
async function open(steps: Step[], given: { tools?: boolean; staff?: boolean } = {}) {
  const trigger: WorkflowBody['trigger'] = { kind: 'record', typeId: DEAL, on: ['created'] };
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
  const resolved = vi.fn(async () => ({
    config: {
      recordTypes: schema.types.map((t) => ({
        id: t.id,
        access: { read: { allow: t.id !== VAULT } },
        fields: t.fields
          .filter((f) => !HIDDEN.has(f.id) && !ONLY_DRAFT.has(f.id))
          .map((f) => ({ id: f.id })),
      })),
    },
  }));
  const check = vi.fn(async (input: { typeId: string; formula: string }) => {
    const planned = planFormula(visible(), input.typeId, input.formula, 'rule');
    return planned.ok ? { ok: true, issues: [] } : { ok: false, issues: planned.issues };
  });
  const opened = await openWorkflows({
    source,
    features: [...ALL_FEATURES, ...(given.tools === false ? [] : ['records.formulas'])],
    formulas: { check, functions: async () => ({ functions: [] }) },
    ...(given.staff ? {} : { resolved }),
  });
  view = opened.view;
  await press((await openMenu(opened.host, 'w'))('Open'), 'Enter');
  return { host: opened.host, resolved, check };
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
    await press(dialog()?.querySelector<HTMLElement>('[data-slot="insert-value"]'), 'Enter');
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

  it('leaves them out of the people of the record, and still names a stored one', async () => {
    const notify = {
      id: STEP_2,
      type: 'notify',
      to: { roles: [SALES], userFields: [{ formula: 'x_scout' }] },
      title: { en: 'T' },
    };
    const { host } = await open([notify as unknown as Step]);
    await drawer(host, last, false);
    const people = () => dialog()?.querySelector('[data-slot="recipient-record"]');
    const offered = await appears(() => {
      const paths = [...(people()?.querySelectorAll('option') ?? [])].map((o) => o.value);
      return paths.includes('x_seller') ? paths : null;
    }, 'x_seller is not offered');
    const record = people();
    expect(offered).not.toContain('x_spy');
    expect(record?.querySelector('li')?.textContent).toContain('x_scout');
    expect(record?.querySelector('li textarea')).toBeNull();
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
});
