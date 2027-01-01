// "Run a workflow" in the action editor (TUI04S09a): which workflows a block's event offers, the
// record it starts with, and both editors of a page writing an action the draft accepts.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import {
  type Action,
  applyOps,
  type BlockNode,
  type ConfigDoc,
  type ConfigLayer,
  type DraftOp,
  effectiveConfig,
  type LiveObject,
  type PageBody,
  type WorkflowBody,
} from '@erp/config';
import { act, useState } from 'react';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { EventScopeProvider } from '../../src/forms/context.tsx';
import {
  ActionEditor,
  allGrants,
  Builder,
  type BuilderApi,
  type DraftSource,
  type DraftState,
  FormLookupsProvider,
  newAction,
} from '../../src/index.tsx';
import { lookupsOf } from '../../src/page-editor/lookups.ts';
import { blockTypesOf, eventScopeOf } from '../../src/workflow-editor/block-types.ts';
import { workflowButtonChoices, workflowRunAction } from '../../src/workflow-editor/button.ts';
import { button, byLabel, click, type Mounted, mount, setValue } from '../forms/helpers.tsx';
import { puckTimersOver } from '../puck/session.tsx';
import { appears } from './wait.ts';

const id = (n: number) => `0190f400-0000-7000-8000-${String(n).padStart(12, '0')}`;
const DEAL = id(1);
const CONTACT = id(2);
const APPROVE = id(11);
const ANY = id(12);
const OFF = id(13);
const CALL = id(14);
const DEALS_PAGE = id(21);
const DEAL_PAGE = id(22);
const CONTACTS_PAGE = id(23);
const BUTTON = id(32);
const TEMPLATE = id(99);

const node = (n: number, type: string, settings: object, more: Partial<BlockNode> = {}) =>
  ({ id: id(n), type, v: 1, settings, ...more }) as BlockNode;
const body = (title: string, root: BlockNode, params: PageBody['params'] = []): PageBody => ({
  title: { en: title },
  params,
  vars: [],
  root,
});
const goButton = (n: number) => node(n, 'button', { label: { en: 'Go' }, style: 'primary' });

const dealsPage = body('Deals', node(30, 'list', { typeId: DEAL }));
const dealPage = body(
  'One deal',
  node(
    31,
    'text',
    { text: { en: 'Deal' } },
    { children: [goButton(32), node(33, 'detail', { typeId: DEAL })] },
  ),
  [
    { name: 'tab', type: 'text' },
    { name: 'deal', type: 'id' },
    { name: 'other', type: 'id' },
  ],
);
const contactsPage = body(
  'Contacts',
  node(40, 'text', { text: { en: 'C' } }, { children: [goButton(41)] }),
);

const workflow = (
  wid: string,
  key: string,
  name: string,
  trigger: WorkflowBody['trigger'],
  enabled = true,
) =>
  ({
    id: wid,
    kind: 'workflow',
    key,
    rev: 1,
    body: {
      name: { en: name },
      enabled,
      trigger,
      runAs: { kind: 'trigger' },
      start: id(70),
      steps: [{ id: id(70), type: 'wait', hours: 1 }],
    } satisfies WorkflowBody,
  }) as LiveObject;
const recordType = (tid: string, key: string, name: string) =>
  ({
    id: tid,
    kind: 'record_type',
    key,
    rev: 1,
    body: { name: { en: name }, pluralName: { en: name }, storage: 'json' },
  }) as LiveObject;
const page = (pid: string, key: string, b: PageBody) =>
  ({ id: pid, kind: 'page', key, rev: 1, body: b }) as LiveObject;

const approve = workflow(APPROVE, 'b_approve', 'Approve', { kind: 'button', typeId: DEAL });
const anything = workflow(ANY, 'c_any', 'Anything', { kind: 'button' });
const off = workflow(OFF, 'd_off', 'Sleeping', { kind: 'button', typeId: DEAL }, false);
const call = workflow(CALL, 'a_call', 'From the web', { kind: 'webhook', inputs: [] });
const types = [recordType(DEAL, 'deal', 'Deal'), recordType(CONTACT, 'contact', 'Contact')];
const objectsWith = (...flows: LiveObject[]) => [
  ...types,
  page(DEALS_PAGE, 'deals', dealsPage),
  page(DEAL_PAGE, 'deal_one', dealPage),
  page(CONTACTS_PAGE, 'contacts', contactsPage),
  ...flows,
];

