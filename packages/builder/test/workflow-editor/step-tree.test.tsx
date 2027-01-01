// The step tree of one workflow: what is drawn, how steps are added, moved and removed, what is
// refused and said, and where the focus goes.
import type { WorkflowBody } from '@erp/config';
import { useTranslation } from '@erp/i18n';
import { type Step, treeIssues } from '@erp/workflow';
import {
  type WorkflowTreeLane,
  type WorkflowTreeRefusal,
  workflowTreeLanes,
} from '@erp/workflow/editor';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type StepLookups, stepWords } from '../../src/workflow-editor/step-words.ts';
import { catalog, click, type Mounted, mount, setValue } from '../forms/helpers.tsx';
import {
  ALL_FEATURES,
  DEAL,
  flow,
  focused,
  id,
  memorySource,
  ON_DEAL,
  openMenu,
  openWorkflows,
  press,
  SALES,
  type Source,
  STAGE,
  settle,
  setWidth,
  TITLE,
} from './helpers.tsx';
import '../../src/workflow-editor/steps/Ai.tsx';
import '../../src/workflow-editor/steps/CallConnector.tsx';

const EVERY = [...ALL_FEATURES, 'workflows.connectors', 'workflows.ai'];
const TYPES = [
  'condition',
  'createRecord',
  'updateRecord',
  'email',
  'notify',
  'approval',
  'wait',
  'callConnector',
  'ai',
] as const;

let view: Mounted | undefined;
afterEach(async () => {
  view?.unmount();
  view = undefined;
  await settle();
  document.body.innerHTML = '';
  setWidth(1024);
});

const s = (n: number) => id(500 + n);
const wait = (n: number, next?: number): Step => ({
  id: s(n),
  type: 'wait',
  hours: n,
  ...(next === undefined ? {} : { next: s(next) }),
});
const condition = (n: number, then?: number, otherwise?: number): Step => ({
  id: s(n),
  type: 'condition',
  when: { formula: '' },
  // biome-ignore lint/suspicious/noThenProperty: `then` is the condition's lane member of the format
  ...(then === undefined ? {} : { then: s(then) }),
  ...(otherwise === undefined ? {} : { else: s(otherwise) }),
});
const onButton = (steps: Step[]): WorkflowBody =>
  flow('Tree', { kind: 'button', typeId: DEAL }, steps[0] ? { start: steps[0].id, steps } : {});

/** Wait, then a condition; under "If true" a condition with a wait, under "Otherwise" two waits. */
const THREE = () =>
  onButton([wait(1, 2), condition(2, 3, 5), condition(3, 4), wait(4), wait(5, 6), wait(6)]);

interface Opened {
  host: HTMLElement;
  source: Source;
}

async function open(
  body: WorkflowBody,
  options: { features?: string[]; off?: string[] } = {},
): Promise<Opened> {
  const source = memorySource({ workflows: [{ id: ON_DEAL, key: 'w', body }] });
  const opened = await openWorkflows({
    source,
    features: options.features ?? EVERY,
    check: async () => ({ issues: [], features: options.off ?? [] }),
  });
  view = opened.view;
  await press((await openMenu(opened.host, 'w'))('Open'), 'Enter');
  return { host: opened.host, source };
}

const tree = () => document.body.querySelector<HTMLElement>('[data-slot="workflow-tree"]')!;
const draft = (source: Source) => source.live()[0]!.body as WorkflowBody;
const status = () => tree().querySelector('[data-slot="tree-status"]')?.textContent?.trim() ?? '';
const card = (step: string) => tree().querySelector<HTMLElement>(`li[data-step="${step}"]`)!;
const part = (step: string, slot: string) =>
  card(step).querySelector<HTMLElement>(`:scope > [data-slot="step-card"] [data-slot="${slot}"]`)!;
