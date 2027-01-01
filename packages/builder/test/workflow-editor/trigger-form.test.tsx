// The form of what starts a workflow, one kind at a time: what is typed gives exactly the stored
// trigger, what is stored is shown again and an untouched save sends nothing.
import { treeIssues, type WorkflowBody, workflowBodySchema } from '@erp/workflow';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { byLabel, click, i18n, type Mounted, setValue } from '../forms/helpers.tsx';
import { options, typeFormula } from './formula.ts';
import {
  ALL_FEATURES,
  button,
  DEAL,
  dialog,
  flow,
  focused,
  id,
  memorySource,
  ON_DEAL,
  openMenu,
  openWorkflows,
  press,
  SALES,
  STAGE,
  STEP,
  settle,
  setWidth,
  TITLE,
} from './helpers.tsx';

let view: Mounted | undefined;
afterEach(async () => {
  vi.useRealTimers();
  view?.unmount();
  view = undefined;
  await settle();
  document.body.innerHTML = '';
  setWidth(1024);
});

const slot = (name: string, root: ParentNode = document.body) =>
  root.querySelector<HTMLElement>(`[data-slot="${name}"]`);
/** The whole drawer: with its cross, and what holds the focus when nothing in it does. */
const drawer = () => slot('editor-drawer')?.closest('[role="dialog"]') as HTMLElement;
const field = (label: string) => byLabel(drawer(), label) as HTMLInputElement;
const box = (name: string) => drawer().querySelector<HTMLInputElement>(`[name="${name}"]`);
const when = () => drawer().querySelector<HTMLTextAreaElement>('textarea');

async function open(
  trigger: WorkflowBody['trigger'],
  more: Partial<WorkflowBody> = {},
  options: Parameters<typeof openWorkflows>[0] = {},
) {
  const source = memorySource({
    workflows: [{ id: ON_DEAL, key: 'a_deal', body: flow('Tell sales', trigger, more) }],
  });
  const opened = await openWorkflows({ source, ...options });
  view = opened.view;
  await press((await openMenu(opened.host, 'a_deal'))('Open'), 'Enter');
  await press(slot('workflow-edit-trigger'), 'Enter');
  return source;
}

const stored = (source: ReturnType<typeof memorySource>) =>
  source.live().find((w) => w.id === ON_DEAL)?.body as WorkflowBody;

async function save() {
  await press(slot('drawer-save'), 'Enter');
}

/** Saves and holds what was stored to the format and the tree. */
async function saved(source: ReturnType<typeof memorySource>) {
  await save();
  expect(dialog()).toBeNull();
  expect(source.calls).toHaveLength(1);
  const body = stored(source);
  expect(workflowBodySchema.safeParse(body).success).toBe(true);
  expect(treeIssues(body)).toEqual([]);
  return body;
}

const kind = (value: string) => setValue(field('What starts it'), value);
const words = (text: string) =>
  vi.waitFor(
    async () => {
      await settle();
      expect(drawer().textContent).toContain(text);
    },
    { timeout: 10_000 },
  );

const CALL: WorkflowBody['trigger'] = { kind: 'webhook', inputs: [] };

