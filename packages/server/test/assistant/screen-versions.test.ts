// The versions of a block a screen may hold (`screen-versions.ts`). `as before` is the same server
// with the catalogue of before the version 2 of list, board, chart and figure
// (`<type>-version-1.json`, their entries as they were, with `convertMoney`: main gave that setting
// to version 1 of the four without raising it, so both servers know it).
import { SCREEN_BLOCKS, type ScreenDoc, type ScreenIssue } from '@erp/api-contract/screen';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import catalogue from '../../src/ai/block-catalogue.json' with { type: 'json' };
import { newScreenRun, screenTools } from '../../src/assistant/screen-tools.ts';
import { readsVersion, SCREEN_OLDER_VERSIONS } from '../../src/assistant/screen-versions.ts';
import {
  checkScreen,
  type ScreenContext,
  screenBlocks,
  trimScreen,
} from '../../src/assistant/screens.ts';
import boardVersion1 from './fixtures/screens/board-version-1.json' with { type: 'json' };
import chartVersion1 from './fixtures/screens/chart-version-1.json' with { type: 'json' };
import everyBlock from './fixtures/screens/every-block.json' with { type: 'json' };
import figureVersion1 from './fixtures/screens/figure-version-1.json' with { type: 'json' };
import listVersion1 from './fixtures/screens/list-version-1.json' with { type: 'json' };
import { generateScreens, withoutMade } from './screens-gen.ts';
import {
  contextOf,
  JOB,
  probeContext,
  TYPE,
  VIEW,
  versionOf,
  WORLD_FEATURES,
  WORLD_ROLES,
} from './screens-support.ts';

type Node = ScreenDoc['root'];
type Settings = Record<string, unknown>;

/** The blocks raised to version 2, with their entry of before. */
const VERSION_1: Record<string, (typeof catalogue)[number]> = {
  list: listVersion1 as never,
  board: boardVersion1 as never,
  chart: chartVersion1 as never,
  figure: figureVersion1 as never,
};
const RAISED = Object.keys(VERSION_1);

const CATALOGUE = '../../src/ai/block-catalogue.json';
let before: typeof import('../../src/assistant/screens.ts');
let toolsBefore: typeof import('../../src/assistant/screen-tools.ts');
beforeAll(async () => {
  vi.resetModules();
  vi.doMock(CATALOGUE, () => ({
    default: catalogue.map((entry) => VERSION_1[entry.type] ?? entry),
  }));
  before = await import('../../src/assistant/screens.ts');
  toolsBefore = await import('../../src/assistant/screen-tools.ts');
}, 60_000);
afterAll(() => {
  vi.doUnmock(CATALOGUE);
  vi.resetModules();
});

const nodesOf = (node: Node): Node[] => [
  node,
  ...[node.children ?? [], ...Object.values(node.slots ?? {})].flat().flatMap(nodesOf),
];
const raisedOf = (screen: ScreenDoc | null) =>
  screen ? nodesOf(screen.root).filter((n) => RAISED.includes(n.type)) : [];
const listsOf = (screen: ScreenDoc | null) => raisedOf(screen).filter((n) => n.type === 'list');
const node = (type: string, settings: Settings, more: object = {}): Node =>
  ({ id: newId(), type, v: versionOf(type), settings, ...more }) as Node;
const screenOf = (root: Node): ScreenDoc => ({ format: 1, title: 'x', root });
const example = (type: string): Settings =>
  structuredClone(everyBlock.screens.find((s) => s.root.type === type)?.root.settings) as Settings;
const text = (children: Node[] = []) => node('text', { text: { en: 'a' } }, { children });
const list = (settings: Settings = {}, v: unknown = 1) =>
  node('list', { typeId: TYPE.job, columns: [{ field: JOB.title }], ...settings }, { v });
const PLACES: [string, (inner: Node) => ScreenDoc][] = [
  ['alone', (inner) => screenOf(inner)],
  [
    'inside tabs',
    (inner) => screenOf(node('tabs', example('tabs'), { slots: { second: [text(), inner] } })),
  ],
];
const RICH: Settings = {
  columns: [{ field: JOB.title, total: 'count' }, { field: JOB.price }],
  filter: { v: 1, root: { op: 'eq', left: { field: JOB.title }, right: { value: 'a' } } },
  sort: [{ field: JOB.due, dir: 'asc' }],
  pageSize: 10,
  userFilter: true,
};
const issues = (screen: unknown, ctx: ScreenContext = contextOf('full')) => {
  const answer = checkScreen(ctx, screen);
  return 'issues' in answer ? answer.issues.map(({ path, code }) => [path, code]) : [];
};

