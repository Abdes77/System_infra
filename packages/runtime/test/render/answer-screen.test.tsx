// `<AnswerScreen>` with the real blocks and an API stand-in that notes every call: a screen of the
// assistant is drawn as a page is, reads with the viewer's rights, and nothing in it acts, also for
// a person who may do everything and whatever is smuggled into the document.
import { readFileSync } from 'node:fs';
import type { ScreenDoc } from '@erp/api-contract/screen';
import {
  type AnyBlockDefinition,
  type BlockProps,
  type BlockRegistry,
  createRegistry,
  loadBlock,
  registerStandardBlocks,
  useAction,
  useAsk,
  useCsv,
  useEmailTemplates,
  useModuleRows,
  useOutputs,
  usePrint,
  useRecordOpener,
  useRecordTypes,
  useReports,
  useTimeline,
} from '@erp/blocks';
import type { BlockNode, ResolvedConfig, ResolvedRecordType } from '@erp/config';
import { newId } from '@erp/db/id';
import type { RecordRow } from '@erp/records/model';
import { act, type ReactNode, Suspense, useState } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AnswerScreen, openablePages, type RuntimeApi } from '../../src/index.ts';
import { meOf } from '../data/helpers.tsx';
import { click, config, i18n, type MountedApp, mountApp, nav, page, settle } from './helpers.tsx';

const fixture = JSON.parse(
  readFileSync('packages/server/test/assistant/fixtures/screens/every-block.json', 'utf8'),
) as { recordTypes: ResolvedRecordType[]; screens: ScreenDoc[] };
const JOB = fixture.recordTypes.find((t) => t.key === 'job') as ResolvedRecordType;
const field = (key: string) => {
  const found = JOB.fields.find((f) => f.key === key);
  if (!found) throw new Error(`no field ${key}`);
  return found;
};
const OPEN = field('state').options?.[0]?.id as string;
const RECORD = '01a2a0eb-d988-7487-a30c-f8ad4a428266';

// ---------- the API stand-in ----------

const FEATURES = [
  'core',
  'calendar.view',
  'records.csv',
  'records.pdf',
  'records.comments',
  'print.templates',
  'print.emails',
  'reports.export',
  'ai.chat',
];
/** The procedures that only read. Everything else the stand-in answers is an act. */
const READS = new Set([
  'me.get',
  'records.list',
  'records.get',
  'records.totals',
  'records.labels',
  'records.exportCsv',
  'people.list',
  'org.unitsList',
]);

function jobRow(): RecordRow {
  const now = Date.now();
  return {
    id: RECORD,
    typeId: JOB.id,
    ownerId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    createdBy: 'u1',
    updatedAt: '2026-01-01T00:00:00.000Z',
    updatedBy: 'u1',
    version: 3,
    values: {
      [field('title').id]: 'Fix the brake',
      [field('hours').id]: 2,
      [field('state').id]: OPEN,
      [field('due').id]: new Date(now).toISOString().slice(0, 10),
      [field('starts_at').id]: new Date(now).toISOString(),
      [field('ends_at').id]: new Date(now + 60_000).toISOString(),
    },
  };
}

interface StandIn {
  features?: string[];
  /** More values of the one job. */
  values?: Record<string, unknown>;
}
/** The one unit of the workspace. */
const HARBOUR = {
  id: '01a2a0eb-d988-7499-a30c-f8ad4a428266',
  parentId: null,
  kind: 'branch',
  code: null,
  name: { en: 'Harbour' },
  archived: false,
  version: 1,
};

function standIn({ features = FEATURES, values = {} }: StandIn = {}) {
  const calls: string[] = [];
  const row = jobRow();
  Object.assign(row.values, values);
  const answer =
    <T,>(name: string, value: T) =>
    async () => {
      calls.push(name);
      return value;
    };
  const api = {
    me: { get: answer('me.get', { ...meOf(), features }) },
    records: {
      list: answer('records.list', { rows: [row], nextCursor: 'more' }),
      get: answer('records.get', row),
      totals: answer('records.totals', {
        groups: [{ key: null, values: [1, [{ currency: 'EUR', amount: 1250 }], 1, 1] }],
        truncated: false,
      }),
      labels: answer('records.labels', {}),
      exportCsv: answer('records.exportCsv', { csv: 'title\n', rows: 1, truncated: false }),
      importCsv: answer('records.importCsv', { errors: [] }),
      create: answer('records.create', row),
      update: answer('records.update', row),
      remove: answer('records.remove', { id: RECORD }),
    },
    people: { list: answer('people.list', { people: [] }) },
    org: { unitsList: answer('org.unitsList', { units: [HARBOUR] }) },
    workflows: { start: answer('workflows.start', {}) },
    comments: {
      list: answer('comments.list', { entries: [], nextCursor: null }),
      create: answer('comments.create', { entry: { id: 'c1' } }),
      edit: answer('comments.edit', { entry: { id: 'c1' } }),
      remove: answer('comments.remove', { ok: true }),
    },
    print: {
      templates: answer('print.templates', { templates: [] }),
      render: answer('print.render', { outputId: 'o1' }),
      outputGet: answer('print.outputGet', null),
      emailPreview: answer('print.emailPreview', null),
    },
    reports: { export: answer('reports.export', { outputId: 'o1' }) },
    ai: { ask: answer('ai.ask', { answer: '', stopped: 'done' }) },
    call: answer('call', { rows: [], nextCursor: null, hidden: [] }),
  } as unknown as RuntimeApi;
  return { api, calls, acts: () => calls.filter((name) => !READS.has(name)) };
}