describe('a record', () => {
  const table: [string, () => Promise<void>, WorkflowBody['trigger']][] = [
    ['created', async () => {}, { kind: 'record', typeId: DEAL, on: ['created'] }],
    [
      'created or changed in one field, under a condition',
      async () => {
        await click(box('updated'));
        await click(button('Add', drawer()));
        await setValue(field('Fields to watch'), STAGE);
        await setValue(when(), 'title = "x"');
      },
      {
        kind: 'record',
        typeId: DEAL,
        on: ['created', 'updated'],
        fields: [STAGE],
        when: { formula: 'title = "x"' },
      },
    ],
    [
      'deleted, which stands alone',
      async () => {
        await click(box('updated'));
        await click(button('Add', drawer()));
        await click(box('deleted'));
      },
      { kind: 'record', typeId: DEAL, on: ['deleted'] },
    ],
  ];

  it.each(table)('%s', async (_name, type, expected) => {
    const source = await open(CALL);
    await kind('record');
    await setValue(field('Record type'), DEAL);
    await type();
    expect((await saved(source)).trigger).toEqual(expected);
  });

  it('writes the fields only with "changed", and never an empty list', async () => {
    const source = await open({
      kind: 'record',
      typeId: DEAL,
      on: ['updated'],
      fields: [STAGE, TITLE],
    });
    await click(drawer().querySelector('[aria-label="Remove item 2"]'));
    await click(box('created'));
    await click(box('updated'));
    expect((await saved(source)).trigger).toEqual({
      kind: 'record',
      typeId: DEAL,
      on: ['created'],
    });
  });

  it('removes the list itself with the last field', async () => {
    const source = await open({ kind: 'record', typeId: DEAL, on: ['updated'], fields: [STAGE] });
    await click(drawer().querySelector('[aria-label="Remove item 1"]'));
    expect((await saved(source)).trigger).toEqual({
      kind: 'record',
      typeId: DEAL,
      on: ['updated'],
    });
  });

  it('shows what is stored and sends nothing untouched', async () => {
    const trigger: WorkflowBody['trigger'] = {
      kind: 'record',
      typeId: DEAL,
      on: ['created', 'updated'],
      fields: [STAGE],
      when: { formula: 'title = "a"' },
    };
    const source = await open(trigger);
    expect(field('What starts it').value).toBe('record');
    expect(field('Record type').value).toBe(DEAL);
    expect([box('created'), box('updated'), box('deleted')].map((b) => b?.checked)).toEqual([
      true,
      true,
      false,
    ]);
    expect(field('Fields to watch').value).toBe(STAGE);
    expect(when()?.value).toBe('title = "a"');
    await save();
    expect(dialog()).toBeNull();
    expect(source.calls).toEqual([]);
  });

  it('shows fields stored without "changed", which narrow the start too', async () => {
    const source = await open({ kind: 'record', typeId: DEAL, on: ['created'], fields: [STAGE] });
    expect(field('Fields to watch').value).toBe(STAGE);
    await click(drawer().querySelector('[aria-label="Remove item 1"]'));
    expect((await saved(source)).trigger).toEqual({
      kind: 'record',
      typeId: DEAL,
      on: ['created'],
    });
  });

  it('says what a stored trigger names that is gone, at its field', async () => {
    await open({ kind: 'record', typeId: id(99), on: ['created', 'deleted'] });
    await words('The record type that starts it does not exist.');
    await words('cannot be combined with other events');
    expect(field('Record type').getAttribute('aria-invalid')).toBe('true');
    expect(box('deleted')?.getAttribute('aria-invalid')).toBe('true');
  });

  it('cannot be saved without a type or an event, and says so at the field', async () => {
    const source = await open(CALL);
    await kind('record');
    expect(drawer().textContent).toContain('Choose a record type.');
    await setValue(field('Record type'), DEAL);
    await click(box('created'));
    expect(drawer().textContent).toContain('Choose at least one event.');
    expect(slot('drawer-save')?.getAttribute('aria-disabled')).toBe('true');
    await save();
    expect(source.calls).toEqual([]);
  });
});

