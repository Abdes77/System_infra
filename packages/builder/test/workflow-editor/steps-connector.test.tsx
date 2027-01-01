// The form of "call a connected system": what is chosen and typed is exactly what the format takes,
// what is loaded is shown and left as it is, and the connections are asked for only when the form
// or its "Add step" is opened.
import type { Step, WorkflowBody } from '@erp/workflow';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { workflowNameSchema, workflowNamesAt } from '../../src/workflow-editor/inputs/names.ts';
import CallConnector from '../../src/workflow-editor/steps/CallConnector.tsx';
import { click, setValue } from '../forms/helpers.tsx';
import { id, ON_DEAL } from './fixtures.ts';
import { typeFormula } from './formula.ts';
import {
  ALL_FEATURES,
  button,
  memorySource,
  openMenu,
  openWorkflows,
  press,
  settle,
} from './helpers.tsx';
import {
  areas,
  bodyOf,
  control,
  invalid,
  OBJECTS,
  S1,
  S2,
  type Shown,
  show,
  slot,
  valid,
} from './messages-harness.tsx';

let form: Pick<Shown, 'view'> | undefined;
afterEach(async () => {
  form?.view.unmount();
  form = undefined;
  await settle();
  document.body.innerHTML = '';
});

const HTTP = id(601);
const HTTP_2 = id(602);
const CAL = id(603);
const GONE = id(699);
const L = (key: string) => `connectors:http.${key}`;
const field = (name: string, type: string, more: object = {}) => ({
  name,
  type,
  labelKey: L(`operations.request.${name}`),
  ...more,
});

const TYPES = [
  {
    key: 'http',
    nameKey: L('name'),
    enabled: true,
    operations: [
      {
        key: 'request',
        labelKey: L('operations.request.label'),
        input: [
          field('method', 'choice', { required: true, options: ['GET', 'POST'] }),
          field('path', 'text', { requiredWhen: { field: 'method', equals: 'POST' } }),
          field('body', 'json'),
        ],
        output: 'declared',
      },
    ],
  },
  {
    key: 'calendly',
    nameKey: 'connectors:calendly.name',
    enabled: true,
    operations: [
      {
        key: 'current_user',
        labelKey: 'connectors:calendly.operations.current_user.label',
        input: [],
        output: [
          { name: 'uri', type: 'text', labelKey: 'connectors:calendly.operations.fields.uri' },
          {
            name: 'userUri',
            type: 'text',
            labelKey: 'connectors:calendly.operations.fields.userUri',
          },
          { name: 'status', type: 'text', labelKey: 'connectors:calendly.operations.fields.state' },
        ],
      },
      {
        key: 'scheduling_link',
        labelKey: 'connectors:calendly.operations.scheduling_link.label',
        input: [
          { name: 'path', type: 'number', labelKey: L('operations.request.path') },
          { name: 'body', type: 'boolean', labelKey: L('operations.request.body') },
        ],
        output: [],
      },
      {
        key: 'event_types',
        labelKey: 'connectors:calendly.operations.event_types.label',
        input: [
          {
            name: 'userUri',
            type: 'url',
            labelKey: 'connectors:calendly.operations.fields.userUri',
            required: true,
          },
          {
            name: 'scope',
            type: 'choice',
            labelKey: L('operations.request.method'),
            options: ['a', 'b'],
          },
        ],
        output: [],
      },
      {
        key: 'webhook_subscribe',
        labelKey: 'connectors:calendly.operations.webhook_subscribe.label',
        input: [
          {
            name: 'signingKey',
            type: 'text',
            labelKey: 'connectors:calendly.operations.fields.signingKey',
          },
        ],
        output: [],
      },
    ],
  },
];

const connection = (cid: string, name: string, connector: string, status = 'active') => ({
  id: cid,
  key: name.toLowerCase(),
  name,
  connector,
  status,
});
const ITEMS = [
  connection(HTTP, 'Shop', 'http'),
  connection(HTTP_2, 'Stock', 'http', 'disabled'),
  connection(CAL, 'Booking', 'calendly'),
];

const api = (items = ITEMS) => ({
  list: vi.fn(async () => ({ items })),
  types: vi.fn(async () => ({ types: TYPES })),
});

const call = (more: object = {}): Step =>
  ({
    id: S1,
    type: 'callConnector',
    connectionId: HTTP,
    operation: 'request',
    input: {},
    ...more,
  }) as Step;

const ON = ['connectors.core', 'workflows.connectors'];