const addButton = (label: string) => {
  const found = [...tree().querySelectorAll<HTMLElement>('[data-slot="add-step"]')].filter(
    (b) => b.getAttribute('aria-label') === label,
  );
  expect(found, label).toHaveLength(1);
  return found[0]!;
};
const items = () => [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')];
const action = (name: string) =>
  document.body.querySelector<HTMLElement>(`[role="menuitem"][data-action="${name}"]`)!;
const offeredType = (type: string) =>
  document.body.querySelector<HTMLElement>(`[role="menuitem"][data-type="${type}"]`)!;
const reason = (item: HTMLElement) =>
  document.getElementById(item.getAttribute('aria-describedby') ?? '')?.textContent;
const drawer = () => document.body.querySelector<HTMLElement>('[data-slot="editor-drawer"]');

/** The dialog and the drawer are lazy or take the focus a tick later. */
const rest = () => settle(30);

async function closeDrawer() {
  await press(drawer()?.querySelector<HTMLElement>('[data-slot="drawer-cancel"]'), 'Enter');
  await rest();
}

async function add(label: string, type: string) {
  await press(addButton(label), 'Enter');
  await press(offeredType(type), 'Enter');
  await rest();
}

async function menu(step: string) {
  await press(part(step, 'step-menu'), 'Enter');
}
async function choose(step: string, name: string) {
  await menu(step);
  await press(action(name), 'Enter');
  await rest();
}
const closeMenu = async () => {
  await press(document.activeElement as HTMLElement, 'Escape');
  await rest();
};

interface Shape {
  member: string;
  cards: { id: string; lanes: Shape[] }[];
}
const modelShape = (lane: WorkflowTreeLane): Shape => ({
  member: lane.member,
  cards: lane.cards.map((c) => ({ id: c.id, lanes: c.lanes.map(modelShape) })),
});
function drawnShape(holder: Element, member: string): Shape {
  const list = holder.querySelector(':scope > ol');
  return {
    member,
    cards: [...(list?.children ?? [])].map((li) => ({
      id: li.getAttribute('data-step')!,
      lanes: [...li.querySelectorAll(':scope > [data-slot="step-branch"]')].map((b) =>
        drawnShape(b, b.getAttribute('data-lane')!),
      ),
    })),
  };
}
const expectDrawn = (body: WorkflowBody) =>
  expect(drawnShape(tree(), 'start')).toEqual(modelShape(workflowTreeLanes(body)));

describe('what the tree draws', () => {
  it('draws three levels of lanes as the model gives them, headed and named', async () => {
    await open(THREE());
    expectDrawn(THREE());
    const lanes = [...tree().querySelectorAll('ol')];
    for (const lane of lanes) {
      const heading = document.getElementById(lane.getAttribute('aria-labelledby') ?? '');
      expect(heading?.textContent).toMatch(/Steps|If true|Otherwise/);
    }
    const headings = [...tree().querySelectorAll('h4')].map((h) => h.textContent);
    expect(headings).toEqual([
      'If true of Condition',
      'If true of Condition (2)',
      'Otherwise of Condition (2)',
      'Otherwise of Condition',
    ]);
    expect(part(s(1), 'step-words').textContent).toBe('Waits 1 hour');
    expect(part(s(2), 'step-words').textContent).toBe('No condition yet');
    expect(card(s(2)).querySelector('[data-slot="step-closed"]')?.textContent).toContain(
      'Nothing can follow Condition here',
    );
    // Every place a step may go has its own name; a lane that ends in a split has no end place.
    const names = [...tree().querySelectorAll('[data-slot="add-step"]')].map((b) =>
      b.getAttribute('aria-label'),
    );
    expect(names).toContain('Add step at the start');
    expect(names).toContain('Add step after Wait');
    expect(names).toContain('Add step after Condition, in If true');
    expect(names).toContain('Add step after Condition, in Otherwise');
    expect(names).toContain('Add step after Condition (2), in Otherwise');
    expect(names).toContain('Add step after Wait (4), in Otherwise');
    expect(names).not.toContain('Add step after Condition');
    expect(new Set(names).size).toBe(names.length);
    expect(tree().textContent).not.toContain('workflowEditor');
  });

  it('says what a step does in words, and shows the formula where no words fit', async () => {
    const long = `a_very_long_name > ${'1'.repeat(100)}`;
    await open(
      onButton([
        // biome-ignore lint/suspicious/noThenProperty: `then` is the condition's lane member of the format
        { id: s(1), type: 'condition', when: { formula: 'title = "Big"' }, then: s(2) },
        // biome-ignore lint/suspicious/noThenProperty: `then` is the condition's lane member of the format
        { id: s(2), type: 'condition', when: { formula: long }, then: s(3) },
        {
          id: s(3),
          type: 'notify',
          name: { en: 'Tell them' },
          to: { users: [id(1), id(2), id(3)] },
          title: { en: 'x' },
          next: s(4),
        },
        {
          id: s(4),
          type: 'approval',
          approvers: { roles: [SALES] },
          mode: 'any',
          title: { en: 'x' },
        },
      ]),
    );
    expect(part(s(1), 'step-words').textContent).toBe('If Title is Big');
    const cut = part(s(2), 'step-words').textContent!;
    expect([...cut]).toHaveLength(80);
    expect(cut.startsWith('a_very_long_name > 111')).toBe(true);
    expect(cut.endsWith('…')).toBe(true);
    expect(part(s(3), 'step-open').textContent).toBe('Tell them');
    expect(part(s(3), 'step-words').textContent).toBe('To 3 people');
    expect(part(s(4), 'step-words').textContent).toBe('Asks 1 role');
  });

  it('has words for a comparison the formula language has, and for every type of step', async () => {
    const lookups: StepLookups = {
      recordTypes: [
        {
          id: DEAL,
          name: { en: 'Deal' },
          fields: [
            { id: TITLE, type: 'text', name: { en: 'Title' } },
            {
              id: STAGE,
              type: 'choice',
              name: { en: 'Stage' },
              options: [{ id: 'won', label: { en: 'Won', sv: 'Vunnen' } }],
            },
          ],
        },
      ],
      pages: [],
      fieldKeys: new Map([
        [TITLE, 'title'],
        [STAGE, 'stage'],
      ]),
    };
    const one = { id: s(1) };
    const when = (formula: string): Step => ({ ...one, type: 'condition', when: { formula } });
    const cases: [Step, string][] = [
      [when('title = "Big"'), 'If Title is Big'],
      [when('title <> "Big"'), 'If Title is not Big'],
      [when('title = "19"" rack"'), 'If Title is 19" rack'],
      // An option is named by its id or by its label in any language.
      [when('stage = "won"'), 'If Stage is Won'],
      [when('stage = "Vunnen"'), 'If Stage is Won'],
      // No words: nothing to name, a name that is no field, and what is no formula at all.
      [when('title = ""'), 'title = ""'],
      [when('gone = "Big"'), 'gone = "Big"'],
      [when('title != "Big"'), 'title != "Big"'],
      [when('title == "Big"'), 'title == "Big"'],
      [when("title = 'Big'"), "title = 'Big'"],
      [when('Title = "Big"'), 'Title = "Big"'],
      [when('title = "a" & "b"'), 'title = "a" & "b"'],
      [{ ...one, type: 'createRecord', typeId: DEAL, values: {} }, 'Creates a record of Deal'],
      [
        { ...one, type: 'createRecord', typeId: id(99), values: {} },
        'Creates a record of a removed type',
      ],
      [
        { ...one, type: 'updateRecord', target: { kind: 'trigger' }, values: {} },
        'Changes the record that started it',
      ],
      [
        { ...one, type: 'updateRecord', target: { kind: 'var', name: 'made' }, values: {} },
        'Changes the record made',
      ],
      [
        {
          ...one,
          type: 'updateRecord',
          target: { kind: 'formula', typeId: DEAL, id: { formula: '' } },
          values: {},
        },
        'Changes a record of Deal',
      ],
      [
        { ...one, type: 'email', to: [], subject: { en: 'x' }, body: { en: 'x' } },
        'Nobody is chosen yet',
      ],
      [
        { ...one, type: 'email', to: [{ formula: 'x' }], subject: { en: 'x' }, body: { en: 'x' } },
        'To 1 person',
      ],
      [
        {
          ...one,
          type: 'notify',
          to: { users: [id(1)], userFields: [{ formula: 'owner' }], roles: [SALES] },
          title: { en: 'x' },
        },
        'To 2 people and 1 role',
      ],
      [
        { ...one, type: 'approval', approvers: {}, mode: 'any', title: { en: 'x' } },
        'Nobody is chosen yet',
      ],
      [{ ...one, type: 'wait', hours: 24 }, 'Waits 24 hours'],
      [{ ...one, type: 'wait', until: { formula: 'due' } }, 'Waits until due'],
      [
        { ...one, type: 'callConnector', connectionId: id(5), operation: 'request', input: {} },
        'Calls the operation “request”',
      ],
      [
        { ...one, type: 'ai', instruction: { en: 'x' }, output: { kind: 'number' }, saveAs: 'n' },
        'Asks the AI for a number',
      ],
    ];
    function Words() {
      const { t } = useTranslation('workflowEditor');
      return cases.map(([step, expected]) => (
        <p key={JSON.stringify(step)} data-expected={expected}>
          {stepWords(t, step, onButton([]), lookups)}
        </p>
      ));
    }
    view = mount();
    await view.render(<Words />);
    const lines = [...view.host.querySelectorAll('p')];
    expect(lines).toHaveLength(cases.length);
    expect(lines.map((p) => p.textContent)).toEqual(cases.map(([, expected]) => expected));
  });

  it("puts a step's problems on its card", async () => {
    const source = memorySource({
      workflows: [{ id: ON_DEAL, key: 'w', body: onButton([condition(1)]) }],
    });
    const opened = await openWorkflows({
      source,
      features: EVERY,
      check: async () => ({
        issues: [{ path: `steps.${s(1)}.when`, code: 'missing_ref' }],
        features: [],
      }),
    });
    view = opened.view;
    await press((await openMenu(opened.host, 'w'))('Open'), 'Enter');
    await vi.waitFor(async () => {
      await settle();
      expect(part(s(1), 'step-issues')?.textContent).toBe(
        'Something it names no longer exists, or you may not see it.',
      );
      expect(part(s(1), 'step-issues')?.classList.contains('list-disc')).toBe(true);
    });
  });
});

describe('a step the tree does not reach', () => {
  it('has its problems said under the tree, as a list', async () => {
    const lost = { ...condition(2), when: { formula: '' } } as Step;
    const source = memorySource({
      workflows: [{ id: ON_DEAL, key: 'w', body: onButton([condition(1), lost]) }],
    });
    view = (await openWorkflows({ source, features: EVERY })).view;
    await press((await openMenu(view.host, 'w'))('Open'), 'Enter');
    await vi.waitFor(async () => {
      await settle();
      const tree = document.body.querySelector('[data-slot="workflow-tree"]');
      const said = [...(tree?.querySelectorAll('li') ?? [])].find((li) =>
        li.textContent?.startsWith('Step 2: '),
      );
      expect(said?.parentElement?.classList.contains('list-disc')).toBe(true);
    });
  });
});

describe('adding', () => {
  // In parts: a test that runs into its 5 s is cut off inside an `act`, and React then draws nothing
  // any more for the tests after it in this file.
  it.each([
    [
      'before, between and in the first path',
      ['Add step at the start', 'Add step after Wait', 'Add step after Condition, in If true'],
    ],
    [
      'before an existing step of each path',
      [
        'Add step after Condition (2), in If true',
        'Add step after Condition (2), in Otherwise',
        'Add step after Condition, in Otherwise',
      ],
    ],
  ])('adds %s', async (_name, places) => {
    const { source } = await open(THREE());
    for (const label of places) {
      const before = new Set(draft(source).steps.map((x) => x.id));
      // Numbers move as steps are added; the first button of this name is the place.
      const at = [...tree().querySelectorAll<HTMLElement>('[data-slot="add-step"]')].find(
        (b) => b.getAttribute('aria-label') === label,
      )!;
      await press(at, 'Enter');
      await press(offeredType('wait'), 'Enter');
      await rest();
      const added = draft(source).steps.filter((x) => !before.has(x.id));
      expect(added, label).toHaveLength(1);
      expect(treeIssues(draft(source))).toEqual([]);
      expectDrawn(draft(source));
      expect(drawer(), label).not.toBeNull();
      await closeDrawer();
      expect(focused()).toBe(part(added[0]!.id, 'step-open'));
      expect(status()).toBe('Wait was added.');
    }
  });

  it('adds at the end of each open lane', async () => {
    const { source } = await open(THREE());
    const ends = [...tree().querySelectorAll<HTMLElement>('[data-slot="step-branch"]')].flatMap(
      (b) => {
        const end = b.querySelector<HTMLElement>(':scope > [data-slot="add-step"]');
        return end ? [end] : [];
      },
    );
    expect(ends.length).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < ends.length; i += 1) {
      const branches = [...tree().querySelectorAll('[data-slot="step-branch"]')].filter((b) =>
        b.querySelector(':scope > [data-slot="add-step"]'),
      );
      const before = draft(source).steps.length;
      await press(
        branches[i]!.querySelector<HTMLElement>(':scope > [data-slot="add-step"]'),
        'Enter',
      );
      await press(offeredType('notify'), 'Enter');
      await rest();
      expect(draft(source).steps).toHaveLength(before + 1);
      const last = branches[i]!.querySelector(':scope > ol')!.lastElementChild!;
      expect(last.getAttribute('data-step')).toBe(draft(source).steps.at(-1)!.id);
      await closeDrawer();
    }
    expectDrawn(draft(source));
    expect(treeIssues(draft(source))).toEqual([]);
  });

  it('gives a step of every type, or asks first, for each kind of trigger', async () => {
    const triggers: [string, WorkflowBody['trigger'], boolean][] = [
      ['record', { kind: 'record', typeId: DEAL, on: ['created'] }, false],
      ['deleted', { kind: 'record', typeId: DEAL, on: ['deleted'] }, true],
      [
        'schedule',
        { kind: 'schedule', every: 'day', hour: 8, minute: 0, timeZone: 'Europe/Stockholm' },
        true,
      ],
      ['button', { kind: 'button' }, true],
      ['webhook', { kind: 'webhook', inputs: [] }, true],
    ];
    for (const [name, trigger, noRecord] of triggers) {
      const { source } = await open(flow('T', trigger));
      for (const type of TYPES) {
        const before = draft(source).steps.length;
        // The end of the top lane: the steps that split were taken away again.
        await press(tree().querySelector<HTMLElement>(':scope > [data-slot="add-step"]'), 'Enter');
        await press(offeredType(type), 'Enter');
        await rest();
        const ask = document.body.querySelector<HTMLElement>('[data-slot="add-step-ask"]');
        const asks =
          type === 'createRecord' ||
          type === 'callConnector' ||
          (type === 'updateRecord' && noRecord);
        expect(ask !== null, `${name} ${type}`).toBe(asks);
        if (ask && type === 'callConnector') {
          expect(ask.textContent).toContain('needs a connection');
          expect(ask.querySelector('[type="submit"]')).toBeNull();
          await closeMenu();
          expect(draft(source).steps).toHaveLength(before);
          expect(focused().getAttribute('data-slot')).toBe('add-step');
          continue;
        }
        if (ask) {
          // Without an answer nothing is added, and it says so.
          await click(ask.querySelector('[type="submit"]'));
          expect(ask.textContent).toContain('Choose a record type');
          await setValue(ask.querySelector('select'), DEAL);
          await click(ask.querySelector('[type="submit"]'));
          await rest();
        }
        expect(draft(source).steps, `${name} ${type}`).toHaveLength(before + 1);
        expect(draft(source).steps.at(-1)!.type).toBe(type);
        expect(treeIssues(draft(source))).toEqual([]);
        expect(drawer()).not.toBeNull();
        await closeDrawer();
        // A step that splits closes its lane; the next one goes into a lane of it.
        if (type === 'condition' || type === 'approval') {
          await choose(draft(source).steps.at(-1)!.id, 'remove');
          await click(document.body.querySelector('[data-slot="step-remove-confirm"]'));
          await rest();
        }
      }
      const ai = draft(source).steps.find((x) => x.type === 'ai') as Extract<Step, { type: 'ai' }>;
      expect(ai.saveAs).toBe('answer');
      expect(ai.instruction.en).toBe('Summarise the record in two sentences.');
      view?.unmount();
      view = undefined;
      await settle();
      document.body.innerHTML = '';
    }
  }, 120_000);

  it('gives a second AI step the next name', async () => {
    const { source } = await open(onButton([]));
    await add('Add step at the start', 'ai');
    await closeDrawer();
    await add('Add step at the start', 'ai');
    expect(draft(source).steps.map((x) => (x as { saveAs?: string }).saveAs)).toEqual([
      'answer',
      'answer_2',
    ]);
  });

  it('says so when there is no record type to work with, and when a save is refused', async () => {
    const source = memorySource({
      workflows: [{ id: ON_DEAL, key: 'w', body: onButton([]) }],
    });
    const opened = await openWorkflows({ source, features: EVERY });
    view = opened.view;
    await press((await openMenu(opened.host, 'w'))('Open'), 'Enter');
    source.refuse = Object.assign(new Error('server words'), { code: 'FORBIDDEN' });
    await add('Add step at the start', 'wait');
    expect(drawer()).toBeNull();
    expect(tree().querySelector('[data-slot="workflow-refused"]')?.textContent).toBeTruthy();
    // Once: in the tree, and not above the page too.
    expect(document.body.querySelectorAll('[data-slot="workflow-refused"]')).toHaveLength(1);
    expect(tree().textContent).not.toContain('server words');
    expect(status()).toBe('');
    expectDrawn(draft(source));
  });

  it('leaves the tree again with the next change of the page', async () => {
    const { source } = await open(onButton([]));
    const notes = () => [...document.body.querySelectorAll('[data-slot="workflow-refused"]')];
    const onOff = () => document.body.querySelector('[data-slot="workflow-page"] [role="switch"]');
    source.refuse = Object.assign(new Error('server words'), { code: 'FORBIDDEN' });
    await add('Add step at the start', 'wait');
    expect(notes().map((n) => tree().contains(n))).toEqual([true]);
    await click(onOff());
    await rest();
    expect(notes().map((n) => tree().contains(n))).toEqual([false]);
    source.refuse = null;
    await click(onOff());
    await rest();
    expect(notes()).toEqual([]);
  });

  it('gives the focus back to the place when a step that asked first is refused', async () => {
    const { source } = await open(onButton([]));
    await add('Add step at the start', 'createRecord');
    const ask = document.body.querySelector<HTMLElement>('[data-slot="add-step-ask"]')!;
    await setValue(ask.querySelector('select'), DEAL);
    source.refuse = Object.assign(new Error('server words'), { code: 'FORBIDDEN' });
    await click(ask.querySelector('[type="submit"]'));
    await rest();
    expect(document.body.querySelector('[data-slot="add-step-ask"]')).toBeNull();
    expect(draft(source).steps).toEqual([]);
    expect(focused()).toBe(addButton('Add step at the start'));
  });

  it('stops at the most steps a workflow holds and says why', async () => {
    const many = Array.from({ length: 100 }, (_, i) => wait(i + 1, i < 99 ? i + 2 : undefined));
    const { source } = await open(onButton(many));
    const first = addButton('Add step at the start');
    expect(first.getAttribute('aria-disabled')).toBe('true');
    expect(document.getElementById(first.getAttribute('aria-describedby')!)?.textContent).toBe(
      'A workflow can hold no more steps.',
    );
    await press(first, 'Enter');
    expect(items()).toEqual([]);
    expect(status()).toBe('A workflow can hold no more steps.');
    expect(source.calls).toEqual([]);
  }, 30_000);
});