describe('an untouched save', () => {
  const zone = 'Europe/Stockholm';
  const full: Partial<WorkflowBody> = {
    description: { en: 'Why', sv: 'Varför' },
    enabled: true,
    start: STEP,
    steps: [{ id: STEP, type: 'wait', hours: 1 }],
  };
  const TRIGGERS: [string, WorkflowBody['trigger']][] = [
    [
      'a record, every member',
      {
        kind: 'record',
        typeId: DEAL,
        on: ['updated', 'created'],
        fields: [TITLE, STAGE],
        when: { formula: 'title = "a"' },
      },
    ],
    ['a record, no optional member', { kind: 'record', typeId: DEAL, on: ['updated'] }],
    [
      'a record, empty members',
      { kind: 'record', typeId: DEAL, on: ['updated'], fields: [], when: { formula: '' } },
    ],
    ['every hour', { kind: 'schedule', every: 'hour', minute: 5, timeZone: zone }],
    ['every day', { kind: 'schedule', every: 'day', hour: 0, minute: 0, timeZone: 'UTC' }],
    [
      'every week',
      { kind: 'schedule', every: 'week', weekday: 7, hour: 23, minute: 59, timeZone: zone },
    ],
    [
      'every month',
      { kind: 'schedule', every: 'month', monthDay: 28, hour: 3, minute: 1, timeZone: zone },
    ],
    ['a button, every member', { kind: 'button', typeId: DEAL, roles: [SALES] }],
    ['a button, no optional member', { kind: 'button' }],
    ['a button, an empty list of roles', { kind: 'button', roles: [] }],
    ['a call with inputs', { kind: 'webhook', inputs: [{ name: 'a', type: 'date' }] }],
    ['a call without inputs', { kind: 'webhook', inputs: [] }],
  ];
  const RIGHTS: WorkflowBody['runAs'][] = [{ kind: 'trigger' }, { kind: 'role', roleId: SALES }];
  const table = TRIGGERS.flatMap(([name, trigger]) =>
    RIGHTS.flatMap((runAs) =>
      [full, {}].map((more) => ({
        name: `${name}, ${runAs.kind}, ${more === full ? 'full' : 'bare'} body`,
        trigger,
        more: { ...more, runAs },
      })),
    ),
  );

  it.each(table)('sends nothing: $name', async ({ trigger, more }) => {
    const source = await open(trigger, more);
    const before = structuredClone(stored(source));
    expect(slot('drawer-save')?.getAttribute('aria-disabled')).toBeNull();
    await save();
    expect(dialog()).toBeNull();
    expect(source.calls).toEqual([]);
    expect(stored(source)).toEqual(before);
  });

  it('and a save of one member leaves every other as it was', async () => {
    const trigger: WorkflowBody['trigger'] = {
      kind: 'schedule',
      every: 'month',
      monthDay: 28,
      hour: 3,
      minute: 1,
      timeZone: zone,
    };
    const source = await open(trigger, full);
    const before = structuredClone(stored(source));
    await setValue(field('Minute'), '2');
    expect(await saved(source)).toEqual({ ...before, trigger: { ...trigger, minute: 2 } });
  });
});