const open = async (
  step: Step,
  options: Parameters<typeof show>[2] = {},
  body: WorkflowBody = bodyOf(step),
) => {
  const shown = await show(CallConnector as never, body, {
    connections: api(),
    features: ON,
    ...options,
  });
  form = shown;
  await settle();
  await areas(shown.host);
  return shown;
};

const select = (host: ParentNode, label: string) => control<HTMLSelectElement>(host, label);
const texts = (el: HTMLSelectElement) => [...el.options].map((o) => o.textContent);
const input = (host: ParentNode, name: string) => {
  const found = host.querySelector<HTMLElement>(`[data-slot="call-input"][data-input="${name}"]`);
  if (!found) throw new Error(`no input ${name}`);
  return found;
};
const toggle = async (host: ParentNode, name: string) => {
  await click(input(host, name).querySelector('[role="switch"]'));
  await areas(host);
};

describe('Call a connected system', () => {
  it('offers connections with their connector and every operation of the chosen one', async () => {
    const f = await open(call({ connectionId: CAL, operation: 'current_user' }));
    expect(texts(select(f.host, 'Connection'))).toEqual([
      'Choose…',
      'Shop (HTTP API)',
      'Stock (HTTP API), switched off',
      'Booking (Calendly)',
    ]);
    // An operation without rows too; not the one that asks for a secret.
    expect([...select(f.host, 'Operation').options].map((o) => o.value)).toEqual([
      '',
      'current_user',
      'scheduling_link',
      'event_types',
    ]);
    expect(f.changes).toEqual([]);
  });

  it('writes a choice, a text and a formula, the name and the declared values', async () => {
    const f = await open(call());
    expect(input(f.host, 'method').textContent).toContain('Method *');
    expect(input(f.host, 'method').textContent).toContain('Fill this in.');
    expect(input(f.host, 'path').textContent).not.toContain('Fill this in.');
    await setValue(select(f.host, 'Method *'), 'POST');
    // Required only now.
    expect(input(f.host, 'path').textContent).toContain('Fill this in.');
    await setValue(control(f.host, 'Path *'), '/deals/{{ title }}');
    await toggle(f.host, 'body');
    await typeFormula(input(f.host, 'body').querySelector('textarea'), 'title');
    await setValue(control(f.host, 'What later steps can use (optional)'), 'shop');
    await click(slot(f.host, 'output-add'));
    await setValue(control(f.host, 'Name 1'), 'ref');
    await setValue(control(f.host, 'Place in the answer 1'), '/data/id');
    await setValue(select(f.host, 'Type 1'), 'number');
    const expected = call({
      input: {
        method: { en: 'POST' },
        path: { en: '/deals/{{ title }}' },
        body: { formula: 'title' },
      },
      saveAs: 'shop',
      outputs: [{ name: 'ref', pointer: '/data/id', type: 'number' }],
    });
    expect(f.now()).toEqual(expected);
    valid(bodyOf(call()), expected);
    expect(f.host.textContent).not.toContain('Fill this in.');
    await setValue(control(f.host, 'Path *'), '');
    await click(f.host.querySelector('[aria-label="Remove value 1"]'));
    const { outputs: _rows, ...rest } = expected as Step & { outputs: unknown };
    expect(f.now()).toEqual({
      ...rest,
      input: { method: { en: 'POST' }, body: { formula: 'title' } },
    });
  });

  it('refuses a name or a place the format refuses, status, a twin, and more than 20', async () => {
    const f = await open(call({ saveAs: 'r' }));
    await click(slot(f.host, 'output-add'));
    expect(invalid(bodyOf(call()), f.now())).toBe(true);
    await setValue(control(f.host, 'Name 1'), 'status');
    expect(slot(f.host, 'outputs')?.textContent).toContain('status is always there');
    await setValue(control(f.host, 'Name 1'), 'a');
    await setValue(control(f.host, 'Place in the answer 1'), 'data');
    expect(control(f.host, 'Place in the answer 1').getAttribute('aria-invalid')).toBe('true');
    expect(invalid(bodyOf(call()), f.now())).toBe(true);
    await click(slot(f.host, 'output-add'));
    await setValue(control(f.host, 'Name 2'), 'a');
    expect(slot(f.host, 'outputs')?.textContent).toContain('Two values have this name.');
    f.view.unmount();
    const outputs = Array.from({ length: 20 }, (_, i) => ({
      name: `o${i}`,
      pointer: '',
      type: 'text',
    }));
    const full = await open(call({ saveAs: 'r', outputs }));
    expect(slot(full.host, 'output-add')?.getAttribute('aria-disabled')).toBe('true');
    await click(slot(full.host, 'output-add'));
    expect(full.changes).toEqual([]);
  });

  it('shows a list the operation fixes, and stores what later steps can name', async () => {
    const step = call({ connectionId: CAL, operation: 'current_user' });
    const f = await open(step);
    const list = slot(f.host, 'outputs-fixed') as HTMLElement;
    expect([...list.querySelectorAll('li')].map((li) => li.dataset.output)).toEqual([
      'uri',
      'userUri',
      'status',
    ]);
    expect(list.querySelector('input, select')).toBeNull();
    expect(list.querySelector('[data-output="userUri"]')?.textContent).toContain(
      'Later steps cannot use this one.',
    );
    await setValue(control(f.host, 'What later steps can use (optional)'), 'cal');
    const expected = call({
      connectionId: CAL,
      operation: 'current_user',
      saveAs: 'cal',
      outputs: [{ name: 'uri', pointer: '/uri', type: 'text' }],
    });
    expect(f.now()).toEqual(expected);
    valid(bodyOf(step), expected);
    // The list goes with the name: there is nothing left to complain about.
    await setValue(control(f.host, 'What later steps can use (optional)'), '');
    expect(f.now()).toEqual(step);
    expect(slot(f.host, 'outputs')?.textContent).not.toContain('Give a name');
  });

  it('writes an input whose name has capitals', async () => {
    const step = call({ connectionId: CAL, operation: 'event_types' });
    const f = await open(step);
    const box = input(f.host, 'userUri').querySelector('input') as HTMLInputElement;
    await setValue(box, 'https://api.calendly.com/users/A');
    const expected = call({
      connectionId: CAL,
      operation: 'event_types',
      input: { userUri: { en: 'https://api.calendly.com/users/A' } },
    });
    expect(f.now()).toEqual(expected);
    valid(bodyOf(step), expected);
  });

  it('does not show the value of a stored input that is a secret', async () => {
    const f = await open(
      call({
        connectionId: CAL,
        operation: 'webhook_subscribe',
        input: { signingKey: { en: 'hush' } },
      }),
    );
    expect(slot(f.host, 'other-input')?.textContent).toBe('signingKey: ••••');
    expect(f.host.innerHTML).not.toContain('hush');
  });

  it('turns a choice stored as a formula into a choice, and the switch stays', async () => {
    const step = call({
      connectionId: CAL,
      operation: 'event_types',
      input: { scope: { formula: 'title' } },
    });
    const f = await open(step);
    expect(input(f.host, 'scope').querySelector('select')).toBeNull();
    await toggle(f.host, 'scope');
    await setValue(input(f.host, 'scope').querySelector('select'), 'b');
    expect(f.now()).toEqual({ ...step, input: { scope: { en: 'b' } } });
    expect(input(f.host, 'scope').querySelector('[role="switch"]')).toBeTruthy();
  });

  it('says at a choice that it is missing, and names the text a value goes into', async () => {
    const f = await open(call());
    const method = select(f.host, 'Method *');
    expect(method.getAttribute('aria-invalid')).toBe('true');
    const said = method.getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(said)?.textContent).toBe('Fill this in.');
    expect(
      input(f.host, 'path').querySelector('[data-slot="insert-value"]')?.getAttribute('aria-label'),
    ).toBe('Insert a value into the text (Path)');
  });

  it('writes a number and a yes/no as formulas', async () => {
    const step = call({ connectionId: CAL, operation: 'scheduling_link' });
    const f = await open(step);
    await typeFormula(input(f.host, 'path').querySelector('textarea'), '2');
    await typeFormula(input(f.host, 'body').querySelector('textarea'), 'true');
    const expected = call({
      connectionId: CAL,
      operation: 'scheduling_link',
      input: { path: { formula: '2' }, body: { formula: 'true' } },
    });
    expect(f.now()).toEqual(expected);
    valid(bodyOf(step), expected);
  });

  const STORED = call({
    input: {
      method: { en: 'GET' },
      path: { formula: 'title' },
      body: { en: 'x', sv: 'y' },
      old: { en: 'kept' },
    },
    outputs: [{ name: 'ref', pointer: '/ref', type: 'text' }],
    saveAs: 'shop',
    later: 'kept',
  });

  it('shows a loaded step unchanged, and removes an input the operation does not know', async () => {
    const f = await open(STORED);
    expect(select(f.host, 'Method *').value).toBe('GET');
    expect(input(f.host, 'path').querySelector('textarea')?.value).toBe('title');
    expect(
      input(f.host, 'path').querySelector('[role="switch"]')?.getAttribute('aria-checked'),
    ).toBe('true');
    // Other languages of a stored text are shown with their languages.
    const languages = input(f.host, 'body').querySelectorAll('[data-slot="language-text"]');
    expect([...languages].map((l) => l.querySelector('label')?.textContent)).toEqual(['en', 'sv']);
    expect(slot(f.host, 'other-input')?.textContent).toContain('old: kept');
    expect(f.changes).toEqual([]);
    await click(f.host.querySelector('[aria-label="Remove the input old"]'));
    const { old: _old, ...rest } = (STORED as Step & { input: Record<string, unknown> }).input;
    expect(f.now()).toEqual({ ...STORED, input: rest });
    expect(document.activeElement?.getAttribute('data-slot')).toBe('call-inputs');
  });

  it('keeps everything between connections of one connector, and asks before losing', async () => {
    const f = await open(STORED);
    await setValue(select(f.host, 'Connection'), HTTP_2);
    expect(f.now()).toEqual({ ...STORED, connectionId: HTTP_2 });
    expect(f.host.textContent).toContain('This connection is switched off.');
    const before = f.now();
    await setValue(select(f.host, 'Connection'), CAL);
    expect(f.now()).toEqual(before);
    await click(button('Keep it as it is'));
    expect(f.now()).toEqual(before);
    expect(select(f.host, 'Connection').value).toBe(HTTP_2);
    await setValue(select(f.host, 'Connection'), CAL);
    await click(document.body.querySelector('[data-slot="call-change-confirm"]'));
    // Another connector starts anew; the operation is to be chosen (it has two).
    const { outputs: _rows, ...rest } = before as Step & { outputs: unknown };
    expect(f.now()).toEqual({ ...rest, connectionId: CAL, operation: '', input: {} });
    expect(invalid(bodyOf(STORED), f.now())).toBe(true);
    // Back at the stored connection it is the stored call again.
    await setValue(select(f.host, 'Connection'), HTTP);
    expect(f.now()).toEqual(STORED);
  });

  it('asks before rows of the answer are lost, also without inputs', async () => {
    const step = call({
      saveAs: 'shop',
      outputs: [{ name: 'ref', pointer: '/ref', type: 'text' }],
    });
    const f = await open(step);
    await setValue(select(f.host, 'Connection'), CAL);
    expect(f.changes).toEqual([]);
    await click(document.body.querySelector('[data-slot="call-change-confirm"]'));
    expect(f.now()).toEqual(call({ connectionId: CAL, operation: '', saveAs: 'shop' }));
    // A list an operation fixed is nobody's writing: no question.
    await setValue(select(f.host, 'Operation'), 'current_user');
    await setValue(select(f.host, 'Operation'), 'scheduling_link');
    expect(f.now()).toEqual(
      call({ connectionId: CAL, operation: 'scheduling_link', saveAs: 'shop' }),
    );
  });

  it('keeps a removed connection and its operation, and says so', async () => {
    const step = call({ connectionId: GONE, input: { method: { en: 'GET' } } });
    const f = await open(step, {
      issues: [{ path: `steps.${S1}.connectionId`, code: 'missing_ref' }],
    });
    expect(select(f.host, 'Connection').value).toBe(GONE);
    expect(select(f.host, 'Operation').value).toBe('request');
    expect(slot(f.host, 'connection-note')?.textContent).toBe(
      'This connection is not there any more. Choose another one.',
    );
    expect(f.host.textContent).toContain(
      'Something it names no longer exists, or you may not see it.',
    );
    expect(slot(f.host, 'other-input')?.textContent).toContain('method: GET');
    expect(slot(f.host, 'input-remove')).toBeNull();
    expect(f.changes).toEqual([]);
    await setValue(select(f.host, 'Connection'), HTTP);
    expect(f.now()).toEqual({ ...step, connectionId: HTTP });
  });

  it('says a failed load, keeps the stored ids and asks again', async () => {
    const connections = api();
    connections.list.mockRejectedValueOnce(new Error('down'));
    const f = await open(STORED, { connections });
    expect(slot(f.host, 'connections-failed')?.textContent).toContain(
      'The connections could not be loaded.',
    );
    expect(slot(f.host, 'stored-call')?.textContent).toContain(HTTP);
    expect(slot(f.host, 'outputs-stored')?.textContent).toContain('ref');
    expect(f.host.textContent).not.toContain('down');
    await click(button('Try again'));
    await settle();
    expect(connections.list).toHaveBeenCalledTimes(2);
    expect(select(f.host, 'Connection').value).toBe(HTTP);
    expect(f.changes).toEqual([]);
  });

  it.each([
    [
      'no client',
      { connections: null },
      'The connections of a workspace cannot be chosen from here',
    ],
    ['without the feature', { features: [] }, 'Connections are not switched on'],
  ])('%s: the stored ids stay, are shown and explained', async (_name, options, words) => {
    const connections = api();
    const f = await open(STORED, { connections, ...options });
    expect(slot(f.host, 'connections-off')?.textContent).toContain(words);
    expect(slot(f.host, 'stored-call')?.textContent).toContain(HTTP);
    expect(f.host.querySelector('[data-slot="connection"]')).toBeNull();
    expect(connections.list).not.toHaveBeenCalled();
    expect(f.changes).toEqual([]);
  });

  it('offers status and the declared values to the step after', () => {
    const { later: _later, ...kept } = STORED as Step & { later: string };
    const step = { ...kept, next: S2 } as Step;
    const after: Step = { id: S2, type: 'wait', hours: 1 };
    const names = workflowNamesAt(bodyOf(after, [step]), S2, workflowNameSchema(OBJECTS), 'en');
    const shop = names.find((n) => n.name === 'shop');
    expect(shop?.children?.().map((c) => c.name)).toEqual(['status', 'ref']);
  });
});