let view: Mounted | undefined;
afterAll(puckTimersOver);
afterEach(() => {
  view?.unmount();
  view = undefined;
});

interface Shown {
  seen: Action[];
  host: HTMLElement;
}

/** The action editor of one event of one block, as the panel sets it up. */
async function show(
  objects: LiveObject[],
  pageBody: PageBody,
  block: BlockNode,
  event: string,
  initial: Action = newAction('openPage'),
  features: readonly string[] = ['workflows.core'],
): Promise<Shown> {
  const seen: Action[] = [];
  function Harness() {
    const [value, set] = useState(initial);
    return (
      <FormLookupsProvider lookups={lookupsOf(objects)}>
        <EventScopeProvider value={eventScopeOf(pageBody, block, event, features)}>
          <ActionEditor
            value={value}
            onChange={(a) => {
              seen.push(a);
              set(a);
            }}
          />
        </EventScopeProvider>
      </FormLookupsProvider>
    );
  }
  view?.unmount();
  view = mount();
  await view.render(<Harness />);
  return { seen, host: view.host };
}

const actionSelect = (host: HTMLElement) => byLabel(host, 'Action') as HTMLSelectElement;
const offersRun = (host: HTMLElement) =>
  [...actionSelect(host).options].some((o) => o.value === 'runWorkflow');
const workflowSelect = (host: HTMLElement) => byLabel(host, 'Workflow') as HTMLSelectElement;
const offeredIn = (host: HTMLElement) => [...workflowSelect(host).options].map((o) => o.value);
const run = (workflowId: string, recordId?: object): Action =>
  ({ do: 'runWorkflow', workflowId, ...(recordId ? { recordId } : {}) }) as Action;
const listNode = dealsPage.root;
const dealButton = dealPage.root.children?.[0] as BlockNode;
const contactButton = contactsPage.root.children?.[0] as BlockNode;

describe('which record types a block hands on', () => {
  it('takes the block’s own type, else those of the page’s blocks', () => {
    expect(blockTypesOf(dealPage, listNode)).toEqual([DEAL]);
    expect(blockTypesOf(dealPage, dealButton)).toEqual([DEAL]);
    expect(blockTypesOf(contactsPage, contactButton)).toEqual([]);
    const slotted = body(
      'S',
      node(1, 'tabs', {}, { slots: { one: [node(2, 'list', { typeId: CONTACT })] } }),
    );
    expect(blockTypesOf(slotted, contactButton)).toEqual([CONTACT]);
  });

  it('leaves out the other record types of the page for a block that names its own', async () => {
    const both = body(
      'Both',
      node(1, 'text', {}, { children: [listNode, node(2, 'list', { typeId: CONTACT })] }),
    );
    expect(blockTypesOf(both, listNode)).toEqual([DEAL]);
    expect(blockTypesOf(both, contactButton)).toEqual([DEAL, CONTACT]);
    const greet = workflow(id(15), 'greet', 'Greet', { kind: 'button', typeId: CONTACT });
    const { host } = await show(objectsWith(approve, greet), both, listNode, 'rowClick');
    await setValue(actionSelect(host), 'runWorkflow');
    expect(offeredIn(host)).toEqual([APPROVE]);
  });

  it('lists every button workflow of the draft once, by key', () => {
    const objects = objectsWith(approve, anything, off, call);
    expect(lookupsOf(objects).workflows?.map((w) => w.id)).toEqual([APPROVE, ANY, OFF]);
  });
});