describe('a schedule', () => {
  const zone = 'Europe/Stockholm';
  const schedule = (more: Record<string, unknown>) =>
    ({ kind: 'schedule', minute: 30, timeZone: zone, ...more }) as WorkflowBody['trigger'];
  const table: [string, string, [string, string][], Record<string, unknown>][] = [
    ['every hour', 'hour', [['Minute', '30']], { every: 'hour' }],
    ['every day', 'day', [['Hour', '2']], { every: 'day', hour: 2 }],
    ['every week', 'week', [['Day of the week', '3']], { every: 'week', hour: 8, weekday: 3 }],
    [
      'every month',
      'month',
      [['Day of the month', '28']],
      { every: 'month', hour: 8, monthDay: 28 },
    ],
  ];

  it.each(table)('%s', async (_name, every, typed, members) => {
    const source = await open(CALL);
    await kind('schedule');
    await setValue(field('How often'), every);
    for (const [label, value] of typed) await setValue(field(label), value);
    await setValue(field('Minute'), '30');
    await setValue(field('Time zone'), zone);
    expect((await saved(source)).trigger).toEqual(schedule(members));
  });

  it('shows only the fields of its frequency, and the zones with UTC', async () => {
    await open(CALL);
    await kind('schedule');
    await setValue(field('How often'), 'hour');
    expect(byLabel(drawer(), 'Hour')).toBeNull();
    expect(byLabel(drawer(), 'Day of the week')).toBeNull();
    expect(byLabel(drawer(), 'Day of the month')).toBeNull();
    await setValue(field('How often'), 'week');
    // 1 is Monday, in the words the list has too.
    expect([...field('Day of the week').querySelectorAll('option')].map((o) => o.text)).toEqual([
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
      'Sunday',
    ]);
    await setValue(field('How often'), 'month');
    expect(drawer().textContent).toContain('At most 28');
    expect(field('Day of the month').querySelectorAll('option')).toHaveLength(28);
    const zones = [...drawer().querySelectorAll<HTMLOptionElement>('datalist option')];
    expect(zones.map((o) => o.value)).toContain('UTC');
    expect(zones.map((o) => o.value)).toContain(zone);
  });

  it('presets the zone of the browser', async () => {
    // Not the zone of the machine: where that is UTC, a fixed `UTC` would pass too.
    const real = Intl.DateTimeFormat.prototype.resolvedOptions;
    const spy = vi
      .spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
      .mockImplementation(function (this: Intl.DateTimeFormat) {
        return { ...real.call(this), timeZone: 'America/Lima' };
      });
    try {
      await open(CALL);
      await kind('schedule');
      expect(field('Time zone').value).toBe('America/Lima');
    } finally {
      spy.mockRestore();
    }
  });

  it('shows what is stored and sends nothing untouched', async () => {
    const source = await open(schedule({ every: 'week', hour: 8, weekday: 1 }), {});
    expect(field('How often').value).toBe('week');
    expect(field('Day of the week').value).toBe('1');
    expect(field('Hour').value).toBe('8');
    expect(field('Minute').value).toBe('30');
    expect(field('Time zone').value).toBe(zone);
    await save();
    expect(dialog()).toBeNull();
    expect(source.calls).toEqual([]);
  });

  /** The five times, as the zone writes these instants. */
  const written = (instants: string[], timeZone: string) =>
    instants.map((at) =>
      new Intl.DateTimeFormat('en', {
        timeZone,
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
        timeZoneName: 'short',
      }).format(new Date(at)),
    );
  const times = () => [...drawer().querySelectorAll('[data-slot="next-runs"] li')];

  it.each([
    [
      'over the change to summer time, where the skipped time comes at the change',
      '2026-03-27T12:00:00Z',
      { every: 'day', hour: 2, minute: 30, timeZone: zone },
      [
        '2026-03-28T01:30:00.000Z',
        '2026-03-29T01:00:00.000Z',
        '2026-03-30T00:30:00.000Z',
        '2026-03-31T00:30:00.000Z',
        '2026-04-01T00:30:00.000Z',
      ],
    ],
    [
      'monthly on the 28th',
      '2026-01-29T00:00:00Z',
      { every: 'month', monthDay: 28, hour: 8, minute: 0, timeZone: 'UTC' },
      [
        '2026-02-28T08:00:00.000Z',
        '2026-03-28T08:00:00.000Z',
        '2026-04-28T08:00:00.000Z',
        '2026-05-28T08:00:00.000Z',
        '2026-06-28T08:00:00.000Z',
      ],
    ],
    [
      'weekly, in a zone far from the reader',
      '2026-12-24T00:00:00Z',
      { every: 'week', weekday: 1, hour: 8, minute: 0, timeZone: 'Asia/Tokyo' },
      [
        '2026-12-27T23:00:00.000Z',
        '2027-01-03T23:00:00.000Z',
        '2027-01-10T23:00:00.000Z',
        '2027-01-17T23:00:00.000Z',
        '2027-01-24T23:00:00.000Z',
      ],
    ],
  ])('shows the next five times %s', async (_name, now, members, instants) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(now));
    await open({ kind: 'schedule', ...members } as WorkflowBody['trigger']);
    expect(times().map((li) => li.textContent)).toEqual(written(instants, members.timeZone));
    expect(times().map((li) => li.querySelector('time')?.getAttribute('datetime'))).toEqual(
      instants,
    );
    // Without bullets they stand under their heading, not indented as a list with its marks cut off.
    expect(times()[0]?.parentElement?.classList.contains('list-none')).toBe(true);
  });

  it('works the times out again, and for a wrong zone shows its problem and none', async () => {
    const source = await open(schedule({ every: 'day', hour: 8 }));
    const before = times().map((li) => li.textContent);
    await setValue(field('Hour'), '9');
    expect(times().map((li) => li.textContent)).not.toEqual(before);
    await setValue(field('Time zone'), 'Mars/Base');
    expect(times()).toEqual([]);
    expect(slot('next-runs-none')).not.toBeNull();
    expect(field('Time zone').getAttribute('aria-invalid')).toBe('true');
    expect(drawer().textContent).toContain('This is not a time zone.');
    await save();
    expect(source.calls).toEqual([]);
  });
});

