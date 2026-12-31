// The section "Workflows": the list and its facts, a new workflow from each starting point,
// duplicate, on and off, remove, by keyboard and at phone width.
import { TABLE_HEAD_CLASS } from '@erp/blocks';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { click, type Mounted, setValue } from '../forms/helpers.tsx';
import {
  ALL_FEATURES,
  button,
  DEAL,
  dialog,
  FOUR,
  focused,
  memorySource,
  ON_DEAL,
  openMenu,
  openWorkflows,
  press,
  rowOf,
  rowsOf,
  SALES,
  STAGE,
  settle,
  setWidth,
} from './helpers.tsx';

let view: Mounted | undefined;
beforeEach(() => setWidth(1200));
afterEach(async () => {
  view?.unmount();
  view = undefined;
  await settle();
  document.body.innerHTML = '';
});

async function open(options: Parameters<typeof openWorkflows>[0] = {}) {
  const opened = await openWorkflows(options);
  view = opened.view;
  return opened;
}

const cells = (row: HTMLElement) => [...row.querySelectorAll('td')].map((c) => c.textContent);

const pageOf = (host: ParentNode) =>
  host.querySelector<HTMLElement>('[data-slot="workflow-page"]')?.dataset.workflowKey;

describe('the list', () => {
  it('says for each of the four trigger kinds what starts it, the steps and the state', async () => {
    const { host } = await open();
    expect(host.textContent).toContain('Nothing runs before you publish');
    expect(cells(rowOf(host, 'a_deal')).slice(0, 5)).toEqual([
      'Tell sales',
      'When any Deal is changed (Stage)',
      '2',
      'On',
      'None',
    ]);
    expect(cells(rowOf(host, 'b_monday'))[1]).toBe('Every Monday at 08:00, Europe/Stockholm');
    expect(cells(rowOf(host, 'b_monday'))[3]).toBe('Off');
    expect(cells(rowOf(host, 'c_button'))[1]).toBe('Button on Deal');
    expect(cells(rowOf(host, 'd_call'))[1]).toBe('Incoming call');
  });

  it('words the other schedules, a button without a type and removed things, never an id', async () => {
    const schedule = (every: 'hour' | 'day' | 'month') => ({
      kind: 'schedule' as const,
      every,
      minute: 5,
      ...(every === 'hour' ? {} : { hour: 17 }),
      ...(every === 'month' ? { monthDay: 3 } : {}),
      timeZone: 'UTC',
    });
    const base = FOUR[3] as (typeof FOUR)[number];
    const gone = STAGE.replace(/12$/, '99');
    const triggers: (typeof base.body.trigger)[] = [
      schedule('hour'),
      schedule('day'),
      schedule('month'),
      { kind: 'button' },
      { kind: 'record', typeId: gone, on: ['created', 'deleted'], fields: [gone] },
    ];
    const workflows = triggers.map((trigger, i) => ({
      id: STAGE.replace(/12$/, `7${i}`),
      key: `w${i + 1}`,
      body: { ...base.body, trigger },
    }));
    const { host } = await open({ source: memorySource({ workflows }) });
    expect(['w1', 'w2', 'w3', 'w4', 'w5'].map((k) => cells(rowOf(host, k))[1])).toEqual([
      'Every hour at minute 5, UTC',
      'Every day at 17:05, UTC',
      'Every month on day 3 at 17:05, UTC',
      'Button',
      'When any record of a removed type is created or deleted (a removed field)',
    ]);
    expect(host.querySelector('[data-slot="workflows"]')?.textContent).not.toContain('0190');
  });

  it('counts the problems of each workflow and opens it from the count', async () => {
    const issues = [
      { path: `objects.${ON_DEAL}`, code: 'x' },
      { path: `objects.${ON_DEAL}.steps.0`, code: 'y' },
    ];
    const { host } = await open({ source: memorySource({ issues }) });
    const count = rowOf(host, 'a_deal').querySelector('[data-slot="workflow-problems"]');
    expect(count?.textContent).toBe('2 problems');
    expect(count?.getAttribute('aria-label')).toBe('2 problems in Tell sales: open it');
    await click(count);
    expect(pageOf(host)).toBe('a_deal');
  });

  it('keeps the count of the problems on the card of a phone, and opens from there', async () => {
    const issues = [{ path: `objects.${ON_DEAL}`, code: 'x' }];
    const { host } = await open({ source: memorySource({ issues }) });
    await act(async () => setWidth(390));
    await settle();
    const count = rowOf(host, 'a_deal').querySelector('[data-slot="workflow-problems"]');
    expect(count?.textContent).toBe('1 problem');
    expect(rowOf(host, 'd_call').querySelector('[data-slot="workflow-problems"]')).toBeNull();
    await click(count);
    expect(pageOf(host)).toBe('a_deal');
  });

  it('has the head cells every other table has', async () => {
    const { host } = await open();
    const heads = [...host.querySelectorAll('[data-slot="workflow-table"] th')];
    expect(heads).toHaveLength(6);
    for (const head of heads) {
      expect([...head.classList]).toEqual(expect.arrayContaining(TABLE_HEAD_CLASS.split(' ')));
    }
  });

  it('opens the page of the workflow on "Open"', async () => {
    const { host } = await open();
    const item = await openMenu(host, 'd_call');
    await press(item('Open'), 'Enter');
    expect(pageOf(host)).toBe('d_call');
  });

  it('says when there is none, and offers a new one', async () => {
    const { host } = await open({ source: memorySource({ workflows: [] }) });
    expect(host.querySelector('[data-slot="workflows-empty"]')?.textContent).toContain(
      'There is no workflow yet',
    );
    expect(button('New workflow', host).getAttribute('aria-disabled')).toBeNull();
  });

  it('changes nothing in a read-only workspace', async () => {
    const { host, source } = await open({ stage: 'restricted' });
    expect(host.querySelector('[data-slot="workflows-read-only"]')).not.toBeNull();
    const add = button('New workflow', host);
    expect(add.getAttribute('aria-disabled')).toBe('true');
    await click(add);
    expect(dialog()).toBeNull();
    const item = await openMenu(host, 'a_deal');
    expect(item('Remove').getAttribute('aria-disabled')).toBe('true');
    await press(item('Turn off'), 'Enter');
    expect(source.calls).toEqual([]);
  });

  it('is cards at 390 px, with no table and nothing that cannot wrap', async () => {
    const { host } = await open();
    expect(host.querySelector('table')).not.toBeNull();
    // The width follows the window.
    await act(async () => setWidth(390));
    await settle();
    expect(host.querySelector('table')).toBeNull();
    const cards = host.querySelector('[data-slot="workflow-cards"]') as HTMLElement;
    expect(rowsOf(cards)).toHaveLength(4);
    const card = rowOf(host, 'b_monday');
    expect(card.className).toContain('rounded-xl');
    expect(card.className).toContain('min-w-0');
    expect(card.className).toContain('break-words');
    expect(card.textContent).toContain('Weekly summary');
    expect(card.textContent).toContain('Every Monday at 08:00, Europe/Stockholm · 0 steps');
    // No column head stands over a card, so nothing says a lone "None".
    expect(card.textContent).not.toContain('None');
    expect(cards.querySelector('.whitespace-nowrap:not([data-slot])')).toBeNull();
    // The section tabs wrap instead of pushing the page sideways.
    expect(host.querySelector('nav[aria-label="Sections"]')?.className).toContain('flex-wrap');
  });
});