describe('refusals', () => {
  it('has a text for every reason the model gives, in words of their own', () => {
    // A new reason of the model fails the type check here until it is listed and worded.
    const reasons: Record<WorkflowTreeRefusal, true> = {
      not_a_tree: true,
      unknown_step: true,
      unknown_lane: true,
      bad_position: true,
      lane_closed: true,
      too_many_steps: true,
      duplicate_step: true,
      invalid_step: true,
      name_taken: true,
      unknown_name: true,
      name_in_use: true,
      at_edge: true,
      branch_last: true,
    };
    const texts = (catalog.workflowEditor as { tree: { refused: Record<string, string> } }).tree
      .refused;
    expect(Object.keys(texts).sort()).toEqual(Object.keys(reasons).sort());
    expect(new Set(Object.values(texts)).size).toBe(Object.keys(reasons).length);
  });
});

describe('moving and removing', () => {
  it('moves within a lane and keeps the focus on the card', async () => {
    const { source } = await open(THREE());
    await choose(s(5), 'down');
    expect(treeIssues(draft(source))).toEqual([]);
    expectDrawn(draft(source));
    expect(workflowTreeLanes(draft(source)).cards[1]!.lanes[1]!.cards.map((c) => c.id)).toEqual([
      s(6),
      s(5),
    ]);
    expect(focused()).toBe(part(s(5), 'step-open'));
    expect(status()).toBe('Wait (3) was moved down.');
    await choose(s(5), 'up');
    expectDrawn(draft(source));
    expect(focused()).toBe(part(s(5), 'step-open'));
  });

  it('keeps a refused move or removal reachable and says why', async () => {
    const { source } = await open(
      onButton([
        wait(1, 2),
        { id: s(2), type: 'createRecord', typeId: DEAL, values: {}, saveAs: 'made', next: s(3) },
        {
          id: s(3),
          type: 'updateRecord',
          name: { en: 'Fill it in' },
          target: { kind: 'var', name: 'made' },
          values: { [TITLE]: { formula: '"x"' } },
          next: s(4),
        },
        condition(4),
      ]),
    );
    // At the edge.
    await menu(s(1));
    expect(action('up').getAttribute('aria-disabled')).toBe('true');
    expect(reason(action('up'))).toBe('There is no step there to change places with.');
    await press(action('up'), 'Enter');
    expect(action('up')).not.toBeNull();
    expect(status()).toBe('There is no step there to change places with.');
    await closeMenu();
    // A step that splits stays last.
    await menu(s(3));
    expect(reason(action('down'))).toBe('A step that splits into paths stays last.');
    // The step below uses what the one above saves.
    expect(reason(action('up'))).toBe(
      'It cannot be done: what this would take away is used by Fill it in.',
    );
    await closeMenu();
    await menu(s(2));
    expect(reason(action('remove'))).toBe(
      'It cannot be done: what this would take away is used by Fill it in.',
    );
    await press(action('remove'), 'Enter');
    expect(document.body.querySelector('[data-slot="step-remove"]')).toBeNull();
    expect(source.calls).toEqual([]);
  });

  it('names how many steps go with a condition and removes them all', async () => {
    const { source } = await open(THREE());
    await choose(s(2), 'remove');
    const ask = () => document.body.querySelector<HTMLElement>('[data-slot="step-remove"]');
    expect(ask()?.textContent).toContain('5 steps are removed');
    await closeMenu();
    expect(source.calls).toEqual([]);
    expect(focused()).toBe(part(s(2), 'step-open'));
    await choose(s(2), 'remove');
    await click(document.body.querySelector('[data-slot="step-remove-confirm"]'));
    await rest();
    expect(draft(source).steps.map((x) => x.id)).toEqual([s(1)]);
    expectDrawn(draft(source));
    expect(focused()).toBe(part(s(1), 'step-open'));
    expect(status()).toBe('Condition was removed; 5 steps are gone.');
    // The last one: the focus goes to the heading of the steps.
    await choose(s(1), 'remove');
    await click(document.body.querySelector('[data-slot="step-remove-confirm"]'));
    await rest();
    expect(draft(source).steps).toEqual([]);
    expect(focused().tagName).toBe('H3');
    expect(tree().textContent).toContain('cannot be published');
  });

  it('leaves the card and the focus where they are when a removal is refused', async () => {
    const { source } = await open(THREE());
    source.refuse = Object.assign(new Error('server words'), { code: 'FORBIDDEN' });
    await choose(s(5), 'remove');
    await click(document.body.querySelector('[data-slot="step-remove-confirm"]'));
    await rest();
    expect(focused()).toBe(part(s(5), 'step-open'));
    expect(status()).toBe('');
    expect(tree().querySelector('[data-slot="workflow-refused"]')).not.toBeNull();
    expectDrawn(THREE());
  });

  it('puts the focus on the split step when the first card of its path goes', async () => {
    const { source } = await open(THREE());
    await choose(s(5), 'remove');
    await click(document.body.querySelector('[data-slot="step-remove-confirm"]'));
    await rest();
    expectDrawn(draft(source));
    expect(focused()).toBe(part(s(2), 'step-open'));
  });
});