describe('a workflow on Deal', () => {
  const objects = objectsWith(approve, call);

  it('is offered for a deal list, preset to the row’s record', async () => {
    const { seen, host } = await show(objects, dealsPage, listNode, 'rowClick');
    await setValue(actionSelect(host), 'runWorkflow');
    expect(seen.at(-1)).toEqual(run(APPROVE, { field: 'id' }));
    expect(offeredIn(host)).toEqual([APPROVE]);
    const [choice] = workflowButtonChoices(objects, DEAL);
    if (!choice) throw new Error('no choice');
    expect(seen.at(-1)).toEqual(workflowRunAction(choice, { field: 'id' }));
  });

  it('is offered for a button on the page of one deal, preset to the page’s record', async () => {
    const { seen, host } = await show(objects, dealPage, dealButton, 'click');
    await setValue(actionSelect(host), 'runWorkflow');
    expect(seen.at(-1)).toEqual(run(APPROVE, { var: 'page.deal' }));
  });

  it('is not offered on a page without deals', async () => {
    const { host } = await show(objects, contactsPage, contactButton, 'click');
    expect(offersRun(host)).toBe(false);
  });

  it('leaves only the workflows without a type on a page without deals', async () => {
    const { seen, host } = await show(
      objectsWith(approve, anything),
      contactsPage,
      contactButton,
      'click',
    );
    await setValue(actionSelect(host), 'runWorkflow');
    expect(offeredIn(host)).toEqual([ANY]);
    expect(seen.at(-1)).toStrictEqual(run(ANY));
    expect(byLabel(host, 'Record')).toBeNull();
  });
});

describe('the record the action starts with', () => {
  const noParam = body('Plain', dealsPage.root);
  const withId = body('P', dealsPage.root, [{ name: 'deal', type: 'id' }]);
  it.each(['rowClick', 'cardClick', 'open', 'edit', 'saved'])(
    'is the id of the event for %s',
    async (event) => {
      const { seen, host } = await show(objectsWith(approve), withId, listNode, event);
      await setValue(actionSelect(host), 'runWorkflow');
      expect(seen.at(-1)).toEqual(run(APPROVE, { field: 'id' }));
    },
  );

  it.each(['click', 'create', 'cancelled', 'conversation'])(
    'is the page’s parameter for %s',
    async (event) => {
      const { seen, host } = await show(objectsWith(approve), withId, listNode, event);
      await setValue(actionSelect(host), 'runWorkflow');
      expect(seen.at(-1)).toEqual(run(APPROVE, { var: 'page.deal' }));
    },
  );

  it('is empty, and said to be missing, on a page without a parameter of type id', async () => {
    const { seen, host } = await show(objectsWith(approve), noParam, listNode, 'create');
    await setValue(actionSelect(host), 'runWorkflow');
    expect(seen.at(-1)).toStrictEqual(run(APPROVE));
    expect(host.textContent).toContain('none is chosen yet');
    // A half-typed page variable stays on screen and is not written to the draft.
    await setValue(byLabel(host, 'Kind'), 'var');
    await setValue(byLabel(host, 'Page variable'), 'page.');
    expect(seen.at(-1)).toStrictEqual(run(APPROVE));
    expect((byLabel(host, 'Page variable') as HTMLInputElement).value).toBe('page.');
    await setValue(byLabel(host, 'Page variable'), 'page.item');
    expect(seen.at(-1)).toEqual(run(APPROVE, { var: 'page.item' }));
    expect(host.textContent).not.toContain('none is chosen yet');
    await setValue(byLabel(host, 'Kind'), 'field');
    expect(seen.at(-1)).toStrictEqual(run(APPROVE));
  });
});

