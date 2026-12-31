// The unit field in the field editor (TUI02S06): offered only with `access.rules` and `org.units`,
// its default chosen only with them, and the draft never changes it without them.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import type { DraftOp, FieldBody } from '@erp/config';
import { afterEach, describe, expect, it } from 'vitest';
import { fieldBodySchema } from '../../../config/src/format/schema.ts';
import { Builder, type BuilderApi } from '../../src/index.tsx';
import { draftOf, emptyDraft, fieldBody } from '../../src/schema-editor/model.ts';
import { click, type Mounted, mount, setValue } from '../forms/helpers.tsx';
import { byName, COMPANY, id, live, memorySource, type Source, settle } from './helpers.tsx';

const registry = createRegistry();
registerStandardBlocks(registry);
const BRANCH = id(500);

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

async function open(features: string[], source: Source = memorySource()) {
  view = mount();
  const api = { me: { get: async () => ({ features: ['core', 'builder', ...features] }) } };
  await view.render(
    <Builder api={api as unknown as BuilderApi} registry={registry} source={source} />,
  );
  await settle();
  const tab = [...view.host.querySelectorAll('nav button')].find((b) => b.textContent === 'Data');
  await click(tab);
  await click(view.host.querySelector('[data-type-key="company"]'));
  await settle();
  return { host: view.host, source };
}

async function withBranch(body: Partial<FieldBody> = {}) {
  const source = memorySource();
  const op: DraftOp = {
    op: 'add',
    object: {
      id: BRANCH,
      kind: 'field',
      key: 'x_branch',
      body: { typeId: COMPANY, type: 'orgUnit', name: { en: 'Branch' }, order: 20, ...body },
    },
  };
  await source.apply(await source.load(), [op]);
  source.calls.length = 0;
  return source;
}

const form = (host: HTMLElement) => host.querySelector('[data-slot="field-form"]') as HTMLElement;
const labelled = (root: ParentNode, label: string) => {
  const found = [...root.querySelectorAll('label')].find((l) => l.textContent === label);
  if (!found) return null;
  return (found.control ?? root.querySelector(`[id="${found.htmlFor}"]`)) as HTMLInputElement;
};
const button = (root: ParentNode, name: string) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent === name);
const offered = async (host: HTMLElement) => {
  await click(button(host, 'Add a field'));
  return [...(labelled(form(host), 'Type') as unknown as HTMLSelectElement).options].map(
    (o) => o.value,
  );
};
const DEFAULT = "A new record starts with the creator's unit";
const branchBody = (source: Source) => live(source).find((o) => o.id === BRANCH)?.body as FieldBody;

describe('the unit field', () => {
  it.each([
    [[], false],
    [['access.rules'], false],
    [['org.units'], false],
    [['access.tags'], false],
    [['access.rules', 'org.units'], true],
  ])('with the keys %j is offered as a type: %s', async (keys, yes) => {
    const { host } = await open(keys);
    expect((await offered(host)).includes('orgUnit')).toBe(yes);
  });

  it('is added with the default on', async () => {
    const { host, source } = await open(['access.rules', 'org.units']);
    await click(button(host, 'Add a field'));
    await setValue(byName(form(host), 'Text in en'), 'Org unit');
    await setValue(labelled(form(host), 'Type'), 'orgUnit');
    await click(labelled(form(host), DEFAULT));
    await click(button(form(host), 'Add field'));
    await settle();
    const field = live(source).find((o) => o.kind === 'field' && o.key === 'x_org_unit');
    expect(field?.body).toMatchObject({ type: 'orgUnit', orgUnitDefault: 'creator' });
  });

  it('forgets the default when another type is chosen', async () => {
    const { host, source } = await open(['access.rules', 'org.units']);
    await click(button(host, 'Add a field'));
    await setValue(byName(form(host), 'Text in en'), 'Note');
    await setValue(labelled(form(host), 'Type'), 'orgUnit');
    await click(labelled(form(host), DEFAULT));
    await setValue(labelled(form(host), 'Type'), 'text');
    await click(button(form(host), 'Add field'));
    await settle();
    const field = live(source).find((o) => o.kind === 'field' && o.key === 'x_note');
    expect(field?.body).not.toHaveProperty('orgUnitDefault');
  });

  it('changes the default of an existing field', async () => {
    const { host, source } = await open(
      ['access.rules', 'org.units'],
      await withBranch({ orgUnitDefault: 'creator' }),
    );
    await click(byName(host, 'Change field Branch'));
    expect(labelled(form(host), DEFAULT)?.checked).toBe(true);
    await click(labelled(form(host), DEFAULT));
    await click(button(form(host), 'Save field'));
    await settle();
    expect(branchBody(source)).not.toHaveProperty('orgUnitDefault');
  });

  it.each([[[]], [['access.rules']], [['org.units']]])(
    'with only %j shows an existing field with its type, the default as text, and keeps it',
    async (keys) => {
      const { host, source } = await open(keys, await withBranch({ orgUnitDefault: 'creator' }));
      await click(byName(host, 'Change field Branch'));
      expect([...form(host).querySelectorAll('dd')].map((d) => d.textContent)).toContain('Unit');
      expect(labelled(form(host), DEFAULT)).toBeNull();
      expect(form(host).querySelector('[data-slot="unit-default"]')?.textContent).toBe(DEFAULT);
      await click(button(form(host), 'Save field'));
      await settle();
      expect(branchBody(source).orgUnitDefault).toBe('creator');
    },
  );

  it('sends a field that holds every member of fieldBodySchema back as it was read', () => {
    const common: FieldBody = {
      typeId: COMPANY,
      type: 'text',
      name: { en: 'A' },
      order: 70,
      required: false,
      indexed: true,
      column: 'c_a',
      unique: true,
      onDelete: 'clear',
      autoNumber: { prefix: 'A-' },
      defaultValue: { formula: '2' },
      showWhen: { formula: 'true' },
      tags: ['salary_data', 'personal'],
    };
    const bodies: FieldBody[] = [
      { ...common, type: 'choice', options: [{ id: 'a', label: { en: 'A' } }] },
      { ...common, type: 'reference', targetTypeId: id(501) },
      { ...common, type: 'orgUnit', orgUnitDefault: 'creator' },
      // A calculated field has no default, no number pattern and no unique values.
      {
        typeId: COMPANY,
        type: 'text',
        name: { en: 'B' },
        order: 80,
        indexed: true,
        computed: { formula: '1' },
        tags: ['personal'],
      },
    ];
    const held = new Set(bodies.flatMap((b) => Object.keys(b)));
    expect([...held].sort()).toEqual(Object.keys(fieldBodySchema.shape).sort());
    for (const body of bodies) {
      expect(fieldBody(COMPANY, draftOf('x_a', body), 10, body)).toStrictEqual(body);
    }
    expect(emptyDraft()).toMatchObject({ orgUnitDefault: false, tags: [] });
  });
});
