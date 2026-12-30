// What the independent review of the screens found (TAS10S08), each with the id of its finding.
//
// F-TAS10-1: the configuration of a member is resolved from the roles held and is shared by everyone who
// holds them, so it knows nothing of the member's units and groups. The policy knows them, and
// refuses a role whose condition gets more ids than it may hold (permissions.md 2.6). What only
// that role showed is then hidden by the policy alone, and the record store follows the policy.
// A saved view the configuration gives such a member may name a field hidden that way: no block of a
// screen has a view yet, so it is judged with a block made for the test, as in `screens.test.ts`.
import type { ScreenDoc } from '@erp/api-contract/screen';
import {
  type ConfigObject,
  effectiveConfig,
  resolveConfig,
  rolesOf,
  toSchemaView,
} from '@erp/config';
import { newId } from '@erp/db/id';
import { buildAccessPolicy, ROLE_VARS_MAX_IDS } from '@erp/permissions';
import { filterIssue } from '@erp/records';
import { effectivePolicy } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import { newScreenRun, screenTools } from '../../src/assistant/screen-tools.ts';
import {
  checkScreen,
  checkScreenWith,
  type ScreenBlocks,
  type ScreenContext,
  trimScreen,
} from '../../src/assistant/screens.ts';
import {
  contextOf,
  JOB,
  OPTION,
  probeContext,
  TYPE,
  USER,
  VIEW,
  WORLD,
} from './screens-support.ts';

type Settings = Record<string, unknown>;
type Cut = Awaited<ReturnType<typeof trimScreen>>;

const role = (key: string, job: Settings): ConfigObject =>
  ({
    id: newId(),
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants: {}, rules: { [TYPE.job]: job } },
  }) as ConfigObject;

/** Shows every field of the jobs of the member's units. */
const OF_UNITS = role('jobs_of_units', {
  read: {
    allow: true,
    when: {
      v: 1,
      root: { op: 'in', left: { field: JOB.unit }, right: [{ var: 'user.orgUnits' }] },
    },
  },
});
/** Shows every job, without its price, due date and hours (so not `effort`, computed from them). */
const EVERY_JOB = role('every_job', {
  read: { allow: true },
  fields: { [JOB.price]: 'hidden', [JOB.due]: 'hidden', [JOB.hours]: 'hidden' },
});
/** A view whose condition tells what the price of a job holds. */
const DEAR_JOBS = {
  id: newId(),
  kind: 'view',
  key: 'dear_jobs',
  rev: 1,
  body: {
    name: { en: 'Dear jobs' },
    typeId: TYPE.job,
    columns: [JOB.title],
    filter: {
      v: 1,
      root: {
        op: 'gt',
        left: { field: JOB.price },
        right: { value: { amount: 100_000, currency: 'EUR' } },
      },
    },
  },
} as ConfigObject;
const STACK = {
  ...WORLD,
  doc: { schemaVersion: 2, objects: [OF_UNITS, EVERY_JOB, DEAR_JOBS] },
} as const;

/** A member of `count` units with both roles, resolved as `loadAccess` and `accessFor` do it. */
function memberOf(count: number): ScreenContext {
  const effective = effectiveConfig(STACK);
  const schema = toSchemaView(effective);
  const held = [OF_UNITS.id, EVERY_JOB.id];
  const orgUnits = Array.from({ length: count }, () => newId());
  const built = buildAccessPolicy(rolesOf(effective, held), { ...USER, orgUnits });
  return {
    config: resolveConfig(STACK, held, USER),
    schema,
    policy: effectivePolicy(built, schema),
    features: STACK.features,
    store: contextOf('full').store,
  };
}

const draft = (type: string, settings: Settings) =>
  ({
    title: 'x',
    root: { type: 'text', settings: { text: {} }, children: [{ type, settings }] },
  }) as unknown as ScreenDoc;
const left = ({ screen, removed }: Cut) => ({
  blocks: screen?.root.children?.map(({ type, settings }) => ({ type, settings })) ?? [],
  removed,
});

