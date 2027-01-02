// `templates.aiPropose` (design part 13, 2.32, 4.4 "Staff"; attack case T13E 4): the builder help
// on a template draft for staff holding `templates.write`. It runs the same `proposeDraftOps` as
// the tenant procedure with every kind but `role` and every feature on, reads only the platform's
// template tables (never a tenant connection, so nothing of a tenant reaches the model), writes
// nothing to the template, leaves the request's one staff audit row with its tokens, and allows
// 200 calls per staff member per UTC day. The model is the scripted stand-in; `@erp/db` is wrapped
// so the test sees every `getTenantDb` the request opens.
import { CONFIG_SCHEMA_VERSION, type ConfigDoc } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { insertRawRecord, sampleSchema } from '@erp/records/testing';
import { countDailyKey } from '@erp/server';
import { type MockFixture, setMockFixtures } from '@erp/server/adapters';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  modelHooks,
  type StepPrompt,
  setModelStepListenerForTests,
} from '../../../server/src/adapters/model.ts';
import { countDaily } from '../../../server/src/ai-limit.ts';
import { REDACTED } from '../../src/audit.ts';
import { STAFF_AI_DAILY_LIMIT, staffAiKey } from '../../src/procedures/templates-ai.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

// Every tenant connection any code of the request asks for goes through this spy.
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return { ...real, getTenantDb: vi.fn(real.getTenantDb) };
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
/** What a seeded tenant holds in its configuration and in a record, and no prompt may hold. */
const MARKER = `tenantmarker${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;

const app = staffApp();
const unique = (prefix: string): string =>
  `${prefix}${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;

interface Proposed {
  ops: { op: string; object?: { id: string; kind: string; key: string } }[];
  summary: string;
  issues: { path: string; code: string }[];
  doc: { objects: { id: string; kind: string; key: string }[] };
  code?: string;
  data?: { issues?: { path: string; code: string }[] };
}

const pageAdd = (name: string) => ({
  op: 'add',
  object: {
    id: `new:${name}`,
    kind: 'page',
    key: name,
    body: {
      title: { en: name },
      params: [],
      vars: [],
      root: { id: `new:${name}_root`, type: 'text', v: 1, settings: { text: { en: name } } },
    },
  },
});
const roleAdd = (name: string) => ({
  op: 'add',
  object: {
    id: `new:${name}`,
    kind: 'role',
    key: name,
    body: { name: { en: name }, grants: { 'config.edit.pages': true }, rules: {} },
  },
});
/** One step: propose `ops`; the fixture matches descriptions holding `match`. */
const proposing = (match: string, ops: unknown[]): MockFixture => ({
  match,
  steps: [{ toolCalls: [{ name: 'propose_ops', input: { ops, summary: `Proposal ${match}` } }] }],
});

let owner: StaffTestSession;
let support: StaffTestSession;
let templateId = '';
/** The seeded tenant whose configuration and record hold `MARKER`. */
let marked = '';
const tenants: string[] = [];
let prompts: StepPrompt[] = [];

const call = (session: StaffTestSession, name: string, input?: unknown) =>
  app.call(`templates.${name}`, input, session.cookie);
const auditRows = (staffId: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query<{ action: string; target: string; detail: Record<string, unknown> }>(
      `select action, target, detail from platform.staff_audit
        where staff_id = $1 and action = 'templates.aiPropose'`,
      [staffId],
    ),
  );

/** A tenant whose configuration and one record hold `MARKER`. */
async function markedTenant(): Promise<string> {
  const { tenantId } = await createTestTenant();
  tenants.push(tenantId);
  const db = getTenantDb(tenantId);
  const doc: ConfigDoc = {
    schemaVersion: CONFIG_SCHEMA_VERSION,
    objects: [
      {
        id: newId(),
        kind: 'record_type',
        key: 'x_marked',
        rev: 1,
        body: { name: { en: MARKER }, pluralName: { en: MARKER }, storage: 'json' },
      },
    ] as ConfigDoc['objects'],
  };
  await commitVersion(
    db,
    { userId: null, staffId: null, requestId: 'ai-propose-seed' },
    { source: 'provision', expectedVersion: null, pins: [], doc },
  );
  const type = sampleSchema().types.find((t) => t.storage === 'json');
  const text = type?.fields.find((f) => f.type === 'text');
  if (!type || !text) throw new Error('test: the sample schema has no json type with a text field');
  await insertRawRecord(db, type.id, { [text.id]: MARKER });
  return tenantId;
}

beforeAll(async () => {
  for (const name of AI_ENV) vi.stubEnv(name, '');
  owner = await signInStaff('owner');
  support = await signInStaff('support');
  const key = unique('ai_').slice(0, 20);
  const made = await call(owner, 'create', { key, name: `Template ${key}` });
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  templateId = (made.data as { id: string }).id;
  const seeded = await call(owner, 'draftApply', {
    templateId,
    draftRev: 0,
    ops: [
      {
        op: 'add',
        object: {
          id: newId(),
          kind: 'page',
          key: 'home',
          body: {
            title: { en: 'Home' },
            params: [],
            vars: [],
            root: { id: newId(), type: 'text', v: 1, settings: { text: { en: 'Home' } } },
          },
        },
      },
    ],
  });
  expect(seeded.status, JSON.stringify(seeded.data)).toBe(200);
  marked = await markedTenant();
}, 120_000);
beforeEach(() => {
  setMockFixtures([]);
  prompts = [];
  setModelStepListenerForTests((_turn, prompt) => prompts.push(prompt));
  vi.mocked(getTenantDb).mockClear();
});
afterAll(async () => {
  setMockFixtures([]);
  setModelStepListenerForTests(null);
  vi.unstubAllEnvs();
  for (const id of tenants) await purgeTenant(id);
});

describe('templates.aiPropose', () => {
  it('T13E case 4: refused without templates.write; with it a proposal without role operations, one audit row with tokens, the draft unchanged and no tenant read', async () => {
    setMockFixtures([proposing('case four', [roleAdd('c4_role'), pageAdd('c4_page')])]);
    const input = { templateId, description: 'case four: a page and a role', focus: 'any' };

    // `support` holds `templates.read` only: refused at the gate, no audit row.
    const refused = await call(support, 'aiPropose', input);
    expect(refused.status).toBe(403);
    expect(refused.data).toMatchObject({ code: 'FORBIDDEN' });
    expect(await auditRows(support.staffId)).toEqual([]);
    expect(prompts).toEqual([]);

    const before = await call(owner, 'draftGet', { templateId });
    expect(before.status).toBe(200);
    vi.mocked(getTenantDb).mockClear();
    const res = await call(owner, 'aiPropose', input);
    const data = res.data as Proposed;
    expect(res.status, JSON.stringify(res.data)).toBe(200);

    // The role operation is dropped; the page is proposed and previewed.
    expect(data.ops.map((o) => o.object?.kind)).toEqual(['page']);
    // Nothing else is wrong with it: a template's own key is no `reserved_key`.
    expect(data.issues).toEqual([{ path: 'ops.0', code: 'kind_not_allowed' }]);
    expect(data.doc.objects.some((o) => o.key === 'c4_page')).toBe(true);
    expect(data.doc.objects.some((o) => o.kind === 'role')).toBe(false);

    // No tenant connection on any path, and nothing of the seeded tenant in any prompt.
    expect(vi.mocked(getTenantDb)).not.toHaveBeenCalled();
    expect(prompts.length).toBeGreaterThan(0);
    for (const prompt of prompts) expect(JSON.stringify(prompt)).not.toContain(MARKER);

    // One staff audit row, with the tokens and the model.
    const rows = await auditRows(owner.staffId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.target).toBe(`template:${templateId}`);
    expect(Number(rows[0]?.detail.tokens)).toBeGreaterThan(0);
    expect(typeof rows[0]?.detail.model).toBe('string');

    // Nothing was written to the template.
    const after = await call(owner, 'draftGet', { templateId });
    expect(after.data).toEqual(before.data);
    expect(JSON.stringify(after.data)).not.toContain('c4_page');

    // The spy sees the tenant connection a staff procedure that reads a tenant does open.
    vi.mocked(getTenantDb).mockClear();
    const asked = { tenantId: marked, ids: [newId()] };
    const control = await app.call('tenants.objectNames', asked, owner.cookie);
    expect(control.status, JSON.stringify(control.data)).toBe(200);
    expect(vi.mocked(getTenantDb)).toHaveBeenCalledWith(marked);
  });

  it('answers 422 for an id that is none, 404 for an unknown template and pageId not_found for an id that is no page of the draft', async () => {
    const asked = { description: 'a page', focus: 'page' };
    const bad = await call(owner, 'aiPropose', { templateId: 'x', ...asked });
    expect(bad.status).toBe(422);
    expect(JSON.stringify(bad.data)).toContain('invalid_id');
    const unknown = await call(owner, 'aiPropose', { templateId: newId(), ...asked });
    expect(unknown.status).toBe(404);
    const page = await call(owner, 'aiPropose', { templateId, ...asked, pageId: newId() });
    expect(page.status).toBe(422);
    expect((page.data as Proposed).data?.issues).toEqual([{ path: 'pageId', code: 'not_found' }]);
    expect(prompts).toEqual([]);
  });

  it('a proposal without issues is accepted at once and is what templates.draftApply then stores', async () => {
    const key = unique('ap_').slice(0, 20);
    const made = await call(owner, 'create', { key, name: `Template ${key}` });
    const own = (made.data as { id: string }).id;
    setMockFixtures([proposing('clean one', [pageAdd('clean_page')])]);
    const res = await call(owner, 'aiPropose', {
      templateId: own,
      description: 'clean one: a page',
      focus: 'page',
    });
    const data = res.data as Proposed;
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(data.issues).toEqual([]);
    expect(prompts).toHaveLength(1);
    const applied = await call(owner, 'draftApply', {
      templateId: own,
      draftRev: 0,
      ops: data.ops,
    });
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    const stored = applied.data as Proposed;
    expect(stored.issues).toEqual([]);
    expect(stored.doc).toEqual(data.doc);
  });

  it('a declined run answers AI_DECLINED and an unavailable model AI_UNAVAILABLE, each with its audit row', async () => {
    const staff = await signInStaff('owner');
    setMockFixtures([{ match: 'please decline', steps: [{ refusal: true }] }]);
    const declined = await call(staff, 'aiPropose', {
      templateId,
      description: 'please decline this',
      focus: 'any',
    });
    expect(declined.status).toBe(422);
    expect(declined.data).toMatchObject({ code: 'AI_DECLINED', data: { model: 'mock' } });
    const [row, ...more] = await auditRows(staff.staffId);
    expect(more).toEqual([]);
    expect(row?.detail).toMatchObject({ model: 'mock', error: 'refusal' });
    expect(Number(row?.detail.tokens)).toBeGreaterThan(0);

    // Another route configured, but no key for the default one: it cannot answer (no request is made).
    const other = await signInStaff('owner');
    vi.stubEnv('AI_BEDROCK_REGION', 'eu-central-1');
    try {
      const down = await call(other, 'aiPropose', { templateId, description: 'x', focus: 'any' });
      expect(down.status).toBe(503);
      expect(down.data).toMatchObject({ code: 'AI_UNAVAILABLE', data: { reason: 'route' } });
    } finally {
      vi.stubEnv('AI_BEDROCK_REGION', '');
    }
    const rows = await auditRows(other.staffId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.detail).toMatchObject({ tokens: 0, model: null, error: 'route' });
  });

  it('the 201st call of one staff member in a UTC day is daily_limit, on a key no tenant counter has', async () => {
    const limited = await signInStaff('owner');
    expect(STAFF_AI_DAILY_LIMIT).toBe(200);
    expect(staffAiKey(limited.staffId)).toBe(`ai-builder-staff:${limited.staffId}`);
    expect(staffAiKey(limited.staffId).startsWith('ai-requests:')).toBe(false);
    // The first 200 calls of the day, counted as the procedure counts them.
    for (let n = 1; n <= STAFF_AI_DAILY_LIMIT; n += 1) {
      expect(
        await countDailyKey(staffAiKey(limited.staffId), STAFF_AI_DAILY_LIMIT),
        `call ${n}`,
      ).toBe(true);
    }
    setMockFixtures([proposing('over the limit', [pageAdd('over_page')])]);
    const res = await call(limited, 'aiPropose', {
      templateId,
      description: 'over the limit: a page',
      focus: 'any',
    });
    expect(res.status).toBe(422);
    expect((res.data as Proposed).data?.issues).toEqual([
      { path: 'aiRequests', code: 'daily_limit' },
    ]);
    expect(prompts).toEqual([]);
    expect(await auditRows(limited.staffId)).toEqual([]);
  });

  it('keeps nothing of the description in the audit row, and a failed run leaves its one row with the tokens spent', async () => {
    const staff = await signInStaff('owner');
    setMockFixtures([proposing('quiet-words', [pageAdd('quiet_page')])]);
    const asked = { templateId, description: 'quiet-words: a page', focus: 'any' };
    expect((await call(staff, 'aiPropose', asked)).status).toBe(200);
    const [row, ...more] = await auditRows(staff.staffId);
    expect(more).toEqual([]);
    expect(row?.detail.input).toEqual({ templateId, description: REDACTED, focus: 'any' });
    expect(JSON.stringify(row)).not.toContain('quiet');

    // The second step fails with a text that quotes the request, as a provider's error may.
    const other = await signInStaff('owner');
    const first = {
      content: [
        {
          type: 'tool-call' as const,
          toolCallId: 'one',
          toolName: 'describe_draft',
          input: '{}',
        },
      ],
      finishReason: { unified: 'tool-calls' as const, raw: 'tool_use' },
      usage: {
        inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 2, text: 2, reasoning: 0 },
      },
      warnings: [],
    };
    let steps = 0;
    modelHooks.languageModel = {
      specificationVersion: 'v4',
      provider: 'test',
      modelId: 'failing',
      supportedUrls: {},
      doGenerate: async (options) => {
        steps += 1;
        if (steps === 1) return first;
        throw new Error(`refused: ${JSON.stringify(options.prompt)}`);
      },
      doStream: () => Promise.reject(new Error('not used')),
    };
    const printed = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const failed = await call(other, 'aiPropose', asked);
      expect(failed.status).toBe(500);
      const text = JSON.stringify([failed.data, printed.mock.calls]);
      expect(text).toContain('builder help: the run failed (Error)');
      expect(text).not.toContain('quiet');
    } finally {
      modelHooks.languageModel = null;
      printed.mockRestore();
    }
    const rows = await auditRows(other.staffId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.detail).toMatchObject({ tokens: 12, model: null, error: 'failed' });
  });

  it('the counter of one staff member is no other’s, nor that of a tenant with the same id', async () => {
    const used = newId();
    expect(await countDailyKey(staffAiKey(used), 1)).toBe(true);
    expect(await countDailyKey(staffAiKey(used), 1)).toBe(false);
    expect(await countDailyKey(staffAiKey(newId()), 1)).toBe(true);
    expect(await countDaily(used, 1)).toBe(true);
    expect(await countDaily(used, 1)).toBe(false);
  });
});