describe('the drawer of a step', () => {
  it('saves nothing new when untouched, and writes or takes away the name', async () => {
    const body = onButton([{ ...wait(1), name: { en: 'Pause' } }]);
    const { source } = await open(body);
    const save = () => drawer()!.querySelector<HTMLElement>('[data-slot="drawer-save"]');
    const box = () =>
      drawer()!.querySelector<HTMLInputElement>('[data-slot="localized-row"] input');
    await press(part(s(1), 'step-open'), 'Enter');
    await rest();
    expect(drawer()!.textContent).toContain('How long it waits');
    await click(save());
    await rest();
    expect(draft(source)).toEqual(body);
    expect(focused()).toBe(part(s(1), 'step-open'));
    await press(part(s(1), 'step-open'), 'Enter');
    await rest();
    await setValue(box(), 'Rest a while');
    await click(save());
    await rest();
    expect(draft(source).steps[0]).toEqual({ ...wait(1), name: { en: 'Rest a while' } });
    await choose(s(1), 'edit');
    await setValue(box(), '');
    await click(save());
    await rest();
    expect(draft(source).steps[0]).toEqual(wait(1));
    expect(focused()).toBe(part(s(1), 'step-open'));
    expect(part(s(1), 'step-open').textContent).toBe('Wait');
  });

  const save = () => drawer()!.querySelector<HTMLElement>('[data-slot="drawer-save"]');
  const box = () => drawer()!.querySelector<HTMLInputElement>('[data-slot="localized-row"] input');
  /** Somebody else's change: the next save is refused and the draft is loaded again. */
  async function changedBy(source: Source, body: WorkflowBody) {
    await source.apply(await source.load(), [{ op: 'update', id: ON_DEAL, body }]);
    source.refuse = Object.assign(new Error('server words'), {
      code: 'CONFLICT',
      data: { reason: 'draft_rev' },
    });
    await click(save());
    await rest();
    source.refuse = null;
  }

  it('keeps the place somebody else gave the step meanwhile', async () => {
    const { source } = await open(onButton([wait(1, 2), wait(2)]));
    await press(part(s(1), 'step-open'), 'Enter');
    await rest();
    await setValue(box(), 'Pause');
    await changedBy(source, onButton([wait(1, 3), wait(3, 2), wait(2)]));
    expect(drawer()).not.toBeNull();
    expect(box()?.value).toBe('Pause');
    await click(save());
    await rest();
    expect(drawer()).toBeNull();
    expect(draft(source)).toEqual(
      onButton([{ ...wait(1, 3), name: { en: 'Pause' } }, wait(3, 2), wait(2)]),
    );
    expect(treeIssues(draft(source))).toEqual([]);
  });

  it.each([true, false])(
    'takes the setting of an older email step that somebody else set meanwhile: %s',
    async (chosen) => {
      const older: Step = {
        id: s(1),
        type: 'email',
        to: [{ formula: 'title' }],
        subject: { en: 'S' },
        body: { en: 'B' },
      };
      const { source } = await open(onButton([older]));
      await press(part(s(1), 'step-open'), 'Enter');
      await rest();
      const sends = () => drawer()!.querySelector('[role="switch"]')?.getAttribute('aria-checked');
      expect(sends()).toBe('true');
      await setValue(box(), 'Thanks');
      await changedBy(source, onButton([{ ...older, sendToUnconfirmed: chosen } as Step]));
      expect(sends()).toBe(String(chosen));
      await click(save());
      await rest();
      expect(draft(source).steps).toEqual([
        { ...older, name: { en: 'Thanks' }, sendToUnconfirmed: chosen },
      ]);
    },
  );

  it('closes, says so and keeps the focus in the tree when somebody else removed the step', async () => {
    const { source } = await open(onButton([wait(1, 2), wait(2)]));
    await press(part(s(2), 'step-open'), 'Enter');
    await rest();
    await setValue(box(), 'Pause');
    await changedBy(source, onButton([wait(1)]));
    expect(drawer()).toBeNull();
    expect(status()).toBe('This step is not there any more.');
    expect(focused().tagName).toBe('H3');
    expectDrawn(onButton([wait(1)]));
  });

  it('says at the name what a name needs, and takes blanks for no name', async () => {
    const { source } = await open(onButton([wait(1)]));
    await press(part(s(1), 'step-open'), 'Enter');
    await rest();
    const words = 'Give it a name in English of at most 200 characters.';
    expect(drawer()!.textContent).not.toContain(words);
    await setValue(box(), 'x'.repeat(201));
    expect(drawer()!.textContent).toContain(words);
    expect(save()!.getAttribute('aria-disabled')).toBe('true');
    await click(save());
    expect(source.calls).toEqual([]);
    await setValue(box(), '   ');
    expect(drawer()!.textContent).not.toContain(words);
    await click(save());
    await rest();
    expect(draft(source)).toEqual(onButton([wait(1)]));
    expect(part(s(1), 'step-open').textContent).toBe('Wait');
  });
});