describe('in the builder', () => {
  async function openSteps(step: Step, connections = api()) {
    const source = memorySource({ workflows: [{ id: ON_DEAL, key: 'w', body: bodyOf(step) }] });
    const opened = await openWorkflows({
      source,
      features: [...ALL_FEATURES, ...ON],
      check: async () => ({ issues: [], features: [] }),
      connections,
    });
    form = opened;
    await press((await openMenu(opened.host, 'w'))('Open'), 'Enter');
    await settle();
    return { source, connections, saved: () => (source.live()[0]!.body as WorkflowBody).steps };
  }
  const drawn = (selector: string) =>
    act(() =>
      vi.waitFor(() => expect(document.body.querySelector(selector)).toBeTruthy(), {
        timeout: 10_000,
      }),
    );

  it('asks for connections only for the drawer, and an untouched save changes nothing', async () => {
    const step = call({
      input: { method: { en: 'GET' }, path: { formula: 'title' }, gone: { en: 'x' } },
      saveAs: 'shop',
      outputs: [],
    });
    const { connections, saved } = await openSteps(step);
    expect(connections.list).not.toHaveBeenCalled();
    expect(connections.types).not.toHaveBeenCalled();
    await press(document.body.querySelector<HTMLElement>('[data-slot="step-open"]'), 'Enter');
    await drawn('[data-slot="editor-drawer"] [data-slot="call-input"]');
    await areas(document.body);
    expect(connections.list).toHaveBeenCalledTimes(1);
    await press(document.body.querySelector<HTMLElement>('[data-slot="drawer-save"]'), 'Enter');
    await settle();
    expect(saved()).toEqual([step]);
  });

  it('"Add step" asks for the connection and the operation first', async () => {
    const { connections, saved } = await openSteps({ id: S1, type: 'wait', hours: 1 });
    await drawn('[aria-label="Add step at the start"]');
    expect(connections.list).not.toHaveBeenCalled();
    await press(
      document.body.querySelector<HTMLElement>('[aria-label="Add step at the start"]'),
      'Enter',
    );
    await press(
      document.body.querySelector<HTMLElement>('[role="menuitem"][data-type="callConnector"]'),
      'Enter',
    );
    await drawn('[data-slot="add-step-ask"] [data-slot="connection"]');
    const ask = document.body.querySelector<HTMLElement>('[data-slot="add-step-ask"]')!;
    await click(ask.querySelector('[type="submit"]'));
    expect(ask.textContent).toContain('Choose a connection and an operation.');
    expect(saved()).toHaveLength(1);
    await setValue(select(ask, 'Connection'), HTTP);
    // The only operation of the connector is taken.
    expect(select(ask, 'Operation').value).toBe('request');
    await click(ask.querySelector('[type="submit"]'));
    await act(() => vi.waitFor(() => expect(saved()).toHaveLength(2)));
    expect(saved().find((s) => s.type === 'callConnector')).toMatchObject({
      connectionId: HTTP,
      operation: 'request',
      input: {},
    });
  });
});