const kinds = () =>
  [...document.body.querySelectorAll<HTMLInputElement>('input[type="radio"]')].map((r) => r.value);
const radio = (value: string) =>
  document.body.querySelector<HTMLInputElement>(`input[value="${value}"]`);
const field = (label: string) => {
  const found = [...document.body.querySelectorAll('label')].find((l) => l.textContent === label);
  return found?.htmlFor ? document.getElementById(found.htmlFor) : null;
};
const nameBox = () =>
  document.body.querySelector<HTMLInputElement>('[data-slot="localized-row"] input');
const labelsOfForm = () =>
  [...(dialog()?.querySelectorAll('label[for]') ?? [])]
    .map((l) => l.textContent)
    .filter((l) => l !== 'en');

async function start(kind: string, name = 'New one') {
  await click(button('New workflow'));
  await click(radio(kind));
  await setValue(nameBox(), name);
}
const create = async () => {
  await click(button('Create workflow'));
  await settle();
};

/** The body the one operation sent: a new workflow, off and without steps. */
function added(source: ReturnType<typeof memorySource>) {
  expect(source.calls).toHaveLength(1);
  const [op, ...rest] = source.calls[0] ?? [];
  expect(rest).toEqual([]);
  if (op?.op !== 'add') throw new Error('not an add');
  expect(op.object.kind).toBe('workflow');
  expect(op.object.key).toBe('x_new_one');
  expect(op.object.body).toMatchObject({ name: { en: 'New one' }, enabled: false, steps: [] });
  return op.object.body as Record<string, unknown>;
}