describe('a function that is off', () => {
  it('offers only the step types whose function is on', async () => {
    await open(onButton([]), { features: ['core', 'builder', 'workflows.core'] });
    await press(addButton('Add step at the start'), 'Enter');
    expect(items().map((i) => i.getAttribute('data-type'))).toEqual([
      'condition',
      'createRecord',
      'updateRecord',
      'email',
      'notify',
      'wait',
    ]);
  });

  it('shows and marks a stored step whose function is off, and locks the tree', async () => {
    const body = onButton([
      wait(1, 2),
      { id: s(2), type: 'approval', approvers: {}, mode: 'any', title: { en: 'x' } },
    ]);
    const { source } = await open(body, {
      features: ['core', 'builder', 'workflows.core'],
      off: ['workflows.approvals'],
    });
    await vi.waitFor(async () => {
      await settle();
      expect(part(s(2), 'step-off')?.textContent).toBe('Switched off');
      // The lock comes with the answer of the check.
      expect(tree().querySelector('[data-slot="add-step"]')?.getAttribute('aria-disabled')).toBe(
        'true',
      );
    });
    expect(part(s(1), 'step-off')).toBeNull();
    const first = addButton('Add step at the start');
    expect(first.getAttribute('aria-disabled')).toBe('true');
    expect(document.getElementById(first.getAttribute('aria-describedby')!)?.textContent).toContain(
      'Switched off for this workspace',
    );
    await press(first, 'Enter');
    expect(items()).toEqual([]);
    await menu(s(1));
    for (const name of ['edit', 'up', 'down', 'remove']) {
      expect(action(name).getAttribute('aria-disabled')).toBe('true');
    }
    await closeMenu();
    await press(part(s(1), 'step-open'), 'Enter');
    expect(drawer()).toBeNull();
    expect(source.calls).toEqual([]);
  });
});