describe('F-TAS10-1: a field only the policy hides', () => {
  const ctx = memberOf(ROLE_VARS_MAX_IDS + 1);
  const typeId = TYPE.job;
  const columns = [{ field: JOB.title }];
  const measure = { fn: 'count' };
  const filterBy = (field: string) => ({
    v: 1,
    root: { op: 'not', arg: { op: 'empty', arg: { field } } },
  });
  /** Each setting that names a field, with a field of a type that fits in it. */
  const places: [string, string, string, (field: string) => Settings][] = [
    ['a column', 'list', JOB.price, (f) => ({ typeId, columns: [...columns, { field: f }] })],
    ['a sort', 'list', JOB.price, (f) => ({ typeId, columns, sort: [{ field: f, dir: 'asc' }] })],
    ['a filter', 'figure', JOB.price, (f) => ({ typeId, measure, filter: filterBy(f) })],
    ['a sum', 'figure', JOB.price, (f) => ({ typeId, measure: { fn: 'sum', field: f } })],
    ['a computed sum', 'figure', JOB.effort, (f) => ({ typeId, measure: { fn: 'avg', field: f } })],
    [
      'a grouping',
      'chart',
      JOB.due,
      (f) => ({ typeId, measure, groupBy: { field: f, period: 'month' } }),
    ],
    ['a start', 'calendar', JOB.due, (f) => ({ sources: [{ typeId, startFieldId: f }] })],
  ];

  it('is in the configuration, hidden by the policy, and unknown to the record store', () => {
    const job = ctx.config.recordTypes.find((t) => t.id === typeId);
    const shown = job?.fields.map((f) => f.id);
    const hidden = [JOB.price, JOB.due, JOB.hours, JOB.effort];
    expect(shown).toEqual(expect.arrayContaining(hidden));
    expect(ctx.policy.types[typeId]?.read.allow).toBe(true);
    expect(ctx.policy.types[typeId]?.hidden.toSorted()).toEqual(hidden.toSorted());
    const def = ctx.schema.types.find((t) => t.id === typeId);
    if (!def) throw new Error('no type');
    const byStore = filterIssue(ctx.schema, def, filterBy(JOB.price), new Set(hidden));
    expect(byStore).toBe('unknown_field');
  });

  it.each(places)('%s is answered as an unknown field, and cut', async (_, type, field, of) => {
    const planted = draft(type, of(field));
    const twin = draft(type, of(newId()));
    const answer = checkScreen(ctx, planted);
    expect(answer).toEqual({ issues: [{ path: expect.any(String), code: 'not_available' }] });
    expect(answer).toEqual(checkScreen(ctx, twin));
    for (const dropText of [false, true]) {
      const cut = await trimScreen(ctx, planted, { dropText });
      expect(cut.removed).toBe(1);
      expect(JSON.stringify(cut)).not.toContain(field);
      expect(left(cut)).toEqual(left(await trimScreen(ctx, twin, { dropText })));
    }
  });

  it('stays for a member whose units the role can hold: both roles count', async () => {
    const few = memberOf(1);
    expect(few.policy.types[typeId]?.hidden).toEqual([]);
    for (const [, type, field, of] of places) {
      expect(checkScreen(few, draft(type, of(field)))).toHaveProperty('screen');
      expect((await trimScreen(few, draft(type, of(field)))).removed).toBe(0);
    }
  });

  it('a saved view that names such a field is answered as a view that never existed', () => {
    const uuid = { type: 'string', format: 'uuid' };
    const settings = { type: 'object', properties: { typeId: uuid, viewId: uuid } };
    const entry = { type: 'viewer', feature: 'core', version: 1, title: 'Viewer', settings };
    const refs = { typeId: { is: 'type' }, viewId: { is: 'view' } } as const;
    const blocks: ScreenBlocks = new Map([['viewer', { entry, refs }]]);
    const viewer = (of: ScreenContext, viewId: string) =>
      checkScreenWith(
        of,
        { title: 'x', root: { type: 'viewer', settings: { typeId, viewId } } },
        blocks,
      );

    // The configuration gives the view, with its condition on the price, to both members.
    const few = memberOf(1);
    for (const member of [ctx, few]) {
      expect(member.config.views?.map((v) => v.id)).toContain(DEAR_JOBS.id);
    }
    const unknown = viewer(ctx, newId());
    expect(unknown).toEqual({
      issues: [{ path: 'root.settings.viewId', code: 'not_available' }],
    });
    expect(viewer(ctx, DEAR_JOBS.id)).toEqual(unknown);
    // A view of fields the policy leaves stays, and so does this one where both roles count.
    expect(viewer(ctx, VIEW.openJobs)).toHaveProperty('screen');
    expect(viewer(few, DEAR_JOBS.id)).toHaveProperty('screen');
    expect(viewer(few, newId())).toEqual(unknown);
  });
});