describe('the table of older versions', () => {
  it('names only versions the catalogue has raised since', () => {
    expect(SCREEN_OLDER_VERSIONS).toEqual({ list: [1], board: [1], chart: [1], figure: [1] });
    for (const [type, older] of Object.entries(SCREEN_OLDER_VERSIONS)) {
      expect(SCREEN_BLOCKS).toContain(type);
      for (const v of older) {
        expect(Number.isInteger(v) && v >= 1 && v < versionOf(type), `${type} ${v}`).toBe(true);
      }
    }
  });

  it('lets a block be of the version of the catalogue or of the table, and of no other', () => {
    const wrong = [0, -0, -1, -2, 0.5, 1.5, 1e308, 2 ** 53, Number.NaN, Number.POSITIVE_INFINITY];
    for (const { entry } of screenBlocks(WORLD_FEATURES).values()) {
      const older = SCREEN_OLDER_VERSIONS[entry.type as keyof typeof SCREEN_OLDER_VERSIONS] ?? [];
      const read = Array.from({ length: 50 }, (_, v) => v).filter((v) => readsVersion(entry, v));
      expect(read, entry.type).toEqual([...older, entry.version]);
      for (const v of [...wrong, '1', null, [1], true] as number[]) {
        expect(readsVersion(entry, v), `${entry.type} ${v}`).toBe(false);
      }
    }
  });
});

describe('a stored block of version 1', () => {
  it('is judged, cut and answered as before, for every role, over 1,500 screens', async () => {
    let kept = 0;
    const seen = new Map<string, number>();
    let refused = 0;
    for (const { role, features, input, number } of generateScreens(1201, 1, 1500)) {
      const screen = structuredClone(input);
      for (const old of raisedOf(screen)) {
        old.v = 1;
        // The server of before knew no such setting; its own refusal is compared below.
        delete (old.settings as Settings).viewId;
      }
      if (raisedOf(screen).length === 0) continue;
      for (const { type } of raisedOf(screen)) seen.set(type, (seen.get(type) ?? 0) + 1);
      const context = () => ({ ...contextOf(role), features });
      const what = `number ${number} (${role})`;
      const now = checkScreen(context(), screen);
      const then = before.checkScreen(context(), screen);
      if ('issues' in then) {
        refused++;
        expect(now, what).toEqual(then);
      } else {
        expect(now, what).toHaveProperty('screen');
        if ('screen' in now) expect(withoutMade(now.screen), what).toBe(withoutMade(then.screen));
      }
      for (const dropText of [false, true]) {
        const cut = await trimScreen(context(), screen, { dropText });
        const old = await before.trimScreen(context(), screen, { dropText });
        expect(cut.removed, what).toBe(old.removed);
        expect(withoutMade(cut.screen), what).toBe(withoutMade(old.screen));
        expect(raisedOf(cut.screen).map((n) => n.v)).toEqual(raisedOf(old.screen).map(() => 1));
        kept += raisedOf(cut.screen).length;
      }
    }
    // The proof is not empty.
    for (const type of RAISED) expect(seen.get(type), type).toBeGreaterThan(50);
    expect(kept).toBeGreaterThan(200);
    expect(refused).toBeGreaterThan(50);
  }, 60_000);

  it.each(PLACES)('%s: whole, with its version, however often it is checked', async (_, place) => {
    const input = place(list(RICH));
    expect(issues(input)).toEqual([]);
    let screen: ScreenDoc | null = input;
    for (let i = 0; i < 3; i++) {
      const cut = await trimScreen(contextOf('full'), screen as ScreenDoc);
      expect(cut.removed).toBe(0);
      screen = cut.screen;
      const [kept] = listsOf(screen);
      expect({ ...kept, id: '' }).toEqual({ ...listsOf(input)[0], id: '' });
    }
  });

  it.each(PLACES)('%s: the chat shows it as it is', async (_, place) => {
    const input = place(list({ sort: [{ field: JOB.due, dir: 'asc' }] }));
    const run = newScreenRun();
    const answer = await screenTools.show_screen.execute(input, { ctx: probeContext(), run });
    expect(answer).toEqual({ shown: true });
    expect({ ...listsOf(run.screen)[0], id: '' }).toEqual({ ...listsOf(input)[0], id: '' });
  });

  it('needs a column, as before', async () => {
    for (const columns of [[], undefined]) {
      const input = screenOf(list({ columns }));
      expect(issues(input)).toEqual([['root.settings.columns', 'settings']]);
      expect(before.checkScreen(contextOf('full'), input)).toHaveProperty('issues');
      const goes = { screen: null, removed: 1 };
      expect(await trimScreen(contextOf('full'), input)).toEqual(goes);
      expect(await before.trimScreen(contextOf('full'), input)).toEqual(goes);
    }
  });

  it.each(RAISED)('get_blocks tells the model of a %s what it told before', (type) => {
    const now = screenBlocks(WORLD_FEATURES);
    const then = before.screenBlocks(WORLD_FEATURES);
    expect(then.get(type as never)?.entry.version).toBe(1);
    const told = toolsBefore.blocksAnswer(now, [type]);
    expect(told.blocks).toHaveLength(1);
    expect(told).toEqual(toolsBefore.blocksAnswer(then, [type]));
  });

  // The schema of version 2 asks for neither, since a saved view may bring them; a screen has none.
  it.each([
    ['chart', 'groupBy'],
    ['chart', 'measure'],
    ['figure', 'measure'],
  ])('a %s without %s is refused and cut, as before', async (type, member) => {
    const { [member]: _gone, ...settings } = example(type);
    for (const [, place] of PLACES) {
      for (const v of [1, 2]) {
        const input = place(node(type, settings, { v }));
        expect(issues(input)).toEqual([[expect.stringMatching(`settings.${member}$`), 'settings']]);
        const old = place(node(type, settings, { v: 1 }));
        expect(issues(input)).toEqual(
          (before.checkScreen(contextOf('full'), old) as { issues: ScreenIssue[] }).issues.map(
            ({ path, code }) => [path, code],
          ),
        );
        const cut = await trimScreen(contextOf('full'), input);
        const then = await before.trimScreen(contextOf('full'), old);
        expect(cut.removed).toBe(then.removed);
        expect(raisedOf(cut.screen)).toEqual([]);
      }
    }
  });
});