describe('choosing and changing', () => {
  const objects = objectsWith(approve, anything, off);

  it('keeps the record between workflows on a record and drops it for one without', async () => {
    const { seen, host } = await show(objects, dealsPage, listNode, 'rowClick');
    await setValue(actionSelect(host), 'runWorkflow');
    await setValue(byLabel(host, 'Kind'), 'value');
    await setValue(byLabel(host, 'Value'), 'abc');
    await setValue(workflowSelect(host), OFF);
    expect(seen.at(-1)).toEqual(run(OFF, { value: 'abc' }));
    await setValue(workflowSelect(host), ANY);
    expect(seen.at(-1)).toStrictEqual(run(ANY));
    await setValue(workflowSelect(host), APPROVE);
    expect(seen.at(-1)).toEqual(run(APPROVE, { field: 'id' }));
    await setValue(actionSelect(host), 'openPage');
    expect(seen.at(-1)).toEqual({ do: 'openPage', pageId: '' });
  });

  it('starts with a workflow that is on, also when one that is off comes first', async () => {
    const first = workflow(OFF, 'a_off', 'Sleeping', { kind: 'button', typeId: DEAL }, false);
    const { seen, host } = await show(objectsWith(approve, first), dealsPage, listNode, 'rowClick');
    await setValue(actionSelect(host), 'runWorkflow');
    expect(offeredIn(host)).toEqual([OFF, APPROVE]);
    expect(seen.at(-1)).toEqual(run(APPROVE, { field: 'id' }));
  });

  it('marks a workflow that is off', async () => {
    const { host } = await show(objects, dealsPage, listNode, 'rowClick', run(OFF));
    expect(workflowSelect(host).selectedOptions[0]?.textContent).toBe('Sleeping (off)');
    const note = document.getElementById(
      workflowSelect(host).getAttribute('aria-describedby') ?? '',
    );
    expect(note?.textContent).toBe('Off: the button will say that it was not found.');
  });

  it('shows a removed workflow as unknown and writes nothing by itself', async () => {
    const gone = id(500);
    const { seen, host } = await show(
      objects,
      dealsPage,
      listNode,
      'rowClick',
      run(gone, { field: 'id' }),
    );
    expect(workflowSelect(host).value).toBe(gone);
    expect(workflowSelect(host).selectedOptions[0]?.textContent).toBe('Unknown workflow');
    expect(host.textContent).toContain('not there any more');
    expect(seen).toEqual([]);
    await setValue(workflowSelect(host), ANY);
    expect(seen.at(-1)).toStrictEqual(run(ANY));
  });

  it('keeps a stored action when none is available, and says which block it does not fit', async () => {
    const { seen, host } = await show(
      objectsWith(approve),
      contactsPage,
      contactButton,
      'click',
      run(APPROVE, { var: 'page.deal' }),
    );
    expect(offersRun(host)).toBe(true);
    expect(workflowSelect(host).selectedOptions[0]?.textContent).toBe('Approve');
    expect(host.textContent).toContain('a kind of record that this block does not have');
    expect(seen).toEqual([]);
  });

  it('offers nothing when there is no workflow', async () => {
    const { host } = await show(objectsWith(), dealsPage, listNode, 'rowClick');
    expect(offersRun(host)).toBe(false);
  });

  it('offers nothing in a workspace without workflows, though its draft holds some', async () => {
    const { host } = await show(objects, dealsPage, listNode, 'rowClick', undefined, ['core']);
    expect(offersRun(host)).toBe(false);
    // An action stored before the feature was switched off stays, and says what happens.
    const stored = await show(
      objects,
      dealsPage,
      listNode,
      'rowClick',
      run(APPROVE, { field: 'id' }),
      ['core'],
    );
    expect(offeredIn(stored.host)).toEqual([APPROVE]);
    expect(stored.host.textContent).toContain('the button will say that it was not found');
    expect(stored.host.textContent).not.toContain('a kind of record that this block');
    expect(stored.seen).toEqual([]);
  });

  it('takes only a text for the value of a record: nothing else names one', async () => {
    const { host } = await show(
      objects,
      dealsPage,
      listNode,
      'rowClick',
      run(APPROVE, { value: 'abc' }),
    );
    expect((byLabel(host, 'Value') as HTMLInputElement).value).toBe('abc');
    expect(byLabel(host, 'Type')).toBeNull();
    const stored = await show(objects, dealsPage, listNode, 'rowClick', run(APPROVE, { value: 5 }));
    expect(stored.host.textContent).toContain('none is chosen yet');
    expect(stored.seen).toEqual([]);
  });

  it('uses native controls with their labels tied to them, reachable by keyboard', async () => {
    const { host } = await show(objects, dealsPage, listNode, 'rowClick', run(APPROVE));
    for (const label of ['Workflow', 'Record']) {
      const tag = [...host.querySelectorAll('label')].find((l) => l.textContent === label);
      const control = host.querySelector<HTMLElement>(`[id="${tag?.htmlFor}"]`);
      expect(control?.tagName).toBe('SELECT');
      expect(control?.tabIndex).toBe(0);
    }
  });
});