// Since version 2 a list may name a saved view, which brings columns, a filter and a sort. In a screen
// it may not (`SCREEN_REFS`), so that nothing a view names has to be judged there.
describe('a saved view gives a list of a screen nothing', () => {
  const typeId = TYPE.job;
  const columns = [{ field: JOB.title }];
  const sort = [{ field: JOB.price, dir: 'asc' as const }];
  const filter = {
    v: 1 as const,
    root: { op: 'eq' as const, left: { field: JOB.state }, right: { value: OPTION.open } },
  };
  /** What hides the price: the policy alone, or the configuration too. The state: only the latter. */
  const people: [string, ScreenContext][] = [
    ['the policy', memberOf(ROLE_VARS_MAX_IDS + 1)],
    ['the role', contextOf('hidden')],
    ['nothing', contextOf('full')],
  ];
  const view = { key: 'v', name: { en: 'V' }, typeId };
  /** Views that would bring something hidden, and one of the title alone. */
  const VIEWS = [
    { ...view, id: newId(), columns: [JOB.title, JOB.price] },
    { ...view, id: newId(), columns: [JOB.title], sort },
    { ...view, id: newId(), columns: [JOB.title], filter },
    { ...view, id: newId(), columns: [JOB.price], sort, filter },
    { ...view, id: newId(), columns: [JOB.title] },
  ];
  // As if the configuration gave every view to everyone: nothing may hang on its leaving one out.
  const given = (ctx: ScreenContext): ScreenContext => ({
    ...ctx,
    config: { ...ctx.config, views: [...(ctx.config.views ?? []), ...VIEWS] },
  });
  const OWN: Settings[] = [{ columns }, {}, { columns: [] }, { columns, sort: [], pageSize: 5 }];
  const listOf = (settings: Settings, v?: number) => {
    const whole = draft('list', { typeId, ...settings });
    for (const node of whole.root.children ?? []) if (v !== undefined) node.v = v;
    return whole;
  };

  it.each(people)('refused where %s hides: as a view that never existed', async (_, person) => {
    const ctx = given(person);
    for (const v of [undefined, 1, 2]) {
      for (const own of OWN) {
        const twin = listOf({ ...own, viewId: newId() }, v);
        const unknown = checkScreen(ctx, twin);
        expect(unknown).toMatchObject({
          issues: expect.arrayContaining([
            { path: 'root.children.0.settings.viewId', code: 'settings' },
          ]),
        });
        for (const { id } of [...VIEWS, { id: VIEW.openJobs }]) {
          const planted = listOf({ ...own, viewId: id }, v);
          expect(checkScreen(ctx, planted)).toEqual(unknown);
          for (const dropText of [false, true]) {
            const cut = await trimScreen(ctx, planted, { dropText });
            // The whole list goes: without its view it would show more than was meant.
            expect(left(cut)).toEqual(left(await trimScreen(ctx, twin, { dropText })));
            expect(cut.removed).toBe(1);
            expect(JSON.stringify(cut)).not.toContain('"list"');
          }
        }
      }
    }
  });

  it('is not shown to the person either, and no query is tried', async () => {
    for (const { id } of VIEWS) {
      const base = probeContext();
      const ctx = { ...given(base), store: base.store };
      const run = newScreenRun();
      const screen = listOf({ columns, viewId: id });
      const answer = await screenTools.show_screen.execute(screen, { ctx, run });
      expect(answer).toMatchObject({
        shown: false,
        issues: [{ path: 'root.children.0.settings.viewId', code: 'settings' }],
      });
      expect(run.screen).toBeNull();
      expect(base.store.asked).toEqual([]);
    }
  });

  it('what such a view holds, written into the list itself, is judged as before', async () => {
    const parts: [string, (field: string) => Settings][] = [
      ['a column', (field) => ({ columns: [...columns, { field }] })],
      ['a total', (field) => ({ columns: [...columns, { field, total: 'sum' }] })],
      ['a sort', (field) => ({ columns, sort: [{ field, dir: 'asc' }] })],
      [
        'a filter',
        (field) => ({
          columns,
          filter: { v: 1, root: { op: 'not', arg: { op: 'empty', arg: { field } } } },
        }),
      ],
    ];
    for (const [hides, person] of people) {
      const ctx = given(person);
      for (const v of [1, 2]) {
        for (const [part, of] of parts) {
          const what = `${part}, version ${v}, hidden by ${hides}`;
          const planted = listOf(of(JOB.price), v);
          if (hides === 'nothing') {
            expect(checkScreen(ctx, planted), what).toHaveProperty('screen');
            continue;
          }
          const twin = listOf(of(newId()), v);
          const refused = checkScreen(ctx, planted);
          expect(refused, what).toEqual({
            issues: [{ path: expect.any(String), code: 'not_available' }],
          });
          expect(refused, what).toEqual(checkScreen(ctx, twin));
          const cut = await trimScreen(ctx, planted);
          expect(cut.removed, what).toBe(1);
          expect(JSON.stringify(cut), what).not.toContain(JOB.price);
          expect(left(cut), what).toEqual(left(await trimScreen(ctx, twin)));
        }
      }
    }
  });
});

