// `aiBuilder.propose` (design part 13, 2.29, 2.30, 4.4; attack cases T13E 1 and 3; Q13.63): the
// tenant procedure gives the caller's draft and the kinds of the caller's grants to the builder
// help, meters the call like `ai.ask` against the same daily allowance, and writes nothing. The
// person applies a proposal through `builder.draftApply`, which judges it again; publishing stays
// a separate act. The model is the scripted stand-in replaying the fixtures set here.
import type { ConfigObject } from '@erp/config';
import { getDraft, getPublished } from '@erp/config/server';
import type { UsageItem } from '@erp/db';
import { newId } from '@erp/db/id';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type MockFixture,
  type ModelStepsInput,
  type ModelTurn,
  ModelUnavailableError,
  type StepPrompt,
  setMockFixtures,
} from '../../src/adapters/model.ts';
import { testApp } from '../../src/testing.ts';
import {
  answer,
  crmWorkspace,
  DEAL,
  type Member,
  objectOf,
  type Workspace,
} from '../procedures/support.ts';
import { seedPlan } from '../request-path/support.ts';
import { grant } from './support.ts';

// Every run of the builder help goes through this spy: a test may make the next run fail as an
// unreachable provider does, after the steps it names were counted.
const failure = vi.hoisted(
  (): { next: { error: Error; steps: Pick<ModelTurn, 'tokens' | 'usage'>[] } | null } => ({
    next: null,
  }),
);
vi.mock('../../src/adapters/model.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/adapters/model.ts')>();
  return {
    ...real,
    runModelSteps: vi.fn(async (input: ModelStepsInput) => {
      const planned = failure.next;
      if (planned) {
        failure.next = null;
        for (const step of planned.steps) {
          input.onStep?.(step as ModelTurn, { system: '', messages: [] } as StepPrompt);
        }
        throw planned.error;
      }
      return real.runModelSteps(input);
    }),
  };
});

const AI_ENV = [
  'ANTHROPIC_API_KEY',
  'AI_MODEL',
  'AI_FALLBACK_MODEL',
  'AI_TASK_OVERRIDES',
  'AI_BEDROCK_REGION',
  'AI_BEDROCK_MODEL',
  'AI_BEDROCK_ACCESS_KEY_ID',
  'AI_BEDROCK_SECRET_ACCESS_KEY',
  'AI_BEDROCK_FALLBACK_MODEL',
];
/** A tenant role that holds `config.edit.pages` alone. */
const PAGES_ROLE = newId();
const pagesRole = {
  id: PAGES_ROLE,
  kind: 'role',
  key: 'x_pages_only',
  rev: 1,
  body: { name: { en: 'Pages only' }, grants: { 'config.edit.pages': true }, rules: {} },
} as ConfigObject;
/** A page of the tenant `off` alone. */
const OTHER_PAGE = newId();
const otherPage = {
  id: OTHER_PAGE,
  kind: 'page',
  key: 'x_other_page',
  rev: 1,
  body: {
    title: { en: 'Otherpage' },
    params: [],
    vars: [],
    root: { id: newId(), type: 'text', v: 1, settings: { text: { en: 'Otherpage' } } },
  },
} as ConfigObject;
/** Features the kinds of a proposal need besides their grants. */
const KIND_FEATURES = { 'workflows.core': true, 'views.core': true, 'builder.theme': true };

interface Proposed {
  ops: { op: string; id?: string; object?: { id: string; kind: string; key: string } }[];
  summary: string;
  issues: { path: string; code: string; message?: string }[];
  doc: { objects: { id: string; kind: string; key: string }[] };
  code?: string;
  data?: { issues?: { path: string; code: string }[]; model?: string; reason?: string };
}

const usage: UsageItem[] = [];
const app = testApp({
  roles: createRoleCache({ ttlMs: 0 }),
  usage: async (batch) => {
    usage.push(...batch);
  },
});

let ws: Workspace;
let noBuilder: Workspace;
let off: Workspace;
let capped: Workspace;
/** The member of `ws` whose one role holds `config.edit.pages` alone. */
let pagesOnly: Member;

const call = (m: Member, path: string, input: unknown, w: Workspace = ws) =>
  answer<Proposed>(app.as(m.session, w.host).call(path, input));