// ---------- both editors of a page, on a draft that applies the operations for real ----------

const registry = createRegistry();
registerStandardBlocks(registry);
const layer: ConfigLayer = {
  templateId: TEMPLATE,
  version: 1,
  doc: {
    schemaVersion: 1,
    objects: [...types, page(DEAL_PAGE, 'deal_one', dealPage), approve],
  } as ConfigDoc,
};

function memorySource() {
  let state: DraftState = {
    open: false,
    baseVersion: 1,
    rev: 0,
    doc: { schemaVersion: 1, objects: [] },
    layers: [layer],
    issues: [],
    grants: allGrants(),
  };
  const calls: DraftOp[][] = [];
  const source: DraftSource = {
    load: async () => structuredClone(state),
    async apply(_now, ops) {
      const doc = applyOps(
        {
          owner: 'tenant',
          layers: [layer],
          base: { schemaVersion: 1, objects: [] },
          doc: state.doc,
        },
        ops,
      );
      calls.push(structuredClone(ops));
      state = { ...state, open: true, rev: state.rev + 1, doc };
      return structuredClone(state);
    },
    discard: async () => structuredClone(state),
    publish: async () => {},
  };
  const storedAction = () => {
    const { objects } = effectiveConfig({ layers: [layer], doc: state.doc });
    const stored = objects.find((o) => o.id === DEAL_PAGE)?.body as PageBody;
    return stored.root.children?.[0]?.on?.click;
  };
  return { source, storedAction };
}

const settle = (ms = 400) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });

async function openBuilder(more: string[] = ['workflows.core']) {
  const memory = memorySource();
  const api = {
    me: { get: vi.fn(async () => ({ features: ['core', 'builder', 'editor.visual', ...more] })) },
    builder: {},
  } as unknown as BuilderApi;
  view = mount();
  await view.render(<Builder api={api} registry={registry} source={memory.source} />);
  const { host } = view;
  const page = () => host.querySelector('[data-page-key="deal_one"]');
  await click(await appears(page, 'no page deal_one'));
  await settle(50);
  return { ...memory, host };
}

async function addAction(host: HTMLElement) {
  // Its name is its visible text (QU05.38).
  await click(
    [...host.querySelectorAll('button')].find((b) => b.textContent === 'Add an action: On click'),
  );
  await settle();
}

async function bindAndRun(host: HTMLElement) {
  await addAction(host);
  await setValue(actionSelect(host), 'runWorkflow');
  await settle();
}

async function pickInTree(host: HTMLElement) {
  await click(
    host.querySelector(`[data-slot="block-row"][data-block-type="button"] button`) as Element,
  );
}

async function pickInCanvas(host: HTMLElement) {
  await click(host.querySelector('[data-mode="visual"]'));
  const drawn = await vi.waitFor(
    async () => {
      await settle(100);
      const found = host.querySelector(`[data-block-id="${BUTTON}"]`);
      expect(found, host.innerHTML.slice(0, 600)).not.toBeNull();
      return found;
    },
    { timeout: 15_000 },
  );
  await click(drawn?.closest('[data-puck-component]'));
  await settle(100);
}

describe.each([
  ['tree', pickInTree],
  ['visual', pickInCanvas],
])('in the %s editor of a page', (_name, pick) => {
  it('writes the action to the draft', async () => {
    const { host, storedAction } = await openBuilder();
    await pick(host);
    await bindAndRun(host);
    expect(storedAction()).toEqual(run(APPROVE, { var: 'page.deal' }));
  }, 20_000);

  it('does not offer it in a workspace without workflows', async () => {
    const { host } = await openBuilder([]);
    await pick(host);
    await addAction(host);
    expect(actionSelect(host).value).toBe('openPage');
    expect(offersRun(host)).toBe(false);
  }, 20_000);
});