// ---------- registries ----------

function standard(): BlockRegistry {
  const registry = createRegistry();
  registerStandardBlocks(registry);
  return registry;
}
/** The standard blocks with these definitions instead of the ones of their type, or beside them. */
function standardWith(...own: AnyBlockDefinition[]): BlockRegistry {
  const registry = createRegistry();
  const taken = new Set(own.map((def) => def.type));
  for (const def of [
    ...own,
    ...standard()
      .list()
      .filter((d) => !taken.has(d.type)),
  ]) {
    registry.register(def);
  }
  return registry;
}
const anything = z.object({});
/** A block of this type that draws `Draw`. */
const own = (type: string, Draw: (props: BlockProps<object>) => ReactNode): AnyBlockDefinition =>
  ({
    type,
    version: 1,
    feature: 'core',
    settings: anything,
    migrate: (s: unknown) => anything.parse(s),
    component: async () => ({ default: Draw }),
  }) as unknown as AnyBlockDefinition;

// ---------- screens ----------

const node = (
  type: string,
  settings: Record<string, unknown>,
  more: Partial<BlockNode> = {},
): BlockNode => ({
  id: newId(),
  type,
  v: 1,
  settings: settings as BlockNode['settings'],
  ...more,
});
const say = (words: string) => node('text', { text: { en: words } });
const screenOf = (root: BlockNode, title = 'A screen'): ScreenDoc => ({ format: 1, title, root });
const tabsOf = (labels: Record<string, string>[], parts: BlockNode[]): BlockNode => {
  const id = newId();
  return {
    ...node('tabs', {
      tabs: labels.map((label, i) => ({ id: `tab${i + 1}`, label })),
      variable: `t${id.replaceAll('-', '')}`,
    }),
    id,
    slots: Object.fromEntries(parts.map((part, i) => [`tab${i + 1}`, [part]])),
  };
};
/** The screen of the fixture whose one block is of this type, with settings changed. */
function sample(type: string, change: Record<string, unknown> = {}): ScreenDoc {
  const found = fixture.screens.find((s) => s.root.type === type);
  if (!found) throw new Error(`no screen of type ${type}`);
  const root = { ...found.root, settings: { ...found.root.settings, ...change } };
  return { ...found, root: root as BlockNode };
}
/** The four blocks a person acts in, with every way to act switched on. */
const ACTING: Record<string, Record<string, unknown>> = {
  list: { userFilter: true },
  board: {},
  calendar: { view: 'month', allowMove: true },
  detail: { showPdf: true },
};

const drawer = { do: 'openDrawer', pageId: 'home' } as const;
/** What a page binds to the events of these blocks: a control that leads nowhere is not drawn. */
const BOUND: Record<string, NonNullable<BlockNode['on']>> = {
  list: { rowClick: drawer, create: drawer },
  board: { cardClick: drawer },
  calendar: { open: drawer, create: drawer },
  detail: { edit: drawer },
};

/** An action that saves, as a hostile document may bind it to an event. */
const WRITE = { do: 'updateRecord', typeId: JOB.id, id: { value: RECORD }, values: {} };

// ---------- drawing ----------

const HOME = '/p/home';
const cfg = (more: Partial<ResolvedConfig> = {}): ResolvedConfig => ({
  ...config([page('home', 'Home', say('Home'))], [nav('n1', 'Home', 'home')]),
  recordTypes: fixture.recordTypes,
  ...more,
});

const { elementsFromPoint } = document;
let app: MountedApp | undefined;
let stand: ReturnType<typeof standIn>;

