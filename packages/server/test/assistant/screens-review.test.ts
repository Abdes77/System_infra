// What the independent review of the screens found (TAS10S08), each with the id of its finding.
//
// F-38: the configuration of a member is resolved from the roles held and is shared by everyone who
// holds them, so it knows nothing of the member's units and groups. The policy knows them, and
// refuses a role whose condition gets more ids than it may hold (permissions.md 2.6). What only
// that role showed is then hidden by the policy alone, and the record store follows the policy.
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
import { checkScreen, type ScreenContext, trimScreen } from '../../src/assistant/screens.ts';
import { contextOf, JOB, TYPE, USER, WORLD } from './screens-support.ts';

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
const STACK = { ...WORLD, doc: { schemaVersion: 2, objects: [OF_UNITS, EVERY_JOB] } } as const;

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

describe('F-38: a field only the policy hides', () => {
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
});