const draftOf = async (w: Workspace = ws) => {
  const view = await getDraft(w.db);
  if (!view) throw new Error('test: the workspace has no configuration');
  return view;
};
const propose = async (
  m: Member,
  description: string,
  more: Record<string, unknown> = {},
  w: Workspace = ws,
) =>
  call(
    m,
    'aiBuilder.propose',
    { description, focus: 'any', draftRev: (await draftOf(w)).rev, ...more },
    w,
  );
const metric = (w: Workspace, name: string) =>
  usage
    .filter((u) => u.tenantId === w.tenantId && u.metric === name)
    .reduce((n, u) => n + u.value, 0);

/** A new page with one text block, placeholders for its ids. */
const pageAdd = (name: string) => ({
  op: 'add',
  object: {
    id: `new:${name}`,
    kind: 'page',
    key: `x_${name}`,
    body: {
      title: { en: name },
      params: [],
      vars: [],
      root: { id: `new:${name}_root`, type: 'text', v: 1, settings: { text: { en: name } } },
    },
  },
});
const fieldAdd = (name: string) => ({
  op: 'add',
  object: {
    id: `new:${name}`,
    kind: 'field',
    key: `x_${name}`,
    body: { typeId: DEAL, type: 'text', name: { en: name }, order: 900 },
  },
});
/** One step: propose `ops`; the fixture matches descriptions holding `match`. */
const proposing = (match: string, ops: unknown[]): MockFixture => ({
  match,
  steps: [{ toolCalls: [{ name: 'propose_ops', input: { ops, summary: `Proposal ${match}` } }] }],
});

beforeAll(async () => {
  for (const name of AI_ENV) vi.stubEnv(name, '');
  ws = await crmWorkspace('standard', [pagesRole]);
  noBuilder = await crmWorkspace(await seedPlan(['core']));
  off = await crmWorkspace('standard', [otherPage]);
  capped = await crmWorkspace();
  await grant(ws.tenantId, { 'ai.builder': true, ...KIND_FEATURES });
  await grant(noBuilder.tenantId, { 'ai.builder': true });
  await grant(off.tenantId, { 'ai.builder': false, ...KIND_FEATURES });
  await grant(capped.tenantId, { 'ai.builder': true, 'ai.chat': true }, { aiRequests: 2 });
  pagesOnly = ws.mover;
  await setUserRoles(
    ws.db,
    { userId: null, staffId: null, requestId: 'ai-builder-seed' },
    pagesOnly.userId,
    [PAGES_ROLE],
  );
}, 180_000);
beforeEach(() => {
  setMockFixtures([]);
  failure.next = null;
  usage.length = 0;
});
afterAll(() => {
  setMockFixtures([]);
  vi.unstubAllEnvs();
});