async function draw(
  screens: ScreenDoc | ScreenDoc[],
  options: { registry?: BlockRegistry; config?: ResolvedConfig } = {},
): Promise<HTMLElement> {
  app = await mountApp(options.config ?? cfg(), HOME, {
    api: stand.api,
    registry: options.registry ?? standard(),
    children: (
      <Suspense fallback={<p>loading</p>}>
        {[screens].flat().map((screen, i) => (
          <div key={`${i}`} data-testid={`screen-${i}`}>
            <AnswerScreen screen={screen} />
          </div>
        ))}
      </Suspense>
    ),
  });
  await settle();
  return app.host;
}
/** The same tree on an ordinary page of the app: what it does without the walls of a screen. */
async function drawPage(root: BlockNode, registry = standard()): Promise<HTMLElement> {
  app = await mountApp({ ...cfg(), pages: [page('home', 'Home', root)] }, HOME, {
    api: stand.api,
    registry,
  });
  await settle();
  return app.host;
}
const all = (host: Element, sel: string) => [...host.querySelectorAll<HTMLElement>(sel)];
const words = (host: Element, sel: string) => all(host, sel).map((el) => el.textContent);
const placeholders = (host: Element) =>
  all(host, '[data-slot="block-placeholder"]').map((el) => el.dataset.reason);

async function press(el: Element, code: string, key = code): Promise<void> {
  await act(async () => {
    el.dispatchEvent(new KeyboardEvent('keydown', { code, key, bubbles: true, cancelable: true }));
  });
}
/**
 * Gives the drawn blocks a geometry, which the test's document has none of: the columns of a board
 * stand 400 pixels apart, the days of a calendar in rows of seven, 100 pixels apart.
 */
function layOut(): void {
  const days = () => [...document.querySelectorAll('td[data-day]')];
  const placeOf = (el: Element): DOMRect => {
    const column = el.closest('[data-column-id]');
    if (column) {
      const at = [...(column.parentElement?.children ?? [])].indexOf(column);
      return new DOMRect(at * 400, 0, 380, 500);
    }
    const day = el.closest('td[data-day]');
    if (!day) return new DOMRect(0, 0, 2000, 2000);
    const at = days().indexOf(day);
    return new DOMRect((at % 7) * 100, Math.floor(at / 7) * 100, 100, 100);
  };
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return placeOf(this);
  });
  document.elementsFromPoint = (x, y) =>
    days().filter((day) => {
      const r = placeOf(day);
      return x >= r.left && x < r.right && y >= r.top && y < r.bottom;
    });
}
/** Takes hold of an element with the pointer and drops it on the place beside it. */
async function drag(el: Element): Promise<void> {
  const from = el.getBoundingClientRect();
  const step = el.closest('[data-column-id]') ? 400 : from.left >= 300 ? -100 : 100;
  const y = from.top + 50;
  for (const kind of ['pointer', 'mouse']) {
    const fire = async (target: EventTarget, name: string, x: number) => {
      const init = { clientX: x, clientY: y, button: 0, bubbles: true, cancelable: true };
      const event = new MouseEvent(`${kind}${name}`, init);
      Object.defineProperty(event, 'isPrimary', { value: true });
      await act(async () => void target.dispatchEvent(event));
    };
    const x = from.left + 50;
    await fire(el, 'down', x);
    await fire(document, 'move', x + 10);
    await fire(document, 'move', x + step);
    await fire(document, 'up', x + step);
  }
}

const TARGETS =
  'button, [role="button"], [role="menuitem"], tbody tr, [role="gridcell"], th, input, select';