describe('new workflow', () => {
  it('offers the five starting points by the functions of the workspace', async () => {
    await open();
    await click(button('New workflow'));
    expect(kinds()).toEqual(['recordCreated', 'fieldChanged', 'schedule', 'button', 'outsideCall']);
    view?.unmount();
    await settle();
    await open({ features: ['core', 'builder', 'workflows.core'] });
    await click(button('New workflow'));
    expect(kinds()).toEqual(['recordCreated', 'fieldChanged', 'button']);
  });

  it('a record is created: asks a name and a record type', async () => {
    const { host, source } = await open();
    await start('recordCreated');
    expect(labelsOfForm()).toEqual(['Record type']);
    await create();
    expect(dialog()?.textContent).toContain('Choose a record type.');
    expect(source.calls).toEqual([]);
    await setValue(field('Record type'), DEAL);
    await create();
    expect(added(source)).toMatchObject({
      trigger: { kind: 'record', typeId: DEAL, on: ['created'] },
      runAs: { kind: 'trigger' },
    });
    expect(dialog()).toBeNull();
    expect(pageOf(host)).toBe('x_new_one');
    expect(focused().textContent).toBe('New one');
  });

  it('a field is changed: asks also the fields', async () => {
    const { source } = await open();
    await start('fieldChanged');
    await setValue(field('Record type'), DEAL);
    await create();
    expect(dialog()?.textContent).toContain('Choose at least one field.');
    const list = [...(dialog()?.querySelectorAll('fieldset') ?? [])].find(
      (f) => f.querySelector('legend')?.textContent === 'Fields to watch',
    ) as HTMLElement;
    await click(list.querySelector('button'));
    await setValue(list.querySelector('select'), STAGE);
    await create();
    expect(added(source).trigger).toEqual({
      kind: 'record',
      typeId: DEAL,
      on: ['updated'],
      fields: [STAGE],
    });
  });

  it('on a schedule: asks the zone, the browser one first, and a role', async () => {
    const { source } = await open();
    await start('schedule');
    expect(labelsOfForm()).toEqual(['Time zone', 'Runs with the rights of the role']);
    const zone = field('Time zone') as HTMLInputElement;
    expect(zone.value).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
    // UTC too, which the browser's own list leaves out: as in the form of the trigger.
    const offered = [...(zone.list?.options ?? [])].map((o) => o.value);
    expect(offered).toEqual(expect.arrayContaining(['Europe/Stockholm', 'UTC']));
    await create();
    expect(dialog()?.textContent).toContain('Choose a role.');
    // Of the draft's two roles only the members': no run can act as one of the portal.
    const roles = (field('Runs with the rights of the role') as HTMLSelectElement).options;
    expect([...roles].map((o) => o.value)).toEqual(['', SALES]);
    await setValue(field('Runs with the rights of the role'), SALES);
    await setValue(zone, 'Moon/Base');
    await create();
    expect(dialog()?.textContent).toContain('This is not a time zone.');
    expect(nameBox()?.value).toBe('New one');
    expect(source.calls).toEqual([]);
    await setValue(zone, 'Europe/Stockholm');
    await create();
    expect(added(source)).toMatchObject({
      trigger: {
        kind: 'schedule',
        every: 'day',
        hour: 8,
        minute: 0,
        timeZone: 'Europe/Stockholm',
      },
      runAs: { kind: 'role', roleId: SALES },
    });
  });

  it('points at an error only when there is one', async () => {
    await open();
    await start('schedule');
    const zone = field('Time zone') as HTMLInputElement;
    const role = field('Runs with the rights of the role') as HTMLSelectElement;
    for (const control of [zone, role]) {
      expect(control.getAttribute('aria-describedby')).toBeNull();
    }
    await setValue(zone, 'Moon/Base');
    await create();
    const described = document.getElementById(role.getAttribute('aria-describedby') ?? '');
    expect(described?.textContent).toBe('Choose a role.');
  });

  it('a button: the record type may be left out', async () => {
    const { source } = await open();
    await start('button');
    expect(labelsOfForm()).toEqual(['Record type (optional)']);
    await create();
    expect(added(source).trigger).toEqual({ kind: 'button' });
  });

  it('an incoming call: asks a role', async () => {
    const { source } = await open();
    await start('outsideCall');
    expect(labelsOfForm()).toEqual(['Runs with the rights of the role']);
    await create();
    expect(source.calls).toEqual([]);
    await setValue(field('Runs with the rights of the role'), SALES);
    await create();
    expect(added(source)).toMatchObject({
      trigger: { kind: 'webhook', inputs: [] },
      runAs: { kind: 'role', roleId: SALES },
    });
  });

  it('asks for a name', async () => {
    const { source } = await open();
    await start('button', '  ');
    await create();
    expect(dialog()?.textContent).toContain('Give it a name in English');
    expect(source.calls).toEqual([]);
  });
});