describe('aiBuilder.propose', () => {
  it('T13E case 1: a pages-only member gets only page operations, and a forged field operation through builder.draftApply is 403', async () => {
    setMockFixtures([proposing('case one', [fieldAdd('c1_field'), pageAdd('c1_page')])]);
    const res = await propose(pagesOnly, 'case one: a page and a field');
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.ops.map((o) => o.object?.kind)).toEqual(['page']);
    expect(res.data.issues).toContainEqual(expect.objectContaining({ code: 'kind_not_allowed' }));
    expect(res.data.doc.objects.some((o) => o.key === 'x_c1_field')).toBe(false);
    expect(res.data.doc.objects.some((o) => o.key === 'x_c1_page')).toBe(true);

    // The member cannot ask about data at all, and a forged field operation is refused by part 4.
    const data = await propose(pagesOnly, 'case one: fields', { focus: 'data' });
    expect(data.status).toBe(422);
    expect(data.data.data?.issues).toEqual([{ path: 'focus', code: 'not_allowed' }]);
    const forged = await call(pagesOnly, 'builder.draftApply', {
      expectedRev: (await draftOf()).rev,
      ops: [{ ...fieldAdd('forged'), object: { ...fieldAdd('forged').object, id: newId() } }],
    });
    expect(forged.status).toBe(403);
  });

  it('T13E case 3: the draft rev is unchanged after the call, and so is the draft', async () => {
    setMockFixtures([proposing('case three', [pageAdd('c3_page'), fieldAdd('c3_field')])]);
    const before = await draftOf();
    const res = await propose(ws.members.admin, 'case three: a page and a field');
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.ops).toHaveLength(2);
    const after = await draftOf();
    expect(after.rev).toBe(before.rev);
    expect(after.doc).toEqual(before.doc);
    expect(after.doc.objects.some((o) => o.key === 'x_c3_page')).toBe(false);
  });

  it('Q13.63: applying the proposal through builder.draftApply leaves the published version unchanged; the draft holds it', async () => {
    setMockFixtures([proposing('q1363', [pageAdd('q1363_page'), fieldAdd('q1363_field')])]);
    const published = await getPublished(ws.db);
    const res = await propose(ws.members.admin, 'q1363: a page and a field');
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.issues).toEqual([]);
    const draft = await draftOf();
    const applied = await call(ws.members.admin, 'builder.draftApply', {
      expectedRev: draft.rev,
      ops: res.data.ops,
    });
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    const held = await draftOf();
    expect(held.rev).toBe(draft.rev + 1);
    const keys = held.doc.objects.map((o) => o.key);
    expect(keys).toContain('x_q1363_page');
    expect(keys).toContain('x_q1363_field');
    // The preview was the draft the operations make.
    expect(res.data.doc).toEqual(held.doc);
    const now = await getPublished(ws.db);
    expect(now?.version).toBe(published?.version);
    expect(now?.doc).toEqual(published?.doc);
  });

  it('proposes an update of a template page under the draft, previewed with whole bodies as builder.draftGet gives them', async () => {
    const dashboard = objectOf('page', 'dashboard') as { id: string; body: unknown };
    const body = structuredClone(dashboard.body) as { title: Record<string, string> };
    body.title = { en: 'Renamed dashboard' };
    setMockFixtures([proposing('rename', [{ op: 'update', id: dashboard.id, body }])]);
    const before = await draftOf();
    const res = await propose(ws.members.admin, 'rename the dashboard', {
      focus: 'page',
      pageId: dashboard.id,
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.ops).toEqual([{ op: 'update', id: dashboard.id, body }]);
    expect((await draftOf()).rev).toBe(before.rev);
    // The preview holds the page whole, exactly as the draft holds it once applied.
    const applied = await call(ws.members.admin, 'builder.draftApply', {
      expectedRev: before.rev,
      ops: res.data.ops,
    });
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    expect(res.data.doc).toEqual((await draftOf()).doc);
  });

  it('answers CONFLICT draft_rev for a revision that is not the draft’s, and asks nothing', async () => {
    const rev = (await draftOf()).rev;
    const res = await propose(ws.members.admin, 'a page', { draftRev: rev + 7 });
    expect(res.status).toBe(409);
    expect(res.data.code).toBe('CONFLICT');
    expect(res.data.data?.reason).toBe('draft_rev');
    expect(metric(ws, 'ai_requests')).toBe(0);
  });

  it('answers VALIDATION feature_off without the feature builder', async () => {
    const res = await propose(noBuilder.members.admin, 'a page', {}, noBuilder);
    expect(res.status).toBe(422);
    expect(res.data.data?.issues).toEqual([{ path: 'feature', code: 'feature_off' }]);
    expect(metric(noBuilder, 'ai_requests')).toBe(0);
  });

  it('answers 404 without ai.builder, as an unknown procedure', async () => {
    const res = await propose(off.members.admin, 'a page', {}, off);
    expect(res.status).toBe(404);
    expect(metric(off, 'ai_requests')).toBe(0);
  });

  it('answers another tenant’s page exactly as an unknown id: pageId not_found, naming nothing', async () => {
    const unknown = await propose(ws.members.admin, 'probe', { focus: 'page', pageId: newId() });
    expect(unknown.status).toBe(422);
    expect(unknown.data.data?.issues).toEqual([{ path: 'pageId', code: 'not_found' }]);
    // A page of another tenant's own: the same answer, word for word.
    const foreign = await propose(ws.members.admin, 'probe', { focus: 'page', pageId: OTHER_PAGE });
    expect(foreign).toEqual(unknown);
    expect(JSON.stringify(foreign.data)).not.toContain('Otherpage');
    // An object of another kind is no page either.
    const field = await propose(ws.members.admin, 'probe', {
      focus: 'page',
      pageId: objectOf('field', 'name', DEAL).id,
    });
    expect(field).toEqual(unknown);
    expect(metric(ws, 'ai_requests')).toBe(0);
  });

  it('counts one ai_requests and the tokens as ai_tokens.builder.propose', async () => {
    setMockFixtures([proposing('counted', [pageAdd('counted_page')])]);
    const res = await propose(ws.members.admin, 'counted: a page');
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(metric(ws, 'ai_requests')).toBe(1);
    expect(metric(ws, 'ai_tokens.builder.propose')).toBeGreaterThan(0);
    expect(metric(ws, 'ai_tokens.builder.propose')).toBe(metric(ws, 'ai_tokens'));
    expect(metric(ws, 'ai_tokens')).toBe(
      metric(ws, 'ai_input_tokens') + metric(ws, 'ai_output_tokens'),
    );
  });

  it('shares the daily limit with ai.ask', async () => {
    const asked = await call(
      capped.members.admin,
      'ai.ask',
      { messages: [{ role: 'user', content: 'How many deals do we have?' }] },
      capped,
    );
    expect(asked.status, JSON.stringify(asked.data)).toBe(200);
    const first = await propose(capped.members.admin, 'a page', {}, capped);
    expect(first.status, JSON.stringify(first.data)).toBe(200);
    usage.length = 0;
    const third = await propose(capped.members.admin, 'a page', {}, capped);
    expect(third.status).toBe(422);
    expect(third.data.data?.issues).toEqual([{ path: 'aiRequests', code: 'daily_limit' }]);
    const asking = await call(
      capped.members.admin,
      'ai.ask',
      { messages: [{ role: 'user', content: 'How many deals do we have?' }] },
      capped,
    );
    expect(asking.status).toBe(422);
    expect(asking.data.data?.issues).toEqual([{ path: 'aiRequests', code: 'daily_limit' }]);
    expect(usage.filter((u) => u.metric.startsWith('ai_'))).toEqual([]);
  });

  it('answers AI_DECLINED with the model when the model declines, and counts the request', async () => {
    setMockFixtures([{ match: 'please decline', steps: [{ refusal: true }] }]);
    const before = await draftOf();
    const res = await propose(ws.members.admin, 'Please decline this');
    expect(res.status).toBe(422);
    expect(res.data.code).toBe('AI_DECLINED');
    expect(res.data.data).toEqual({ model: 'mock' });
    expect(metric(ws, 'ai_requests')).toBe(1);
    expect(metric(ws, 'ai_tokens.builder.propose')).toBeGreaterThan(0);
    expect((await draftOf()).rev).toBe(before.rev);
  });

  it('answers AI_UNAVAILABLE with the reason, counting the steps made and the rest of the failure once', async () => {
    const step = { tokens: 12, usage: { input: 10, output: 2, cacheRead: 0, cacheWrite: 0 } };
    failure.next = {
      error: new ModelUnavailableError('provider', undefined, {
        input: 40,
        output: 2,
        cacheRead: 0,
        cacheWrite: 0,
      }),
      steps: [step],
    };
    const before = await draftOf();
    const res = await propose(ws.members.admin, 'a page');
    expect(res.status).toBe(503);
    expect(res.data.code).toBe('AI_UNAVAILABLE');
    expect(res.data.data).toEqual({ reason: 'provider' });
    expect(metric(ws, 'ai_requests')).toBe(1);
    expect(metric(ws, 'ai_tokens.builder.propose')).toBe(42);
    expect(metric(ws, 'ai_input_tokens')).toBe(40);
    expect((await draftOf()).rev).toBe(before.rev);

    failure.next = { error: new ModelUnavailableError('route'), steps: [] };
    usage.length = 0;
    const route = await propose(ws.members.admin, 'a page');
    expect(route.status).toBe(503);
    expect(route.data.data).toEqual({ reason: 'route' });
    expect(metric(ws, 'ai_requests')).toBe(1);
    expect(metric(ws, 'ai_tokens')).toBe(0);
  });
});
