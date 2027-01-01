// KAS1 (docs/design/part-46.md 5.2, case 1): every procedure of the contract answers the same
// through both doors, the request path (HTTP on a workspace address) and `runAction`, for four
// roles, with every feature or only `core`, and in the stages `ok` and `restricted`: 16 cells. The
// normal suite runs four of them, `KAS_FULL=1` (`pnpm kpi:assistant`) all.
//
// Both doors get the same handlers, which only say that they were reached: what is compared is the
// gate and the check of the input, and nothing is written. The context of door 2 is the one door 1
// built in the same cell. What the assistant does not offer (class `never`, no row, another scope,
// lazy access) is `NOT_FOUND` through `runAction` whatever door 1 says; there the gate itself is
// asked with the same context. The last cases use the real handlers.
import { contract, contractToJson, type ProcedureMeta, QUOTA_KEYS } from '@erp/api-contract';
import { FEATURE_KEYS } from '@erp/config';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { runAction } from '../../src/assistant/index.ts';
import { ruleOf } from '../../src/assistant/rules/index.ts';
import { type QuotaUsageCache, quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import { type TenantContext, tenantContext } from '../../src/middleware/context.ts';
import { gateProcedure } from '../../src/middleware/gate.ts';
import { type TestApp, testApp } from '../../src/testing.ts';
import { grant } from '../ai/support.ts';
import { entryOf } from '../isolation/registry.ts';
import type { TenantIds } from '../isolation-inputs/types.ts';
import {
  AMOUNT,
  crmWorkspace,
  DEAL,
  NAME,
  ROLE_NAMES,
  type RoleName,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { asSent, contextOf, overHttp, REACHED, stubRouter } from './support.ts';

const DAY = 86_400_000;
/** Every feature a tenant may have. */
const TENANT_FEATURES = FEATURE_KEYS.filter((key) => key !== 'admin.core');
const AT_ONCE = 8;
const CELL_MS = 120_000;
const FULL = process.env.KAS_FULL === '1';

// ---------- the cells ----------

interface Cell {
  role: RoleName;
  features: 'all' | 'core';
  stage: 'ok' | 'restricted';
}
const EVERY_CELL: Cell[] = (['all', 'core'] as const).flatMap((features) =>
  (['ok', 'restricted'] as const).flatMap((stage) =>
    ROLE_NAMES.map((role) => ({ role, features, stage })),
  ),
);
/** Together every role, both feature states, both stages, and each kind of refusal. */
const SHORT: Cell[] = [
  { role: 'admin', features: 'all', stage: 'ok' },
  { role: 'sales', features: 'all', stage: 'ok' },
  { role: 'viewer', features: 'all', stage: 'restricted' },
  { role: 'limited', features: 'core', stage: 'ok' },
];
const CELLS = FULL ? EVERY_CELL : SHORT;
const nameOf = (cell: Cell) => `${cell.role}, ${cell.features}, ${cell.stage}`;

/** The least procedures a role other than admin gets through to, with every feature and `ok`. */
const REACHED_MIN = 60;

// ---------- the procedures and their inputs ----------

interface Procedure {
  path: string;
  meta: ProcedureMeta;
  /** Whether `runAction` may run it; else door 2 is the gate, or nothing on the wrong address. */
  offered: boolean;
}
const PROCEDURES: Procedure[] = contractToJson(contract).procedures.map(({ path, meta: json }) => {
  const meta = json as unknown as ProcedureMeta;
  const { class: of = 'never' } = ruleOf(path) ?? {};
  const offered = of !== 'never' && meta.scope === 'tenant' && meta.access === undefined;
  return { path, meta, offered };
});

/** An id kind as a value of the right form; the handlers that would look it up are stubs. */
function formOf(kind: string): unknown {
  if (/(?:version|Version|Rev)$/.test(kind)) return 1;
  if (/(?:^i|I)ds?$/.test(kind)) return newId();
  if (kind.endsWith('Day')) return '2026-01-05';
  if (/(?:h|H)ost$/.test(kind)) return 'parity.erp.test';
  if (kind.endsWith('Email')) return 'parity@example.test';
  if (kind.endsWith('Number')) return '15550100200';
  // The key of a staged table is a text: its name in the source.
  if (kind === 'intakeObjectKey') return 'parity';
  if (kind === 'pushEndpoint') return 'https://fcm.googleapis.com/fcm/send/parity';
  if (/^(?:subdomain|sessionToken|verificationIdentifier)$/.test(kind)) return 'parity';
  throw new Error(`parity: no form for the id kind ${kind}`);
}
const IDS = new Proxy({} as Record<string, unknown>, {
  get: (known, kind: string) => (known[kind] ??= formOf(kind)),
}) as unknown as TenantIds;

/** Procedures without a pair of inputs as every other has it, each with the reason. */
const EXCEPTIONS: Readonly<Record<string, string>> = {};

type Input = { kind: 'valid' | 'invalid'; value: unknown };
/** By path: the calls to make. A procedure without an input has one, with none. */
const inputs = new Map<string, Input[]>();

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** `valid` with one member of a wrong type, or one too many; null when neither can be wrong. */
async function withWrongMember(schema: z.ZodType, valid: unknown): Promise<unknown> {
  // An input that may be left out has members too.
  const members = valid === undefined ? {} : valid;
  if (!isObject(members)) return null;
  const { properties = {} } = z.toJSONSchema(schema, { io: 'input' });
  for (const member of new Set([...Object.keys(members), ...Object.keys(properties)])) {
    for (const wrong of [{ wrong: true }, 7, 'wrong']) {
      const value = { ...members, [member]: wrong };
      if (!(await schema.safeParseAsync(value)).success) return value;
    }
  }
  // An input without members of its own: one it does not know.
  const unknown = { ...members, wrongMember: true };
  return (await schema.safeParseAsync(unknown)).success ? null : unknown;
}

/** The schema of a procedure's input; undefined without one. */
function schemaOf(path: string): z.ZodType | undefined {
  const procedure = path
    .split('.')
    .reduce<unknown>((at, key) => (at as Record<string, unknown>)[key], contract);
  return (procedure as { '~orpc': { inputSchema?: z.ZodType } })['~orpc'].inputSchema;
}

async function readInputs(): Promise<void> {
  for (const { path } of PROCEDURES) {
    const entry = entryOf(path);
    if (!entry) throw new Error(`no isolation input for ${path}`);
    const schema = schemaOf(path);
    if (!schema) {
      inputs.set(path, [{ kind: 'valid', value: undefined }]);
      continue;
    }
    // As it travels over HTTP, so that both doors get the same.
    const given = entry.input(IDS);
    const valid = given === undefined ? undefined : JSON.parse(JSON.stringify(given));
    const calls: Input[] = [{ kind: 'valid', value: valid }];
    const wrong = await withWrongMember(schema, valid);
    if (wrong !== null) calls.push({ kind: 'invalid', value: wrong });
    inputs.set(path, calls);
  }
}

// ---------- the two doors ----------

let ws: Workspace;
let usage: QuotaUsageCache;
/** What the handlers saw: the context of the last `me.get`. */
let seen: TenantContext | undefined;
const router = stubRouter((path, context) => {
  if (path === 'me.get') seen = tenantContext(context);
});

/** A code, with the data of a quota. */
const answerOf = (code: string, data: unknown) =>
  code === 'QUOTA_EXCEEDED' ? { code, data } : { code };
type Answer = ReturnType<typeof answerOf>;
const said = (result: { ok: boolean; code?: string; issues?: unknown }): Answer =>
  answerOf(result.ok ? 'OK' : (result.code ?? 'none'), result.issues);

interface Comparison {
  path: string;
  kind: Input['kind'];
  door1: Answer;
  door2: Answer;
  same: boolean;
}

async function compare(
  app: TestApp,
  ctx: TenantContext,
  { role }: Cell,
  { path, meta, offered }: Procedure,
  { kind, value }: Input,
): Promise<Comparison> {
  const { session } = ws.members[role];
  const door1 = said(await overHttp(app, session, ws.host, path, value));
  const report = (error: unknown) => {
    throw error;
  };
  const deps = { router, report, mode: async () => 'on' as const };
  const action = said(await runAction(ctx, path, value, 'confirmed', deps));
  const equal = (a: Answer, b: Answer) => JSON.stringify(a) === JSON.stringify(b);
  if (offered) return { path, kind, door1, door2: action, same: equal(door1, action) };

  const silent = equal(action, { code: 'NOT_FOUND' });
  if (meta.scope === 'app' || !silent) {
    return { path, kind, door1, door2: action, same: silent && equal(door1, action) };
  }
  // Not offered, but there for a person: the gate alone, then what the input check must say.
  const refused = await gateProcedure({ ...ctx }, meta);
  const passed = { code: kind === 'valid' ? REACHED : 'BAD_REQUEST' };
  const door2 = refused ? answerOf(refused.code, refused.data) : passed;
  return { path, kind, door1, door2, same: equal(door1, door2) };
}

/** The workspace in the state of a cell, seen by an app of its own (the state is cached per app). */
async function appIn({ features, stage }: Cell): Promise<TestApp> {
  const all = features === 'all';
  // With `core` alone every quota is used up, so that its data is compared too. Above 5,000, where
  // the measured number counts for records too.
  const quotas = Object.fromEntries(QUOTA_KEYS.map((key) => [key, all ? 1_000_000 : 6000]));
  await grant(
    ws.tenantId,
    Object.fromEntries(TENANT_FEATURES.map((k) => [k, all || k === 'core'])),
    {
      'limits.enforce': 1,
      'rate.tenant': 1_000_000,
      'rate.user': 1_000_000,
      'db.concurrent': 100,
      ...quotas,
    },
  );
  const since = stage === 'ok' ? null : new Date(Date.now() - 15 * DAY);
  await platformApi('migrator').billing_set_past_due(ws.tenantId, since);
  return testApp({ router });
}

beforeAll(async () => {
  await readInputs();
  ws = await crmWorkspace();
  const latestDay = new Date().toISOString().slice(0, 10);
  const metrics = ['records', 'storage_bytes', 'ai_tokens'];
  usage = setQuotaUsage(
    quotaUsageCache({
      read: async () =>
        metrics.map((metric) => ({ metric, latest: 6007, latestDay, monthSum: 6007 })),
    }),
  );
}, 120_000);
afterAll(() => {
  if (usage) setQuotaUsage(usage);
});

describe('KAS1: the same answer through both doors', () => {
  const ran: { cell: Cell; comparisons: Comparison[] }[] = [];
  let shared: { state: string; app: TestApp } | undefined;

  it('every procedure has a valid and a wrong input, or a reason here', () => {
    const lacking = PROCEDURES.map(({ path }) => path).filter(
      (path) => inputs.get(path)?.length !== (schemaOf(path) ? 2 : 1),
    );
    expect(lacking).toEqual(Object.keys(EXCEPTIONS));
  });

  it.each(CELLS.map((cell) => [nameOf(cell), cell] as const))(
    '%s',
    async (name, cell) => {
      const state = `${cell.features} ${cell.stage}`;
      if (shared?.state !== state) shared = { state, app: await appIn(cell) };
      const { app } = shared;

      seen = undefined;
      const { session, userId } = ws.members[cell.role];
      expect(await overHttp(app, session, ws.host, 'me.get')).toMatchObject({ code: REACHED });
      const ctx = seen as unknown as TenantContext;
      expect(ctx.user.id).toBe(userId);
      expect(ctx.runtime?.billing.stage).toBe(cell.stage);
      const features = cell.features === 'all' ? TENANT_FEATURES : ['core'];
      expect([...(ctx.runtime?.features ?? [])].sort()).toEqual([...features].sort());

      const calls = PROCEDURES.flatMap((p) => (inputs.get(p.path) ?? []).map((i) => ({ p, i })));
      const comparisons: Comparison[] = [];
      for (let at = 0; at < calls.length; at += AT_ONCE) {
        const group = calls.slice(at, at + AT_ONCE);
        comparisons.push(
          ...(await Promise.all(group.map(({ p, i }) => compare(app, ctx, cell, p, i)))),
        );
      }
      ran.push({ cell, comparisons });

      const differences = comparisons
        .filter(({ same }) => !same)
        .map(
          ({ path, kind, door1, door2 }) =>
            `${path} (${kind} input) as ${name}: HTTP ${JSON.stringify(door1)}, assistant ${JSON.stringify(door2)}`,
        );
      expect(differences).toEqual([]);

      // Both answers could be wrong together: a valid input is never refused, a wrong one always.
      const misjudged = comparisons.filter(
        ({ path, kind, door1 }) =>
          !(path in EXCEPTIONS) && door1.code === (kind === 'valid' ? 'BAD_REQUEST' : REACHED),
      );
      expect(misjudged).toEqual([]);

      if (cell.features !== 'all' || cell.stage !== 'ok') return;
      const reached = new Set(
        comparisons.filter((c) => c.door1.code === REACHED).map(({ path }) => path),
      );
      const members = PROCEDURES.filter(
        ({ meta }) => meta.scope === 'tenant' && meta.access === undefined,
      ).map(({ path }) => path);
      if (cell.role === 'admin') {
        expect(members.filter((path) => !reached.has(path))).toEqual([]);
      } else {
        expect(members.filter((path) => reached.has(path)).length).toBeGreaterThanOrEqual(
          REACHED_MIN,
        );
      }
    },
    CELL_MS,
  );

  it('compares every procedure in every cell, and meets each kind of answer through both doors', () => {
    const all = ran.flatMap(({ comparisons }) => comparisons);
    const result = {
      procedures: PROCEDURES.length,
      cells: ran.length,
      compared: all.length,
      same: all.filter(({ same }) => same).length,
    };
    console.log(`KAS1_RESULT ${JSON.stringify(result)}`);
    expect(ran.map(({ cell }) => nameOf(cell))).toEqual(CELLS.map(nameOf));
    expect(result.same).toBe(result.compared);
    const paths = PROCEDURES.map(({ path }) => path);
    for (const { cell, comparisons } of ran) {
      expect([...new Set(comparisons.map(({ path }) => path))], nameOf(cell)).toEqual(paths);
    }

    // Of offered actions only: what is not offered says `NOT_FOUND` whatever the gate does.
    const offered = new Set(PROCEDURES.filter((p) => p.offered).map(({ path }) => path));
    const codes = [
      REACHED,
      'NOT_FOUND',
      'FORBIDDEN',
      'TENANT_READ_ONLY',
      'QUOTA_EXCEEDED',
      'BAD_REQUEST',
    ];
    for (const door of ['door1', 'door2'] as const) {
      const met = new Set(all.filter((c) => offered.has(c.path)).map((c) => c[door].code));
      expect([...met].sort(), door).toEqual([...codes].sort());
    }
  });
});

describe('the real handlers', () => {
  it.each(['admin', 'limited'] as const)(
    'give %s the same output through both doors',
    async (role) => {
      await appIn({ role, features: 'all', stage: 'ok' });
      const app = testApp();
      const { session, userId } = ws.members[role];
      const http = async (path: string, input?: unknown, as = session) => {
        const result = await overHttp(app, as, ws.host, path, input);
        if (!result.ok) throw new Error(`${path} answered ${result.code}`);
        return result;
      };
      const name = `Parity ${role}`;
      const values = {
        [NAME]: name,
        [STAGE]: 'lead',
        [AMOUNT]: { amount: 1200, currency: 'EUR' },
      };
      const made = await http('records.create', { typeId: DEAL, values }, ws.members.admin.session);
      const { id } = made.output as { id: string };
      await http('notifications.test');

      const ctx = await contextOf(session, ws.host);
      const named = { v: 1, root: { op: 'eq', left: { field: NAME }, right: { value: name } } };
      const reads: [string, unknown, string][] = [
        ['records.list', { typeId: DEAL, sort: [], limit: 10 }, id],
        ['records.get', { typeId: DEAL, id }, id],
        [
          'records.totals',
          { typeId: DEAL, filter: named, measures: [{ fn: 'count' }] },
          '"values":[1]',
        ],
        ['records.labels', { typeId: DEAL, ids: [id] }, name],
        ['records.search', { query: name }, id],
        ['people.list', { ids: [userId, ws.members.sales.userId] }, userId],
        ['notifications.list', {}, 'system.test'],
      ];
      for (const [path, input, holds] of reads) {
        const door1 = await http(path, input);
        const door2 = await runAction(ctx, path, input, 'none', { mode: async () => 'on' });
        expect(asSent(door2), path).toEqual(door1);
        // Not two empty answers.
        const text = JSON.stringify(door1.output);
        expect(text, path).toContain(holds);
        if (path === 'records.get') expect(text.includes(AMOUNT)).toBe(role === 'admin');
      }
    },
    CELL_MS,
  );
});