describe('a button', () => {
  it('writes the record type and the roles, and leaves out what is empty', async () => {
    const source = await open(CALL);
    await kind('button');
    await setValue(field('Record type (optional)'), DEAL);
    const picker = drawer().querySelector<HTMLElement>('[role="combobox"]') as HTMLElement;
    await act(async () => picker.focus());
    await press(picker, 'Enter');
    expect((await saved(source)).trigger).toEqual({ kind: 'button', typeId: DEAL, roles: [SALES] });
  });

  it('writes no empty list when the last role goes', async () => {
    const source = await open({ kind: 'button', roles: [SALES] });
    await click(drawer().querySelector('[data-chip-remove]'));
    expect((await saved(source)).trigger).toEqual({ kind: 'button' });
  });

  it('shows what is stored and sends nothing untouched', async () => {
    const source = await open({ kind: 'button', typeId: DEAL, roles: [SALES] });
    expect(field('Record type (optional)').value).toBe(DEAL);
    expect(drawer().querySelector(`[data-role-id="${SALES}"]`)?.textContent).toContain('Sales');
    await save();
    expect(source.calls).toEqual([]);
    expect(dialog()).toBeNull();
  });

  it('closes the open list of roles with Escape, not the drawer', async () => {
    await open({ kind: 'button' });
    const picker = drawer().querySelector<HTMLElement>('[role="combobox"]') as HTMLElement;
    await act(async () => picker.focus());
    expect(picker.getAttribute('aria-expanded')).toBe('true');
    await press(picker, 'Escape');
    expect(slot('editor-drawer')).not.toBeNull();
    expect(focused()).toBe(picker);
    expect(picker.getAttribute('aria-expanded')).toBe('false');
    await press(picker, 'Escape');
    expect(dialog()).toBeNull();
  });

  it('says a role that is gone at the roles', async () => {
    await open({ kind: 'button', roles: [id(99)] });
    await words('Something it names no longer exists, or you may not see it.');
  });
});

describe('an incoming call', () => {
  const inputName = (n: number) => field(`Name of input ${n}`);

  it('writes the inputs by name and type', async () => {
    const source = await open({ kind: 'button' });
    await kind('webhook');
    expect(drawer().textContent).toContain('Settings, Workflows, after publishing');
    await click(button('Add', drawer()));
    await setValue(inputName(1), 'order_id');
    await click(button('Add', drawer()));
    await setValue(inputName(2), 'paid');
    await setValue(field('Type of input 2'), 'boolean');
    expect((await saved(source)).trigger).toEqual({
      kind: 'webhook',
      inputs: [
        { name: 'order_id', type: 'text' },
        { name: 'paid', type: 'boolean' },
      ],
    });
  });

  it('refuses a name that is not allowed, and the same name twice', async () => {
    const source = await open(CALL);
    await click(button('Add', drawer()));
    await setValue(inputName(1), 'Order');
    expect(inputName(1).getAttribute('aria-invalid')).toBe('true');
    await setValue(inputName(1), 'a');
    await click(button('Add', drawer()));
    await setValue(inputName(2), 'a');
    expect(drawer().textContent).toContain('Each name can be used only once');
    await save();
    expect(source.calls).toEqual([]);
  });

  it('takes 20 inputs and no more, and sends nothing untouched', async () => {
    const inputs = Array.from({ length: 20 }, (_, i) => ({
      name: `n${i}`,
      type: 'date' as const,
    }));
    const source = await open({ kind: 'webhook', inputs });
    expect(inputName(20).value).toBe('n19');
    expect(field('Type of input 20').value).toBe('date');
    expect(button('Add', drawer()).hasAttribute('disabled')).toBe(true);
    await save();
    expect(source.calls).toEqual([]);
    expect(dialog()).toBeNull();
  });
});

