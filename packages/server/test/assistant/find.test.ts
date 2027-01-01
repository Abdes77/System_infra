// `findActions` (TAS8S06r): the actions a user may use, found by the words of a question. Also the
// measurement of KTAS8F, which is only printed here: `pnpm kpi:assistant --gate` judges it.
import { FEATURE_KEYS } from '@erp/config';
import { GRANT_KEYS } from '@erp/permissions';
import { beforeAll, describe, expect, it } from 'vitest';
import { findActions } from '../../src/assistant/index.ts';
import { allRules } from '../../src/assistant/rules/index.ts';
import { offeredAction } from '../../src/assistant/run.ts';
import { PREVIEW_HEADER, PREVIEW_ROLES_HEADER } from '../../src/context.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { passesGate } from '../../src/middleware/gate.ts';
import { crmWorkspace, ROLE_NAMES, type RoleName, type Workspace } from '../procedures/support.ts';
import { contextOf } from './support.ts';

let ws: Workspace;
const contexts = {} as Record<RoleName, TenantContext>;
/** A member of a workspace with every feature who holds every grant: every offered action. */
let everything: TenantContext;

beforeAll(async () => {
  ws = await crmWorkspace();
  for (const role of ROLE_NAMES) {
    contexts[role] = await contextOf(ws.members[role].session, ws.host);
  }
  const ctx = contexts.admin;
  everything = {
    ...ctx,
    runtime: { ...ctx.runtime, features: [...FEATURE_KEYS] },
    grants: Object.fromEntries(GRANT_KEYS.map((key) => [key, true])) as TenantContext['grants'],
  };
}, 60_000);

const paths = (ctx: TenantContext, query: string, limit?: number): string[] =>
  findActions(ctx, limit === undefined ? { query } : { query, limit }).map((a) => a.path);
/** Queries that together find every offered action: the path of each. */
const offered = (): string[] =>
  [...allRules().keys()].filter((path) => offeredAction(path) !== null);