// The same for a board, a chart and a figure, which may name a view since their version 2.
describe.each([
  ['board', { columnFieldId: JOB.state, titleFieldId: JOB.title }],
  ['chart', { groupBy: { field: JOB.state }, measure: { fn: 'count' as const } }],
  ['figure', { measure: { fn: 'count' as const } }],
])('a saved view gives a %s of a screen nothing', (type, own) => {
  const typeId = TYPE.job;
  const view = {
    id: newId(),
    key: 'v',
    name: { en: 'V' },
    typeId,
    sort: [{ field: JOB.price, dir: 'asc' as const }],
    measures: [{ fn: 'sum' as const, field: JOB.price }],
  };
  const given = (ctx: ScreenContext): ScreenContext => ({
    ...ctx,
    config: { ...ctx.config, views: [...(ctx.config.views ?? []), view] },
  });
  const blockOf = (viewId: string, v?: number) => {
    const whole = draft(type, { typeId, ...own, viewId });
    for (const node of whole.root.children ?? []) if (v !== undefined) node.v = v;
    return whole;
  };

  it('is answered as a view that never existed, and no query is tried', async () => {
    for (const person of [
      memberOf(ROLE_VARS_MAX_IDS + 1),
      contextOf('hidden'),
      contextOf('full'),
    ]) {
      const ctx = given(person);
      for (const v of [undefined, 1, 2]) {
        const planted = blockOf(view.id, v);
        const unknown = checkScreen(ctx, blockOf(newId(), v));
        expect(unknown).toHaveProperty('issues');
        expect(checkScreen(ctx, planted)).toEqual(unknown);
        const cut = await trimScreen(ctx, planted);
        expect(cut.removed).toBe(1);
        expect(JSON.stringify(cut)).not.toContain(`"${type}"`);
      }
    }
    const base = probeContext();
    const run = newScreenRun();
    const ctx = { ...given(base), store: base.store };
    const answer = await screenTools.show_screen.execute(blockOf(view.id), { ctx, run });
    expect(answer).toMatchObject({ shown: false });
    expect(run.screen).toBeNull();
    expect(base.store.asked).toEqual([]);
  });

  it('what such a view holds, written into the block itself, is judged as before', async () => {
    const some = (field: string) => ({
      v: 1,
      root: { op: 'not', arg: { op: 'empty', arg: { field } } },
    });
    const parts: [string, (field: string) => Settings][] = [
      ['a filter', (field) => ({ ...own, filter: some(field) })],
      ...(type === 'board'
        ? [['a sum', (field: string) => ({ ...own, sumFieldId: field })] as never]
        : [['a measure', (field: string) => ({ ...own, measure: { fn: 'sum', field } })] as never]),
    ];
    const state: typeof parts = [['a filter', (field) => ({ ...own, filter: some(field) })]];
    if (type === 'board')
      state.push(['the columns', (field) => ({ ...own, columnFieldId: field })]);
    if (type === 'chart') {
      state.push(['a grouping', (field) => ({ ...own, groupBy: { field } })]);
    }
    // The price is hidden from the first two, the state, which `own` names, from the second only.
    const cases = [
      [memberOf(ROLE_VARS_MAX_IDS + 1), JOB.price, parts],
      [contextOf('hidden'), JOB.price, parts],
      [contextOf('hidden'), JOB.state, state],
    ] as const;
    for (const [person, field, tried] of cases) {
      for (const [part, of] of tried) {
        for (const v of [1, 2]) {
          const what = `${part}, version ${v}`;
          const blockWith = (name: string) => {
            const whole = draft(type, { typeId, ...of(name) });
            for (const node of whole.root.children ?? []) node.v = v;
            return whole;
          };
          expect(checkScreen(contextOf('full'), blockWith(field)), what).toHaveProperty('screen');
          const refused = checkScreen(person, blockWith(field));
          const twin = checkScreen(person, blockWith(newId()));
          expect(refused, what).toMatchObject({
            issues: expect.arrayContaining([{ path: expect.any(String), code: 'not_available' }]),
          });
          expect(refused, what).toEqual(twin);
          const cut = await trimScreen(person, blockWith(field));
          expect(cut.removed, what).toBe(1);
          expect(JSON.stringify(cut), what).not.toContain(field);
        }
      }
    }
  });
});