describe('the kind', () => {
  const steps: Partial<WorkflowBody> = {
    start: STEP,
    steps: [{ id: STEP, type: 'wait', hours: 1 }],
  };
  const record: WorkflowBody['trigger'] = { kind: 'record', typeId: DEAL, on: ['created'] };

  it('asks when steps exist, keeps them, and can be declined', async () => {
    const source = await open(record, steps);
    await kind('button');
    expect(slot('kind-change')?.textContent).toContain('The steps stay.');
    await press(button('Keep it as it is'), 'Enter');
    expect(field('What starts it').value).toBe('record');
    await kind('button');
    await press(button('Keep it as it is'), 'Escape');
    expect(slot('kind-change')).toBeNull();
    expect(slot('drawer-discard')).toBeNull();
    expect(field('What starts it').value).toBe('record');
    expect(focused()).toBe(field('What starts it'));
    await kind('button');
    await press(slot('kind-change-confirm'), 'Enter');
    expect(field('What starts it').value).toBe('button');
    const body = await saved(source);
    expect(body.trigger).toEqual({ kind: 'button', typeId: DEAL });
    expect(body.steps).toEqual(steps.steps);
  });

  it('does not ask without steps, and going back restores what was there', async () => {
    const source = await open(record);
    await kind('webhook');
    expect(slot('kind-change')).toBeNull();
    await kind('record');
    await save();
    expect(source.calls).toEqual([]);
  });

  it('offers a schedule and a call only where the workspace has them', async () => {
    await open(record, {}, { features: ['core', 'builder', 'workflows.core'] });
    expect(
      [...field('What starts it').querySelectorAll('option')].map(
        (o) => (o as HTMLOptionElement).value,
      ),
    ).toEqual(['record', 'button']);
  });

  it('names a kind as the dialog of a new workflow names it', async () => {
    await open(record);
    const names = [...field('What starts it').querySelectorAll('option')].map((o) => o.textContent);
    expect(names).toEqual([
      'A record is created, changed or deleted',
      ...['schedule', 'button', 'outsideCall'].map((k) =>
        String(i18n.t(`workflowEditor:new.kind.${k}.name`)),
      ),
    ]);
  });

  it('asks for the role in the same drawer when it runs as the person', async () => {
    const source = await open(record, { runAs: { kind: 'trigger' } });
    expect(slot('run-as')).toBeNull();
    await kind('schedule');
    const picker = slot('run-as') as HTMLElement;
    expect(picker.querySelector('input[type="radio"]')).toBeNull();
    await words('must run with the rights of a role');
    await setValue(byLabel(picker, 'Role'), SALES);
    expect((await saved(source)).runAs).toEqual({ kind: 'role', roleId: SALES });
  });

  it.each([
    ['older rights', () => click(box('updated')), { ...record, on: ['created', 'updated'] }, SALES],
    [
      'the role asked for here',
      async () => {
        await kind('webhook');
        await setValue(byLabel(slot('run-as') as HTMLElement, 'Role'), SALES);
      },
      CALL,
      id(99),
    ],
  ])('never writes %s over a role another person gave it meanwhile', async (...row) => {
    const [, type, trigger, roleId] = row;
    const source = await open(record, { runAs: { kind: 'trigger' } });
    await type();
    const runAs: WorkflowBody['runAs'] = { kind: 'role', roleId };
    // Somebody else gives it a role; the draft is loaded again when this save is refused.
    await source.apply(await source.load(), [
      { op: 'update', id: ON_DEAL, body: { ...stored(source), runAs } },
    ]);
    source.refuse = Object.assign(new Error('x'), {
      code: 'CONFLICT',
      data: { reason: 'draft_rev' },
    });
    await save();
    expect(slot('workflow-refused', drawer())).not.toBeNull();
    source.refuse = null;
    await save();
    expect(dialog()).toBeNull();
    expect(stored(source)).toMatchObject({ trigger, runAs });
  });

  it('takes the role back when the kind goes back', async () => {
    const source = await open(record, { runAs: { kind: 'trigger' } });
    await kind('webhook');
    await setValue(byLabel(slot('run-as') as HTMLElement, 'Role'), SALES);
    await kind('record');
    await save();
    expect(source.calls).toEqual([]);
    expect(stored(source).runAs).toEqual({ kind: 'trigger' });
  });
});