describe('a lock that comes while something is open', () => {
  /** Opens a workflow whose approval turns out to be switched off once the check has answered. */
  async function lockedLater() {
    const { source } = await open(
      onButton([
        wait(1, 2),
        { id: s(2), type: 'approval', approvers: {}, mode: 'any', title: { en: 'x' } },
      ]),
      { off: ['workflows.approvals'] },
    );
    const locks = () =>
      vi.waitFor(async () => {
        await settle();
        expect(part(s(1), 'step-open').getAttribute('aria-disabled')).toBe('true');
      });
    return { source, locks };
  }
  const WHY = 'Nothing in this workflow can be saved until';

  it('says why nothing is removed', async () => {
    const { source, locks } = await lockedLater();
    await choose(s(1), 'remove');
    const confirm = document.body.querySelector('[data-slot="step-remove-confirm"]');
    expect(confirm).not.toBeNull();
    await locks();
    await click(confirm);
    await rest();
    expect(status()).toContain(WHY);
    expect(focused()).toBe(part(s(1), 'step-open'));
    expect(source.calls).toEqual([]);
  });

  it('says why nothing is added or moved', async () => {
    const { source, locks } = await lockedLater();
    await add('Add step at the start', 'createRecord');
    const ask = document.body.querySelector<HTMLElement>('[data-slot="add-step-ask"]')!;
    await setValue(ask.querySelector('select'), DEAL);
    await locks();
    await click(ask.querySelector('[type="submit"]'));
    await rest();
    expect(status()).toContain(WHY);
    expect(focused()).toBe(addButton('Add step at the start'));
    expect(source.calls).toEqual([]);
  });
});