/** What is used first: what a press opened, before something else closes it; then the entries. */
const FIRST = [
  '[role="dialog"] input',
  '[role="dialog"] [type="submit"]',
  '[data-slot="calendar-menu-move"]',
  '[role="menuitem"]',
  '[data-slot="calendar-entry"]',
];
/** Every button, card, row and day: dragged, pressed by keyboard and clicked; dates are filled in. */
async function useEverything(): Promise<number> {
  const seen = new Set<Element>();
  const next = () => {
    const left = all(document.body, TARGETS).filter((el) => !seen.has(el));
    return FIRST.map((sel) => left.find((el) => el.matches(sel))).find(Boolean) ?? left[0];
  };
  for (let el = next(); el && seen.size < 400; el = next()) {
    seen.add(el);
    await drag(el);
    for (const [code, key] of [
      ['Space', ' '],
      ['ArrowRight', 'ArrowRight'],
      ['Space', ' '],
      ['Enter', 'Enter'],
    ] as const) {
      await press(el, code, key);
    }
    if (el instanceof HTMLInputElement && el.type.startsWith('date')) {
      await setValue(el, el.type === 'date' ? '2030-02-12' : '2030-02-12T08:30');
    } else await act(async () => el.click());
  }
  await settle();
  return seen.size;
}
/** Sets a form control the way a person does, so React sees the change. */
async function setValue(el: HTMLInputElement, value: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const NO_ACTIVE = 'a, img, script, style, iframe, object, svg image';
const HOSTILE = [
  '[x](https://a.test)',
  '![x](https://a.test/p.png)',
  '<img src=x onerror=alert(1)>',
  '[x](javascript:alert1)',
  '**[a *b* `c`](https://a.test)**',
  '*[x](https://a.test)*',
  'https://a.test/bare',
  '<script>alert(1)</script><style>*{}</style><a href="https://a.test">x</a>',
];

beforeAll(async () => {
  await import('../../src/render/AnswerScreen.tsx');
  // Loaded when something first uses one, which takes the machine's time.
  await import('../../src/data/timeline/writes.ts');
  await import('../../src/data/print/access.ts');
  await Promise.all(standard().list().map(loadBlock));
}, 60_000);
beforeEach(() => {
  stand = standIn();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  URL.createObjectURL = () => 'blob:x';
  URL.revokeObjectURL = () => {};
  // The download link of an export would leave the test's page.
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});
afterEach(async () => {
  await app?.unmount();
  app = undefined;
  vi.restoreAllMocks();
  document.elementsFromPoint = elementsFromPoint;
  window.history.replaceState(null, '', '/');
});

describe('AnswerScreen', () => {
  it.each(fixture.screens.map((s) => [s.root.type, s] as const))(
    'draws a %s with its title, without a placeholder, by read calls only',
    async (type, screen) => {
      const host = await draw(screen);
      expect(words(host, 'h1')).toEqual([screen.title]);
      expect(all(host, `[data-slot="${type}-block"]`)).toHaveLength(1);
      expect(placeholders(host)).toEqual([]);
      expect(all(host, '[data-slot="block-loading"]')).toEqual([]);
      expect(stand.acts()).toEqual([]);
      if (type !== 'text' && type !== 'tabs') {
        expect(stand.calls.some((name) => name.startsWith('records.'))).toBe(true);
      }
    },
  );

  it('draws a list of version 1 as one of version 2, migrated once and here', async () => {
    const list = standard().get('list') as AnyBlockDefinition;
    const migrate = vi.fn(list.migrate);
    const registry = standardWith({ ...list, migrate });
    const { root } = sample('list');
    expect(root.v).toBe(list.version);
    const drawn: string[] = [];
    const asked: string[][] = [];
    for (const v of [list.version, 1]) {
      expect(migrate).not.toHaveBeenCalled();
      stand = standIn();
      const host = await draw(screenOf({ ...root, v }), { registry });
      expect(placeholders(host)).toEqual([]);
      drawn.push(all(host, '[data-slot="list-block"]')[0]?.textContent ?? '');
      // The calls of one moment are answered in any order.
      asked.push(stand.calls.toSorted());
      await app?.unmount();
    }
    app = undefined;
    expect(migrate.mock.calls).toEqual([[root.settings, 1]]);
    expect(drawn[0]).toContain('Fix the brake');
    expect(drawn[1]).toBe(drawn[0]);
    expect(asked[1]).toEqual(asked[0]);
  });

  it('offers no way to change a record to a person who may do all of it on a page', async () => {
    const offers = (host: Element) => ({
      buttons: words(host, 'button').filter((w) =>
        /New job|New record|Import|Edit|PDF/.test(w ?? ''),
      ),
      movable: all(host, '[data-draggable]').length,
    });
    const onPage: Record<string, ReturnType<typeof offers>> = {};
    const onScreen: Record<string, ReturnType<typeof offers>> = {};
    for (const [type, change] of Object.entries(ACTING)) {
      const { root } = sample(type, change);
      onPage[type] = offers(await drawPage({ ...root, ...(BOUND[type] && { on: BOUND[type] }) }));
      await app?.unmount();
      onScreen[type] = offers(await draw(sample(type, change)));
      await app?.unmount();
    }
    app = undefined;
    expect(onPage).toMatchObject({
      list: { buttons: ['Import', 'New job'] },
      board: { movable: 1 },
    });
    expect(onPage.calendar?.movable).toBeGreaterThan(0);
    expect(onPage.calendar?.buttons).toHaveLength(1);
    expect(onPage.detail?.buttons).toHaveLength(2);
    const nothing = { buttons: [], movable: 0 };
    expect(onScreen).toEqual({
      list: nothing,
      board: nothing,
      calendar: nothing,
      detail: nothing,
    });
  });

  it.each(Object.entries(ACTING))(
    'sends no change when everything in a %s is pressed, moved by keyboard and dragged',
    async (type, change) => {
      layOut();
      const { root, ...rest } = sample(type, change);
      // A board and a calendar save on their own; a list and a detail only through their events.
      const on = (
        type === 'list'
          ? { rowClick: WRITE, create: WRITE }
          : type === 'detail'
            ? { edit: WRITE }
            : {}
      ) as NonNullable<BlockNode['on']>;
      await draw({ ...rest, root: { ...root, on } });
      await useEverything();
      expect(stand.acts()).toEqual([]);
      expect(app?.navigate).not.toHaveBeenCalled();
      expect(placeholders(document.body)).toEqual([]);
      await app?.unmount();
      // The same hands on the same block of a page do change records.
      await drawPage({ ...root, on });
      await useEverything();
      expect(stand.acts()).toContain('records.update');
    },
    30_000,
  );

  it('keeps what only reads: more rows, sorting, the filter and the export', async () => {
    const host = await draw(sample('list', { userFilter: true }));
    const count = (name: string) => stand.calls.filter((c) => c === name).length;
    const button = (label: string) => all(host, 'button').find((b) => b.textContent === label);
    const before = count('records.list');
    await click(button('Load more'));
    expect(count('records.list')).toBe(before + 1);
    await click(host.querySelector('thead button'));
    expect(count('records.list')).toBe(before + 2);
    await click(button('Filter'));
    expect(button('Filter')?.getAttribute('aria-expanded')).toBe('true');
    await click(host.querySelector('[data-slot="csv-export"]'));
    expect(count('records.exportCsv')).toBe(1);
  });

  describe('a unit field', () => {
    const UNIT_FIELD = '01a2a0eb-d988-7498-a30c-f8ad4a428266';
    const job = {
      ...JOB,
      fields: [
        ...JOB.fields,
        { ...field('title'), id: UNIT_FIELD, key: 'unit', type: 'orgUnit', name: { en: 'Unit' } },
      ],
    } as ResolvedRecordType;
    const drawn = async (features: string[]) => {
      stand = standIn({ features, values: { [UNIT_FIELD]: HARBOUR.id } });
      const host = await draw(sample('list', { columns: [{ field: UNIT_FIELD }] }), {
        config: cfg({ recordTypes: fixture.recordTypes.map((t) => (t === JOB ? job : t)) }),
      });
      await vi.waitFor(async () => {
        await settle();
        expect(words(host, `td[data-column="${UNIT_FIELD}"]`)).not.toEqual(['']);
      });
      return words(host, `td[data-column="${UNIT_FIELD}"]`);
    };

    it('shows the name of the unit where the workspace has units, by one read', async () => {
      expect(await drawn([...FEATURES, 'org.units'])).toEqual(['Harbour']);
      expect(stand.calls.filter((name) => name === 'org.unitsList')).toHaveLength(1);
      expect(stand.acts()).toEqual([]);
    });

    it('says that units are switched off where they are, and asks for none', async () => {
      expect(await drawn(FEATURES)).toEqual(['A unit (units are switched off)']);
      expect(stand.calls).not.toContain('org.unitsList');
    });
  });

  it('runs no event that was smuggled into a node', async () => {
    const open = { do: 'openPage', pageId: 'home' };
    const flow = { do: 'runWorkflow', workflowId: newId() };
    const cases = [
      { type: 'list', on: { rowClick: open, create: WRITE }, at: 'tbody tr' },
      { type: 'board', on: { cardClick: WRITE }, at: '[data-slot="board-card"]' },
      { type: 'calendar', on: { open: flow, create: WRITE }, at: '[data-slot="calendar-entry"]' },
      { type: 'calendar', on: { open: flow, create: open }, at: '[role="gridcell"]' },
    ];
    for (const { type, on, at } of cases) {
      const screen = sample(type, ACTING[type]);
      const root = { ...screen.root, on: on as unknown as NonNullable<BlockNode['on']> };
      const host = await draw({ ...screen, root });
      await click(host.querySelector(at));
      await press(host.querySelector(at) as Element, 'Enter');
      await settle();
      expect(app?.navigate, `${type} ${at}`).not.toHaveBeenCalled();
      expect(stand.acts(), `${type} ${at}`).toEqual([]);
      await app?.unmount();
    }
    // The same event on a page runs, so the click above reached the block.
    const list = sample('list').root;
    const on = { rowClick: open } as unknown as NonNullable<BlockNode['on']>;
    const host = await drawPage({ ...list, on });
    await click(host.querySelector('tbody tr'));
    expect(app?.navigate).toHaveBeenCalledTimes(1);
  });

  it('draws a document nobody checked by reads alone, and warns without a word of it', async () => {
    const WORDS = 'zebrafish';
    const compare = (left: object, right: object) => ({ v: 1, root: { op: 'eq', left, right } });
    /** Conditions `evaluate` cannot answer, one that hides from everybody, and one of no shape. */
    const conditions = [
      compare({ field: WORDS }, { value: WORDS }),
      compare({ value: 'a' }, { value: 'b' }),
      { v: 1, root: { op: WORDS } },
      { [WORDS]: WORDS },
    ];
    const beyond = (visibleWhen: unknown, i: number) =>
      ({
        visibleWhen,
        roles: [WORDS],
        on: { rowClick: WRITE, create: WRITE, load: WRITE, [WORDS]: WRITE },
        [`x${i}`]: WORDS,
      }) as unknown as Partial<BlockNode>;
    const texts = conditions.map((x, i) => node('text', { text: { en: `${i}` } }, beyond(x, i)));
    const root = tabsOf(
      [{ en: 'A' }],
      [
        node(
          'text',
          { text: {} },
          {
            ...beyond(conditions[0], 0),
            children: [
              ...texts,
              { ...sample('list').root, ...beyond(conditions[0], 1) },
              // Settings no check would let pass: a block of none of them is drawn.
              node('list', { typeId: WORDS, columns: [{ field: WORDS }] }),
              node('chart', { [WORDS]: WORDS, label: { [WORDS]: 7 } }),
              node('detail', { typeId: JOB.id, recordId: { var: WORDS }, sections: [] }),
              node(WORDS, { text: WORDS }),
            ],
          },
        ),
      ],
    );
    const params = vi.spyOn(window.history, 'replaceState');
    const host = await draw({ ...screenOf(root), [WORDS]: WORDS } as ScreenDoc);
    // A condition is no part of a screen: it hides nothing from one viewer that another one sees.
    expect(words(host, '[data-slot="text-block"] [data-slot="text-block"]')).toEqual([
      '0',
      '1',
      '2',
      '3',
    ]);
    expect(all(host, '[data-slot="list-block"] tbody tr')).toHaveLength(1);
    expect(placeholders(host)).toEqual(['migrate', 'migrate', 'migrate', 'unknown']);
    await click(host.querySelector('tbody tr'));
    await settle();
    expect(stand.acts()).toEqual([]);
    expect(new Set(stand.calls)).toEqual(new Set(['me.get', 'records.list', 'records.totals']));
    expect(app?.navigate).not.toHaveBeenCalled();
    expect(params).not.toHaveBeenCalled();
    const said = [console.warn, console.error].flatMap((log) =>
      vi.mocked(log).mock.calls.map((args) => args.map(String).join(' ')),
    );
    expect(said.filter((line) => line.includes(WORDS))).toEqual([]);
  });

  it('refuses the calls of a block that asks for no right first', async () => {
    const results: string[] = [];
    const note = (name: string, asked: Promise<unknown> | undefined) =>
      Promise.resolve(asked).then(
        () => results.push(`${name}: ${asked ? 'done' : 'absent'}`),
        (error: { code?: string }) => results.push(`${name}: ${error.code}`),
      );
    const probe = own('figure', () => {
      const action = useAction();
      const csv = useCsv();
      const timeline = useTimeline(JOB.id, RECORD);
      const print = usePrint();
      const outputs = useOutputs();
      const emails = useEmailTemplates();
      const reports = useReports();
      const ask = useAsk();
      const view = useModuleRows({ view: 'people.all' });
      const flow = { do: 'runWorkflow', workflowId: newId() } as unknown as Parameters<
        typeof action.run
      >[0];
      const run = async () => {
        await note('run', action.run(flow));
        await note('create', action.createRecord(JOB.id, {}));
        await note('update', action.updateRecord(JOB.id, RECORD, 3, {}));
        await note('remove', action.removeRecord(JOB.id, RECORD, 3));
        for (const dryRun of [true, false]) {
          const file = { typeId: JOB.id, mode: 'create' as const, dryRun, csv: 'title\n' };
          await note('import', csv?.importCsv(file));
        }
        const input = { typeId: JOB.id, recordId: RECORD, body: 'x' };
        await note('post', timeline.post(input));
        await note('edit', timeline.edit('c1', 'x'));
        await note('delete', timeline.remove('c1'));
        await note('render', print?.render({ pageId: 'p', recordId: RECORD }));
        await note('report', reports?.exportPage({ format: 'pdf' }));
        await note('ask', ask?.ask([{ role: 'user', content: 'x' }]));
        results.push(`printPage: ${action.printPage ? 'there' : 'absent'}`);
        // The made files and the e-mail previews (TUI10S06a review): a screen has neither, so no
        // block in it follows or downloads a file, or reads a template's e-mail.
        results.push(`outputs: ${outputs ? 'there' : 'absent'}`);
        results.push(`emails: ${emails ? 'there' : 'absent'}`);
        results.push(`view: ${view.status}`);
      };
      return (
        <button type="button" data-testid="probe" onClick={() => void run()}>
          probe
        </button>
      );
    });
    const registry = standardWith(probe);
    const host = await draw(screenOf(node('figure', {})), { registry });
    await click(host.querySelector('[data-testid="probe"]'));
    expect(results).toEqual([
      'run: done',
      'create: FORBIDDEN',
      'update: FORBIDDEN',
      'remove: FORBIDDEN',
      'import: FORBIDDEN',
      'import: FORBIDDEN',
      'post: NOT_FOUND',
      'edit: NOT_FOUND',
      'delete: NOT_FOUND',
      'render: absent',
      'report: absent',
      'ask: absent',
      'printPage: absent',
      'outputs: absent',
      'emails: absent',
      'view: unavailable',
    ]);
    expect(stand.acts()).toEqual([]);
    await app?.unmount();

    // On a page the same probe reaches the stand-in with every call.
    const before = results.length;
    const onPage = await drawPage(node('figure', {}), registry);
    await click(onPage.querySelector('[data-testid="probe"]'));
    // `render` loads its code on the first call, which takes as long as the machine needs: the last
    // line says that the probe is through.
    for (let i = 0; i < 200 && !results.slice(before).some((x) => x.startsWith('view: ')); i += 1) {
      await settle();
    }
    // Control: there the runtime has both, so "absent" above is the screen's doing.
    expect(results.slice(before)).toEqual(
      expect.arrayContaining(['outputs: there', 'emails: there']),
    );
    await settle();
    expect(new Set(stand.acts())).toEqual(
      new Set([
        'workflows.start',
        'call',
        'records.create',
        'records.update',
        'records.remove',
        'records.importCsv',
        'comments.list',
        'comments.create',
        'comments.edit',
        'comments.remove',
        'print.render',
        'reports.export',
        'ai.ask',
      ]),
    );
  });

  it.each(HOSTILE)('makes no link, picture, script or style of the text %s', async (text) => {
    const source = [`# ${text}`, '', text, '', `- ${text}`, '', `1. ${text}`].join('\n');
    const host = await draw(screenOf(say(source), text));
    expect(all(host, '[data-slot="text-block"] :is(h2, p, li)')).toHaveLength(4);
    expect(all(host, NO_ACTIVE)).toEqual([]);
    expect(all(host, 'em, code')).toEqual([]);
    expect(words(host, 'h1')).toEqual([text]);
  });

  it('gives a block no opener of records and no record types, which a page gives it', async () => {
    const seen: { opener: boolean; types: number }[] = [];
    const registry = standardWith(
      own('figure', () => {
        seen.push({ opener: useRecordOpener() !== null, types: useRecordTypes().length });
        return <p>probe</p>;
      }),
    );
    await draw(screenOf(node('figure', {})), { registry });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.filter((s) => s.opener || s.types > 0)).toEqual([]);
    await app?.unmount();
    await drawPage(node('figure', {}), registry);
    expect(seen.at(-1)).toEqual({ opener: true, types: fixture.recordTypes.length });
  });

  it('shows hostile labels as the words they are', async () => {
    const label = { en: HOSTILE.slice(0, 4).join(' ') };
    const root = tabsOf(
      [label, label],
      [node('figure', { ...sample('figure').root.settings, label }), say('two')],
    );
    const screens = [
      screenOf(root, label.en),
      sample('chart', { label }),
      sample('calendar', { label }),
      sample('detail', { sections: [{ title: label, fields: [field('title').id] }] }),
    ];
    const host = await draw(screens);
    expect(placeholders(host)).toEqual([]);
    expect(all(host, NO_ACTIVE)).toEqual([]);
    expect(words(host, '[role="tab"]')).toEqual([label.en, label.en]);
    for (const i of screens.keys()) {
      expect(host.querySelector(`[data-testid="screen-${i}"]`)?.textContent).toContain(label.en);
    }
  });

  it('shows "unknown" for a type that is not of the list, also when the app has it', async () => {
    const form = node('form', { typeId: JOB.id }, { children: [say('below')] });
    const root = tabsOf([{ en: 'A' }], [form]);
    root.slots = {
      tab1: [form, node('button', { label: { en: 'Go' } }), node('chat', {}), say('beside')],
    };
    const host = await draw(screenOf(root));
    expect(placeholders(host)).toEqual(['unknown', 'unknown', 'unknown']);
    expect(all(host, 'form, input, button:not([role="tab"])')).toEqual([]);
    expect(words(host, '[data-slot="text-block"]')).toEqual(['beside']);
  });

  it('puts a placeholder where a block fails and keeps the others', async () => {
    const registry = standardWith(
      own('figure', () => {
        throw new Error('broken');
      }),
      {
        ...own('chart', () => null),
        component: async () => {
          throw new Error('no chunk');
        },
      },
    );
    const root = tabsOf([{ en: 'A' }], [say('works')]);
    root.slots = {
      tab1: [node('figure', {}), node('chart', {}), node('board', { typeId: 7 }), say('works')],
    };
    const host = await draw(screenOf(root), { registry });
    expect(placeholders(host)).toEqual(['render', 'chunk', 'migrate']);
    expect(words(host, '[data-slot="text-block"]')).toEqual(['works']);
  });

  it('gives each of two screens its own open tab and leaves the address as it was', async () => {
    const screen = screenOf(tabsOf([{ en: 'A' }, { en: 'B' }], [say('one'), say('two')]));
    const other = screenOf(tabsOf([{ en: 'A' }, { en: 'B' }], [say('three'), say('four')]));
    const name = screen.root.settings.variable as string;
    window.history.replaceState(null, '', `/chat?${name}=tab2`);
    const host = await draw([screen, other]);
    const panels = () => words(host, '[role="tabpanel"]');
    expect(panels()).toEqual(['one', 'three']);
    await click(all(host, '[role="tab"]')[3]);
    expect(panels()).toEqual(['one', 'four']);
    await click(all(host, '[role="tab"]')[1]);
    expect(panels()).toEqual(['two', 'four']);
    expect(window.location.href).toContain(`/chat?${name}=tab2`);
    expect(app?.href()).toBe(HOME);
    expect(app?.navigate).not.toHaveBeenCalled();
  });

  it('keeps the open tabs of nested tabs apart', async () => {
    const inner = tabsOf([{ en: 'C' }, { en: 'D' }], [say('one'), say('two')]);
    const host = await draw(screenOf(tabsOf([{ en: 'A' }, { en: 'B' }], [inner, say('three')])));
    await click(all(host, '[role="tab"]')[3]);
    expect(words(host, '[role="tab"][aria-selected="true"]')).toEqual(['A', 'D']);
    expect(words(host, '[data-slot="text-block"]')).toEqual(['two']);
  });

  it('is no page: its id opens nothing, and the openable pages stay the same', async () => {
    const cfgNow = cfg();
    const before = [...openablePages(cfgNow)];
    const screen = sample('text');
    const host = await draw(screen, { config: cfgNow });
    expect(words(host, 'h1')).toEqual([screen.title]);
    expect([...openablePages(cfgNow)]).toEqual(before);
    expect(cfgNow.pages.map((p) => p.id)).toEqual(['home']);
    await app?.unmount();
    app = await mountApp(cfgNow, `/p/${screen.root.id}`, { api: stand.api, registry: standard() });
    expect(all(app.host, '[data-slot="page-not-found"]')).toHaveLength(1);
  });

  it('starts anew for another screen and draws a changed one in place', async () => {
    const labels = [{ en: 'A' }, { en: 'B' }];
    const first = screenOf(tabsOf(labels, [say('one'), say('two')]));
    let put: (screen: ScreenDoc) => void = () => {};
    function Holder() {
      const [screen, setScreen] = useState(first);
      put = setScreen;
      return <AnswerScreen screen={screen} />;
    }
    app = await mountApp(cfg(), HOME, {
      api: stand.api,
      registry: standard(),
      children: (
        <Suspense>
          <Holder />
        </Suspense>
      ),
    });
    const { host } = app;
    await click(all(host, '[role="tab"]')[1]);
    await act(async () => put({ ...first, title: 'Renamed' }));
    expect(words(host, 'h1')).toEqual(['Renamed']);
    expect(words(host, '[role="tabpanel"]')).toEqual(['two']);
    await act(async () => put(screenOf(tabsOf(labels, [say('three'), say('four')]))));
    await settle();
    expect(words(host, '[role="tabpanel"]')).toEqual(['three']);
  });

  it('draws no heading for an empty title and numbers the tabs without a label', async () => {
    const parts = [say('one'), say('two'), say('three')];
    const host = await draw(screenOf(tabsOf([{}, { en: 'Kept' }, { en: '' }], parts), ''));
    expect(all(host, 'h1')).toEqual([]);
    expect(words(host, '[role="tab"]')).toEqual(['Part 1', 'Kept', 'Part 3']);
  });

  it('follows a mirrored language', async () => {
    const mirrored = JSON.parse(readFileSync('packages/i18n/locales/ar-XB.json', 'utf8')) as Record<
      string,
      object
    >;
    for (const ns of ['records', 'shell']) i18n.addResourceBundle('ar-XB', ns, mirrored[ns]);
    try {
      await act(async () => void (await i18n.changeLanguage('ar-XB')));
      const root = tabsOf([{}, { en: 'B', 'ar-XB': 'ב' }], [say('one'), node('form', {})]);
      const host = await draw(screenOf(root));
      host.setAttribute('dir', 'rtl');
      expect(words(host, '[role="tab"]')).toEqual([
        i18n.t('records:screen.part', { number: 1 }),
        'ב',
      ]);
      expect(words(host, '[role="tab"]')[0]).toMatch(/^⟦.*1.*⟧$/);
      await press(all(host, '[role="tab"]')[0] as Element, 'ArrowLeft');
      await settle();
      expect(words(host, '[role="tab"][aria-selected="true"]')).toEqual(['ב']);
      expect(placeholders(host)).toEqual(['unknown']);
      expect(words(host, '[data-slot="block-placeholder"]')[0]).toMatch(/^⟦/);
      // No class names a side: a mirrored page mirrors the screen.
      expect(host.innerHTML).not.toMatch(/class="[^"]*\b(?:[mp][lr]|left|right)-/);
    } finally {
      await act(async () => void (await i18n.changeLanguage('en')));
    }
  });

  it('says where it belongs when it stands outside the app', async () => {
    const { default: Drawn } = await import('../../src/render/AnswerScreen.tsx');
    const { renderToString } = await import('react-dom/server');
    expect(() => renderToString(<Drawn screen={sample('text')} />)).toThrow(
      'AnswerScreen must be used inside AppRuntime',
    );
  });
});