/** The button in the drawer's corner, named for a screen reader only. */
const cross = () =>
  [...drawer().querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === 'Close',
  );

describe('the drawer', () => {
  const record: WorkflowBody['trigger'] = { kind: 'record', typeId: DEAL, on: ['created'] };

  it.each([
    ['Cancel', () => press(slot('drawer-cancel'), 'Enter')],
    ['the cross', () => press(cross(), 'Enter')],
    [
      'Escape',
      async () => {
        await act(async () => {
          field('What starts it').dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
          );
        });
        await settle();
      },
    ],
  ])('asks before %s drops a change', async (_name, leave) => {
    const source = await open(record);
    await click(box('updated'));
    await leave();
    expect(slot('drawer-discard')).not.toBeNull();
    await press(button('Discard changes'), 'Enter');
    expect(dialog()).toBeNull();
    expect(source.calls).toEqual([]);
    expect(focused().dataset.slot).toBe('workflow-edit-trigger');
  });

  it('keeps the form after a failed save, and saves once by the keyboard', async () => {
    const source = await open(record);
    await click(box('updated'));
    source.refuse = Object.assign(new Error('server words'), { code: 'FORBIDDEN' });
    await save();
    expect(slot('workflow-refused', drawer())?.textContent).toBe('You may not make this change.');
    expect(box('updated')?.checked).toBe(true);
    source.refuse = null;
    await save();
    expect(source.calls).toHaveLength(1);
    expect(source.calls[0]).toHaveLength(1);
    expect(focused().dataset.slot).toBe('workflow-edit-trigger');
  });

  it('says a failed check of what is typed, marks nothing, and checks again', async () => {
    const issue = { path: 'trigger.typeId', code: 'missing_ref' };
    const check = vi.fn(async () => ({ issues: [issue], features: [] as string[] }));
    await open(record, {}, { check });
    const gone = 'Something it names no longer exists, or you may not see it.';
    await words(gone);
    check.mockRejectedValueOnce(new Error('server words'));
    await click(box('updated'));
    await words('The check for problems did not work.');
    const note = slot('drawer-check-failed', drawer()) as HTMLElement;
    expect(note.getAttribute('role')).toBe('alert');
    expect(note.textContent).not.toContain('server words');
    expect(drawer().textContent).not.toContain(gone);
    expect(field('Record type').getAttribute('aria-invalid')).toBeNull();
    // What was typed can still be saved: the check stops nothing.
    expect(slot('drawer-save')?.getAttribute('aria-disabled')).toBeNull();
    await press(button('Check again', note), 'Enter');
    expect(slot('drawer-check-failed')).toBeNull();
    // The button went with the note; the focus stays in the drawer.
    expect(drawer().contains(focused())).toBe(true);
    await words(gone);
    expect(box('updated')?.checked).toBe(true);
  });

  it('cannot be opened in a read-only workspace', async () => {
    await open(record, {}, { stage: 'restricted', features: ALL_FEATURES });
    expect(dialog()).toBeNull();
    expect(slot('workflow-edit-trigger')?.getAttribute('aria-disabled')).toBe('true');
  });
});