describe('by keyboard', () => {
  it('builds a condition with a step in each path, moves and removes', async () => {
    const { source } = await open(onButton([]));
    const newest = () => draft(source).steps.at(-1)!.id;
    const onCard = (step: string) => expect(focused()).toBe(part(step, 'step-open'));

    await add('Add step at the start', 'condition');
    const split = newest();
    expect(drawer()).not.toBeNull();
    await closeMenu();
    onCard(split);
    expect(status()).toBe('Condition was added.');

    await add('Add step after Condition, in If true', 'wait');
    const yes = newest();
    await closeMenu();
    onCard(yes);
    await add('Add step after Condition, in Otherwise', 'wait');
    const no = newest();
    await closeMenu();
    onCard(no);
    await add('Add step after Wait (2), in Otherwise', 'notify');
    const tell = newest();
    await closeMenu();
    onCard(tell);

    await choose(tell, 'up');
    onCard(tell);
    expect(status()).toBe('Notify was moved up.');

    await choose(tell, 'remove');
    await press(
      document.body.querySelector<HTMLElement>('[data-slot="step-remove-confirm"]'),
      'Enter',
    );
    await rest();
    onCard(split);
    expect(status()).toBe('Notify was removed.');
    expect(draft(source).steps.map((x) => x.id)).toEqual([split, yes, no]);
    expectDrawn(draft(source));
    expect(treeIssues(draft(source))).toEqual([]);
  });
});