describe.each(['board', 'chart', 'figure'])('a %s with a saved view', (type) => {
  it.each(PLACES)('%s: refused for every role, of either version, as before', async (_, place) => {
    for (const role of WORLD_ROLES) {
      for (const viewId of [...Object.values(VIEW), newId()]) {
        for (const v of [1, 2]) {
          const settings = { ...example(type), viewId };
          const input = place(node(type, settings, { v }));
          const codes = issues(input, contextOf(role)).map(([path]) => path);
          expect(codes.some((path) => path?.endsWith('.settings.viewId'))).toBe(true);
          expect(raisedOf((await trimScreen(contextOf(role), input)).screen)).toEqual([]);
          const old = place(node(type, settings, { v: 1 }));
          expect(before.checkScreen(contextOf(role), old)).toHaveProperty('issues');
          expect(raisedOf((await before.trimScreen(contextOf(role), old)).screen)).toEqual([]);
        }
      }
    }
  });
});

describe('a list with a saved view', () => {
  it.each(PLACES)('%s: refused for every role, of either version, as before', async (_, place) => {
    for (const role of WORLD_ROLES) {
      for (const viewId of [...Object.values(VIEW), newId()]) {
        for (const settings of [{ viewId }, { viewId, columns: undefined }]) {
          for (const v of [1, 2]) {
            const input = place(list(settings, v));
            const codes = issues(input, contextOf(role)).map(([path]) => path);
            expect(codes.some((path) => path?.endsWith('.settings.viewId'))).toBe(true);
            expect(listsOf((await trimScreen(contextOf(role), input)).screen)).toEqual([]);
          }
          const old = place(list(settings));
          expect(before.checkScreen(contextOf(role), old)).toHaveProperty('issues');
          expect(listsOf((await before.trimScreen(contextOf(role), old)).screen)).toEqual([]);
        }
      }
    }
  });
});

describe('any other version', () => {
  const of = (type: string, v: unknown) => screenOf(node(type, example(type), { v }));

  it('a future or unknown one is refused, of every block', async () => {
    for (const type of SCREEN_BLOCKS) {
      expect(issues(of(type, versionOf(type))), type).toEqual([]);
      const now = versionOf(type);
      for (const v of [now + 1, now + 2, 99, 2 ** 31, Number.MAX_SAFE_INTEGER]) {
        expect(issues(of(type, v)), `${type} ${v}`).toEqual([['root.v', 'settings']]);
        const { screen } = await trimScreen(contextOf('full'), of(type, v));
        expect(screen, `${type} ${v}`).toBeNull();
      }
    }
  });

  it('zero, negative, broken, huge and no number at all is no screen', async () => {
    const wrong = [0, -1, -2, 0.5, 1.5, 2 ** 53, 1e308, Number.NaN, Number.POSITIVE_INFINITY];
    for (const v of [...wrong, '1', '2', '', null, true, [1], {}]) {
      for (const [type, place] of RAISED.flatMap((t) => PLACES.map(([, p]) => [t, p] as const))) {
        const input = place(node(type, example(type), { v }));
        const what = `${type} ${typeof v} ${v}`;
        expect(new Set(issues(input).map(([, code]) => code)), what).toEqual(new Set(['shape']));
        const cut = await trimScreen(contextOf('full'), input);
        expect(cut, what).toEqual({ screen: null, removed: 1 });
        const run = newScreenRun();
        const answer = await screenTools.show_screen.execute(input, { ctx: probeContext(), run });
        expect(answer, what).toMatchObject({ shown: false });
        expect(run.screen, what).toBeNull();
      }
    }
  });
});