describe('what is found', () => {
  it.each([
    ['delete a record', 'records.remove'],
    ['invite a colleague to the workspace', 'members.invite'],
    ['how many deals are open', 'records.totals'],
    ['book a meeting', 'schedule.book'],
    ['Which workflow runs failed?', 'workflows.runs'],
  ])('"%s" finds %s first or second', (query, path) => {
    expect(paths(everything, query).slice(0, 2)).toContain(path);
  });

  it('what a salesperson asks most comes first for them', () => {
    expect(paths(contexts.sales, 'add a new company')[0]).toBe('records.create');
    expect(paths(contexts.sales, 'delete a record')[0]).toBe('records.remove');
    expect(paths(contexts.sales, 'move a deal')[0]).toBe('records.update');
    expect(paths(everything, 'move a deal').slice(0, 2)).toContain('records.update');
    expect(paths(everything, 'add a new company')).toContain('records.create');
  });

  // The rows of the user's own order and pages share their verbs with those of the records.
  it.each([
    ['open', 'records.get'],
    ['show', 'records.get'],
    ['delete', 'records.remove'],
    ['rename', 'records.update'],
    ['change', 'records.update'],
    ['move', 'records.update'],
  ])('"%s a deal" finds %s before every row of the personal layer', (verb, path) => {
    // With few features, so that the row is among the ten that are answered: others know the verbs too.
    const features = FEATURE_KEYS.filter((key) => key === 'core' || key.startsWith('personal.'));
    const ctx = { ...everything, runtime: { ...everything.runtime, features } };
    for (const thing of ['deal', 'company', 'record']) {
      const found = paths(ctx, `${verb} a ${thing}`);
      const own = found.findIndex((one) => one.startsWith('personal.'));
      expect(found.slice(0, own === -1 ? undefined : own), `${verb} a ${thing}`).toContain(path);
    }
  });

  it.each([
    ['open my page', 'personal.pages.get'],
    ['delete my page', 'personal.pages.remove'],
    ['rename my page', 'personal.pages.update'],
    ['list my pages', 'personal.pages.list'],
    ['keep this screen as my page', 'personal.pages.create'],
  ])('"%s" finds %s first', (query, path) => {
    expect(paths(everything, query)[0]).toBe(path);
  });

  // Standing behind other rows that match equally well must not push a row out of the ten.
  it.each([
    ['new dashboard', 'personal.pages.create'],
    ['show my pages', 'personal.pages.get'],
    ['move my page up', 'personal.pages.update'],
    ['hide my page', 'personal.layout.change'],
    ['show the hidden page in the menu again', 'personal.layout.change'],
    ['move tasks up in the menu', 'personal.layout.change'],
    ['take back my last change', 'personal.layout.undo'],
    ['restore the default', 'personal.layout.reset'],
    ['reset the arrangement of a colleague', 'personal.admin.reset'],
  ])('"%s" still finds %s among every action there is', (query, path) => {
    expect(paths(everything, query)).toContain(path);
  });

  it('gives title, line, class and input schema of the row', () => {
    const [remove] = findActions(contexts.admin, { query: 'delete a record' });
    expect(remove).toMatchObject({
      path: 'records.remove',
      title: 'Delete a record',
      class: 'always',
    });
    expect(remove?.about).toMatch(/^Deletes one record/);
    const schema = JSON.parse(remove?.input ?? '') as { required: string[] };
    expect(schema.required).toEqual(['expectedVersion', 'id', 'typeId']);
    // Without an input schema: the schema that takes anything.
    expect(findActions(contexts.admin, { query: 'limits.status' })[0]).toMatchObject({
      path: 'limits.status',
      input: '{}',
    });
  });

  it('a word in path or title comes before the same word in about', () => {
    // "comment" stands in the title of the comments' rows and only in the about of others.
    const found = paths(everything, 'comment');
    expect(found.slice(0, 4)).toEqual([
      'comments.create',
      'comments.edit',
      'comments.list',
      'comments.remove',
    ]);
  });

  it('nothing for a query without a word that says something', () => {
    for (const query of ['', '   ', 'the of and', '?!', 'qqqzzz', null as never, 7 as never]) {
      expect(paths(everything, query), query).toEqual([]);
    }
  });

  it('F-69: cuts an input schema at 4,000 characters and says so', () => {
    const [draft] = findActions(everything, { query: 'builder.draftApply change the draft' });
    expect(draft?.path).toBe('builder.draftApply');
    expect(draft?.input).toHaveLength(4000);
    // F-69: the rest, a required member too, would count as not there.
    let cut = 0;
    for (const path of offered()) {
      for (const { input } of findActions(everything, { query: path })) {
        expect(input.length).toBeLessThanOrEqual(4000);
        if (input.endsWith('… [cut: the input takes more than this]')) cut += 1;
        else expect(() => JSON.parse(input), path).not.toThrow();
      }
    }
    expect(cut).toBeGreaterThan(0);
  });

  it('at most 10, at most the limit, in the same order every time', () => {
    const ten = paths(everything, 'list');
    expect(ten).toHaveLength(10);
    for (let i = 0; i < 3; i++) expect(paths(everything, 'list')).toEqual(ten);
    expect(paths(everything, 'list', 3)).toEqual(ten.slice(0, 3));
    expect(paths(everything, 'list', 2.9)).toEqual(ten.slice(0, 2));
    for (const [limit, count] of [
      [0, 1],
      [-5, 1],
      [11, 10],
      [Number.POSITIVE_INFINITY, 10],
      [Number.NaN, 10],
      // What a model wrote, handed on as it is.
      ['ten' as never, 10],
      [{} as never, 10],
      [null as never, 10],
    ] as const) {
      expect(paths(everything, 'list', limit), String(limit)).toHaveLength(count);
    }
    // Equal matches by path.
    const twins = paths(everything, 'calendly');
    expect(twins).toEqual([...twins].sort());
    expect(twins.length).toBeGreaterThan(1);
  });

  it('what a caller does to an answer is not in the next one', () => {
    const [first] = findActions(contexts.admin, { query: 'delete a record' });
    if (first) first.title = 'planted';
    expect(findActions(contexts.admin, { query: 'delete a record' })[0]?.title).toBe(
      'Delete a record',
    );
  });
});