describe('200 clicks on what the screen offers', () => {
  it('keeps the draft a tree and shows that draft, after each', async () => {
    let seed = 41;
    const random = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    const { source } = await open(THREE());
    const top = () => [...document.body.querySelectorAll<HTMLElement>('[role="dialog"]')].at(-1);
    const offered = (): HTMLElement[] => {
      if (items().length > 0) return items();
      const box = top();
      if (box) return [...box.querySelectorAll<HTMLElement>('button, select')];
      return [...tree().querySelectorAll<HTMLElement>('button')];
    };
    const done: Record<string, number> = {};
    let saves = 0;
    for (let n = 0; n < 200; n += 1) {
      const all = offered();
      expect(all.length, `click ${n}`).toBeGreaterThan(0);
      const el = all[random(all.length)]!;
      if (el instanceof HTMLSelectElement) {
        const options = [...el.options].map((o) => o.value);
        await setValue(el, options[random(options.length)]!);
      } else if (el.getAttribute('aria-haspopup') === 'menu' || el.role === 'menuitem') {
        await press(el, 'Enter');
      } else {
        await act(async () => {
          el.focus();
          el.click();
        });
      }
      await settle(5);
      const kind = el.getAttribute('data-action') ?? el.getAttribute('data-slot') ?? 'other';
      done[kind] = (done[kind] ?? 0) + 1;
      expect(treeIssues(draft(source)), `click ${n}`).toEqual([]);
      expectDrawn(draft(source));
      saves = source.calls.length;
    }
    // The walk did change the tree, in more than one way.
    expect(saves).toBeGreaterThan(15);
    expect(done.remove ?? 0).toBeGreaterThan(0);
    expect(done['add-step'] ?? 0).toBeGreaterThan(0);
  }, 120_000);
});

/** Classes and styles that would not mirror in a language written from right to left. */
const PHYSICAL =
  /(^|\s|:)-?(ml|mr|pl|pr|left|right|border-l|border-r|rounded-l|rounded-r|text-(left|right))(-|\s|$)/;

describe('on a phone and from right to left', () => {
  it('has targets of 40 px, indents three levels only, and uses start and end alone', async () => {
    setWidth(390);
    await open(
      onButton([condition(1, 2), condition(2, 3), condition(3, 4), condition(4, 5), wait(5)]),
    );
    for (const target of tree().querySelectorAll<HTMLElement>('button')) {
      expect(Number.parseInt(target.style.minHeight, 10), target.outerHTML).toBeGreaterThanOrEqual(
        40,
      );
    }
    await menu(s(5));
    for (const item of items()) expect(item.style.minHeight).toBe('40px');
    await closeMenu();
    const branches = [...tree().querySelectorAll<HTMLElement>('[data-slot="step-branch"]')];
    const indented = branches
      .filter((b) => b.style.paddingInlineStart !== '')
      .map((b) => b.getAttribute('data-level'));
    // Levels 2 and 3 are set in; from the fourth on the indentation stays.
    expect([...new Set(indented)]).toEqual(['2', '3']);
    expect(branches.map((b) => b.getAttribute('data-level'))).toContain('5');
    for (const el of tree().querySelectorAll<HTMLElement>('*')) {
      expect(el.getAttribute('class') ?? '').not.toMatch(PHYSICAL);
      expect(el.getAttribute('style') ?? '').not.toMatch(
        /(^|[\s;-])(left|right)\s*:|-(left|right)/,
      );
      expect(el.style.width).toBe('');
    }
  });
});