describe('the condition in the formula editor', () => {
  const record: WorkflowBody['trigger'] = { kind: 'record', typeId: DEAL, on: ['created'] };
  const area = () => when() as HTMLTextAreaElement;
  const names = () =>
    options().map((o) => o.querySelector('.font-mono')?.textContent ?? o.textContent);
  const listed = () => document.querySelector('[role="listbox"]:not([hidden])');
  const key = async (name: string) => {
    await act(async () => {
      area().dispatchEvent(
        new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }),
      );
    });
    await settle();
  };
  const ready = async () => {
    await act(() => vi.waitFor(() => expect(when()).toBeTruthy()));
    area().focus();
  };
  const formulas = () => ({
    check: vi.fn(),
    functions: vi.fn(async () => ({ functions: [] })),
    status: vi.fn(),
    retry: vi.fn(),
    plans: vi.fn(),
  });

  it('takes a name and a function by the keyboard', async () => {
    const source = await open(record);
    await ready();
    await typeFormula(area(), 'tit');
    expect(names()[0]).toContain('title');
    await key('Enter');
    expect(area().value).toBe('title');
    await act(() =>
      vi.waitFor(async () => {
        await typeFormula(area(), 'title = LOW');
        expect(names()[0]).toContain('LOWER');
      }),
    );
    await key('Tab');
    expect(area().value).toBe('title = LOWER(');
    await typeFormula(area(), 'title = LOWER("a")');
    expect((await saved(source)).trigger).toMatchObject({
      when: { formula: 'title = LOWER("a")' },
    });
  });

  it('keeps the option the arrow keys are on in sight', async () => {
    const scrolled: (string | null)[] = [];
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (
      this: Element,
    ) {
      scrolled.push(this.id);
    });
    try {
      await open(record);
      await ready();
      await typeFormula(area(), 't');
      expect(options().length).toBeGreaterThan(1);
      scrolled.length = 0;
      await key('ArrowDown');
      expect(area().getAttribute('aria-activedescendant')).toBe(options()[1]?.id);
      expect(scrolled).toEqual([options()[1]?.id]);
    } finally {
      scroll.mockRestore();
    }
  });

  it('offers the names of the copy being edited, not of the saved trigger', async () => {
    await open(record);
    await ready();
    await typeFormula(area(), 'ol');
    expect(names().join()).not.toMatch(/\bold\b/);
    await click(box('updated'));
    await typeFormula(area(), 'old');
    expect(names().join()).toMatch(/\bold\b/);
  });

  it.each<[string, string[], boolean]>([
    ['without records.formulas', ALL_FEATURES, true],
    ['without formula procedures', [...ALL_FEATURES, 'records.formulas'], false],
    ['with both', [...ALL_FEATURES, 'records.formulas'], true],
  ])('is drawn %s and has no formula checked by them', async (_name, features, served) => {
    const api = formulas();
    const source = memorySource({
      workflows: [{ id: ON_DEAL, key: 'a_deal', body: flow('Tell sales', record) }],
    });
    const opened = await openWorkflows({ source, features, ...(served ? { formulas: api } : {}) });
    view = opened.view;
    await press((await openMenu(opened.host, 'a_deal'))('Open'), 'Enter');
    await press(slot('workflow-edit-trigger'), 'Enter');
    await ready();
    expect(area().getAttribute('dir')).toBe('ltr');
    await typeFormula(area(), 'tit');
    expect(names()[0]).toContain('title');
    // Longer than the editor's own pause before a check.
    await settle(400);
    // The workflow's own check judges a formula. Which names may be offered is the rule of
    // `formulas/shown.ts`, whose tools load the list of functions (offered.test.tsx).
    for (const call of [api.check, api.status, api.retry, api.plans]) {
      expect(call).not.toHaveBeenCalled();
    }
  });

  it('closes the list with Escape first, and only then asks about the drawer', async () => {
    await open(record);
    await ready();
    await typeFormula(area(), 'tit');
    expect(listed()).not.toBeNull();
    await key('Escape');
    expect(listed()).toBeNull();
    expect(slot('drawer-discard')).toBeNull();
    expect(drawer()).not.toBeNull();
    expect(focused()).toBe(area());
    await key('Escape');
    expect(slot('drawer-discard')).not.toBeNull();
  });
});