describe('what is absent', () => {
  it('every role finds exactly what it passes at the gate; a never row nobody finds', () => {
    const sizes: Record<string, number> = {};
    for (const [name, ctx] of [...Object.entries(contexts), ['everything', everything] as const]) {
      const mine = new Set<string>();
      for (const path of allRules().keys()) {
        for (const found of findActions(ctx, { query: path })) mine.add(found.path);
      }
      const may = offered().filter((path) => {
        const action = offeredAction(path);
        return action !== null && passesGate(ctx, action.meta);
      });
      expect([...mine].sort(), name).toEqual(may.sort());
      for (const path of mine) expect(allRules().get(path)?.class, path).not.toBe('never');
      sizes[name] = mine.size;
    }
    expect(sizes.admin).toBeGreaterThan(sizes.sales as number);
    expect(sizes.everything).toBe(offered().length);
    expect(paths(contexts.sales, 'invite a member')).not.toContain('members.invite');
    expect(paths(contexts.admin, 'invite a member')[0]).toBe('members.invite');
  });

  it('a read-only workspace finds reads only', () => {
    const { runtime } = contexts.admin;
    const billing = { ...runtime.billing, stage: 'restricted' as const };
    const ctx = { ...contexts.admin, runtime: { ...runtime, billing } };
    expect(paths(ctx, 'delete a record')).not.toContain('records.remove');
    expect(paths(ctx, 'show a record')).toContain('records.get');
  });

  it('support staff, a preview and a context without a member find nothing', async () => {
    const ctx = contexts.admin;
    const { session } = ws.members.admin;
    const nobody = [
      { ...ctx, actor: { ...ctx.actor, staffId: '0190f300-0000-7000-8000-00000000beef' } },
      await contextOf(session, ws.host, { [PREVIEW_HEADER]: 'nonsense' }),
      await contextOf(session, ws.host, { [PREVIEW_ROLES_HEADER]: '' }),
      { ...ctx, user: null },
      { ...ctx, apiKey: { kind: 'api_key' } },
      { ...ctx, store: null },
      { ...ctx, tenant: null },
    ] as unknown as TenantContext[];
    for (const context of nobody) expect(paths(context, 'list records')).toEqual([]);
  });
});

describe('KTAS8F', () => {
  it('prints the p95 of 50 queries over all procedures, 20 rounds after a warm-up', () => {
    const rounds = 20;
    const rows = [...allRules()].flatMap(([, rule]) => (rule.class === 'never' ? [] : [rule]));
    // The lines of the rows are the longest questions there are; the short ones as people ask.
    const queries = [
      'delete a record',
      'move a deal',
      'list',
      'how many deals are open',
      'invite a colleague',
      ...rows.slice(0, 45).map((rule) => rule.about),
    ];
    expect(queries).toHaveLength(50);
    for (const query of queries) findActions(everything, { query });
    const times: number[] = [];
    for (let round = 0; round < rounds; round++) {
      for (const query of queries) {
        const start = performance.now();
        findActions(everything, { query });
        times.push(performance.now() - start);
      }
    }
    times.sort((a, b) => a - b);
    const p95 = times[Math.ceil(times.length * 0.95) - 1] as number;
    const p95Ms = Math.round(p95 * 1000) / 1000;
    console.log(`KTAS8F_RESULT ${JSON.stringify({ p95Ms, queries: queries.length })}`);
    expect(times).toHaveLength(queries.length * rounds);
  });
});