describe('duplicate, on and off, remove', () => {
  it('duplicates with fresh ids, off, the name marked as a copy', async () => {
    const { host, source } = await open();
    const item = await openMenu(host, 'a_deal');
    await press(item('Duplicate'), 'Enter');
    expect(source.calls).toHaveLength(1);
    const copy = source.live().find((w) => w.body.name.en === 'Tell sales (copy)');
    const original = source.live().find((w) => w.id === ON_DEAL);
    expect(copy?.id).not.toBe(ON_DEAL);
    expect(copy?.body.enabled).toBe(false);
    expect(original?.body.enabled).toBe(true);
    const ids = copy?.body.steps.map((s) => s.id) ?? [];
    expect(ids).toHaveLength(2);
    for (const step of original?.body.steps ?? []) expect(ids).not.toContain(step.id);
    expect(copy?.body.start).toBe(ids[0]);
    expect(rowsOf(host)).toHaveLength(5);
    expect(host.querySelector('[role="status"].sr-only')?.textContent).toContain('was copied');
  });

  it('switches a workflow off and on', async () => {
    const { host, source } = await open();
    await press((await openMenu(host, 'a_deal'))('Turn off'), 'Enter');
    expect(rowOf(host, 'a_deal').querySelector('[data-slot="workflow-state"]')?.textContent).toBe(
      'Off',
    );
    await press((await openMenu(host, 'a_deal'))('Turn on'), 'Enter');
    expect(source.live().find((w) => w.id === ON_DEAL)?.body.enabled).toBe(true);
    expect(source.calls.map((c) => c[0]?.op)).toEqual(['update', 'update']);
  });

  it('asks before it removes; cancel keeps it and gives the focus back', async () => {
    const { host, source } = await open();
    await press((await openMenu(host, 'b_monday'))('Remove'), 'Enter');
    expect(dialog()?.textContent).toContain('Remove Weekly summary?');
    // A long name without a space wraps: a browser widens the dialog past the screen without these.
    const title = dialog()?.querySelector('h2');
    expect(title?.className).toContain('break-words');
    expect(title?.parentElement?.className).toContain('min-w-0');
    expect(dialog()?.contains(focused())).toBe(true);
    await press(button('Cancel'), 'Enter');
    expect(dialog()).toBeNull();
    expect(source.calls).toEqual([]);
    expect(focused().getAttribute('aria-label')).toBe('Actions for Weekly summary');
  });

  it('never asks about a workflow without a name while the dialog fades out', async () => {
    const { host } = await open();
    // As in the app: a closed dialog stays in the page until its animation has ended.
    const style = document.body.appendChild(document.createElement('style'));
    style.textContent = '[data-state="closed"] { animation-name: exit; }';
    await press((await openMenu(host, 'b_monday'))('Remove'), 'Enter');
    await press(button('Cancel'), 'Enter');
    expect(document.body.textContent).not.toContain('Remove ?');
    expect(document.body.textContent).not.toContain('Remove Workflow without a name?');
    expect(dialog()).toBeNull();
    expect(focused().getAttribute('aria-label')).toBe('Actions for Weekly summary');
  });

  it('with the keyboard alone: new, duplicate, remove, the focus on the next row', async () => {
    const { host, source } = await open({ source: memorySource({ workflows: [] }) });
    await press(button('New workflow'), 'Enter');
    await press(radio('button'), ' ');
    await setValue(nameBox(), 'New one');
    await press(button('Create workflow'), 'Enter');
    // Its page opens; back in the list the focus is on its row.
    expect(focused().textContent).toBe('New one');
    await press(button('Back to the list'), 'Enter');
    expect(focused().getAttribute('aria-label')).toBe('Actions for New one');
    await press((await openMenu(host, 'x_new_one'))('Duplicate'), 'Enter');
    expect(rowsOf(host)).toHaveLength(2);
    await press((await openMenu(host, 'x_new_one'))('Remove'), 'Enter');
    await press(button('Remove', dialog() as HTMLElement), 'Enter');
    expect(rowsOf(host)).toHaveLength(1);
    expect(focused().getAttribute('aria-label')).toBe('Actions for New one (copy)');
    // The last row gone, the focus is on "New workflow".
    const key = rowsOf(host)[0]?.dataset.workflowKey as string;
    await press((await openMenu(host, key))('Remove'), 'Enter');
    await press(button('Remove', dialog() as HTMLElement), 'Enter');
    expect(rowsOf(host)).toHaveLength(0);
    expect(focused().textContent).toBe('New workflow');
    expect(source.calls.map((c) => c[0]?.op)).toEqual(['add', 'add', 'remove', 'remove']);
  });

  it('takes every text of the section and the dialog from the catalog', async () => {
    const { host } = await open({ features: ALL_FEATURES });
    expect(host.textContent).not.toContain('workflowEditor');
    await click(button('New workflow'));
    expect(dialog()?.textContent).not.toMatch(/\b(new|list)\.[a-z]/);
  });
});
