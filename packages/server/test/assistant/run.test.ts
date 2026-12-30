// `runAction` (TAS8S06r, `src/assistant/run.ts`): the second door to the client API. Its answers
// against those of the request path, everything it refuses before the handler and in which order,
// what the word `approval` and staff's mode allow, and what becomes of an error. The mode is a
// stand-in here (the shared row is changed by other test files), and so is the default reporter.
import { FEATURE_KEYS } from '@erp/config';
import {
  AUDIT_LOG_SOURCE,
  platformApi,
  TenantBusyError,
  TenantMovedError,
  TenantMovingError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { ORPCError } from '@orpc/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { decide } from '../../src/assistant/decide.ts';
import {
  type ActionResult,
  type Approval,
  type AssistantMode,
  type RunDeps,
  runAction,
} from '../../src/assistant/index.ts';
import { allRules, ruleOf } from '../../src/assistant/rules/index.ts';
import { PREVIEW_HEADER, PREVIEW_ROLES_HEADER } from '../../src/context.ts';
import { quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { impl, procedures } from '../../src/procedures/index.ts';
import { type TestApp, testApp } from '../../src/testing.ts';
import { grant } from '../ai/support.ts';
import {
  documentMaker,
  invoicingWorkspace,
  memberOf,
  storedInvoice,
  templateRole,
} from '../invoicing/support.ts';
import {
  AMOUNT,
  crmWorkspace,
  DEAL,
  NAME,
  type RoleName,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import {
  documentMaker as orderMaker,
  place as placeOf,
  purchasingWorkspace,
  storedOrder,
  storedReceipt,
} from '../purchasing/support.ts';
import { type AnyRouter, asSent, contextOf, overHttp } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const doubles = vi.hoisted(() => ({
  mode: 'on' as string,
  modeReads: 0,
  report: vi.fn<(error: unknown, info: { requestId: string }) => void>(),
  /** Paths that have a `read` row whatever their real row says. */
  readable: new Set<string>(),
}));
vi.mock('../../src/assistant/rules/index.ts', async (original) => {
  const real = await original<typeof import('../../src/assistant/rules/index.ts')>();
  const ruleOf: typeof real.ruleOf = (path) =>
    doubles.readable.has(path)
      ? { class: 'read', about: 'A test.', grounds: 'none' }
      : real.ruleOf(path);
  return { ...real, ruleOf };
});
vi.mock('../../src/assistant/mode.ts', () => ({
  assistantMode: async () => {
    doubles.modeReads++;
    return doubles.mode;
  },
}));
vi.mock('../../src/middleware/report.ts', async (original) => ({
  ...(await original<typeof import('../../src/middleware/report.ts')>()),
  reportError: doubles.report,
}));

const CASE_MS = 30_000;
const DAY = 86_400_000;
const NOT_FOUND = { ok: false, code: 'NOT_FOUND' };

let ws: Workspace;
/** Another workspace, made read-only once it has a record. */
let restricted: Workspace;
/** A workspace whose quota of records is used up. */
let full: Workspace;
let app: TestApp;
const contexts = {} as Record<RoleName, TenantContext>;
let foreignId: string;

const create = (name: string, more: Record<string, unknown> = {}) => ({
  typeId: DEAL,
  values: { [NAME]: name, [STAGE]: 'lead', ...more },
});

beforeAll(async () => {
  [ws, restricted, full] = await Promise.all([crmWorkspace(), crmWorkspace(), crmWorkspace()]);
  await grant(full.tenantId, {}, { 'limits.enforce': 1, 'records.count': 5 });
  app = testApp();
  for (const role of ['admin', 'sales', 'viewer', 'limited'] as const) {
    contexts[role] = await contextOf(ws.members[role].session, ws.host);
  }
  const made = await overHttp(
    testApp(),
    restricted.members.admin.session,
    restricted.host,
    'records.create',
    create('Theirs'),
  );
  if (!made.ok) throw new Error(`the other workspace refused a record: ${made.code}`);
  foreignId = (made.output as { id: string }).id;
  const past = new Date(Date.now() - 15 * DAY);
  await platformApi('migrator').billing_set_past_due(restricted.tenantId, past);
}, 120_000);
beforeEach(() => {
  doubles.mode = 'on';
  doubles.modeReads = 0;
  doubles.report.mockReset();
  doubles.readable.clear();
});

const http = (role: RoleName, path: string, input?: unknown, where: Workspace = ws, via = app) =>
  overHttp(via, where.members[role].session, where.host, path, input);
const output = (result: ActionResult): Record<string, unknown> => {
  if (!result.ok) throw new Error(`refused: ${result.code}`);
  return result.output as Record<string, unknown>;
};

/** Valid input for one action of each class, all of `records`. */
const ACTIONS = {
  read: ['records.get', { typeId: DEAL, id: newId() }],
  write: ['records.create', create('Never saved')],
  always: ['records.remove', { typeId: DEAL, id: newId(), expectedVersion: 1 }],
  never: ['records.exportCsv', { typeId: DEAL }],
} as const;
type Kind = keyof typeof ACTIONS;
const REACHED = { ok: false, code: 'CONFLICT' };

/** A router whose four handlers of `ACTIONS` only count and answer `CONFLICT`. */
function counting(act: () => void = () => {}) {
  const calls: string[] = [];
  const reached = (name: string) => () => {
    calls.push(name);
    act();
    throw new ORPCError('CONFLICT', { status: 409, message: 'secret message' });
  };
  const records = {
    ...procedures.records,
    get: impl.records.get.handler(reached('read')),
    create: impl.records.create.handler(reached('write')),
    remove: impl.records.remove.handler(reached('always')),
    exportCsv: impl.records.exportCsv.handler(reached('never')),
  };
  return { calls, router: { ...procedures, records } as unknown as AnyRouter };
}
/** A router whose `records.get` throws `error`. */
function throwing(error: unknown): AnyRouter {
  const get = impl.records.get.handler(() => {
    throw error;
  });
  return { ...procedures, records: { ...procedures.records, get } } as unknown as AnyRouter;
}

describe('the same call over HTTP and through runAction', () => {
  it(
    'gives the same create, read, update and list, for the fields each user may see',
    async () => {
      const values = { [AMOUNT]: { amount: 1200, currency: 'EUR' } };
      const same = (row: Record<string, unknown>, other: Record<string, unknown>) => {
        const fixed = { id: 0, createdAt: 0, updatedAt: 0 };
        expect({ ...row, ...fixed }).toEqual({ ...other, ...fixed });
      };
      const mine = await runAction(
        contexts.sales,
        'records.create',
        create('Twice', values),
        'confirmed',
      );
      expect(mine).toMatchObject({ ok: true, grounds: 'overflow' });
      const theirs = await http('sales', 'records.create', create('Twice', values));
      const row = (asSent(mine) as { output: Record<string, unknown> }).output;
      same(row, output(theirs as ActionResult));

      const id = row.id as string;
      for (const role of ['admin', 'sales', 'viewer', 'limited'] as const) {
        const input = { typeId: DEAL, id };
        const read = await runAction(contexts[role], 'records.get', input, 'none');
        expect(asSent(read), role).toEqual(await http(role, 'records.get', input));
        expect(read, role).toMatchObject({ ok: true, grounds: { [DEAL]: [id] } });
        expect(AMOUNT in (output(read).values as object), role).toBe(
          ['admin', 'sales'].includes(role),
        );
      }

      const patch = (to: string, of: string) => ({
        typeId: DEAL,
        id: of,
        expectedVersion: 1,
        values: { [NAME]: to },
      });
      const changed = await runAction(
        contexts.sales,
        'records.update',
        patch('Renamed', id),
        'permit',
      );
      expect(changed).toMatchObject({ ok: true, grounds: 'overflow' });
      const twin = output(theirs as ActionResult).id as string;
      const changedTwin = await http('sales', 'records.update', patch('Renamed', twin));
      same(
        (asSent(changed) as { output: Record<string, unknown> }).output,
        output(changedTwin as ActionResult),
      );
      // The second update from version 1 is a conflict through both doors.
      const stale = patch('Too late', id);
      const refused = await runAction(contexts.sales, 'records.update', stale, 'confirmed');
      const answered = await http('sales', 'records.update', stale);
      expect(answered).toMatchObject({ ok: false, code: 'CONFLICT' });
      // F-52: the screen gets the stored record to show both; a failure here says of no record
      // whose it is, so it holds none.
      expect(JSON.stringify(answered)).toContain('Renamed');
      expect(refused).toEqual({ ok: false, code: 'CONFLICT', issues: { fields: [NAME] } });

      const list = { typeId: DEAL, sort: [], limit: 10 };
      const listed = await runAction(contexts.viewer, 'records.list', list, 'none');
      expect(asSent(listed)).toEqual(await http('viewer', 'records.list', list));
    },
    CASE_MS,
  );

  it('a save is written as the user, with the request it came from', async () => {
    const ctx = contexts.sales;
    const made = await runAction(ctx, 'records.create', create('Audited'), 'confirmed');
    const rows = await withConn('migrator', 'tenant', async (c) => {
      await c.query(`select set_config('app.tenant_id', $1, false)`, [ws.tenantId]);
      return c.query(
        `select actor_user_id, actor_staff_id, request_id from ${AUDIT_LOG_SOURCE} a
          where tenant_id = $1::uuid and object_id = $2`,
        [ws.tenantId, output(made).id],
      );
    });
    expect(rows).toEqual([
      { actor_user_id: ctx.user.id, actor_staff_id: null, request_id: ctx.requestId },
    ]);
  });

  it("answers another workspace's record id like HTTP: nothing of it", async () => {
    const input = { typeId: DEAL, id: foreignId };
    const read = await runAction(contexts.admin, 'records.get', input, 'none');
    expect(asSent(read)).toEqual(await http('admin', 'records.get', input));
    expect(read).toEqual({ ok: true, output: null, grounds: {} });
    const remove = { ...input, expectedVersion: 1 };
    const removed = await runAction(contexts.admin, 'records.remove', remove, 'confirmed');
    expect(removed.ok).toBe(false);
    expect(asSent(removed)).toEqual(await http('admin', 'records.remove', remove));
  });

  it("a read whose row says none has no records: `{}`, one that cannot say has 'overflow'", async () => {
    const prefs = await runAction(contexts.admin, 'people.list', {}, 'none');
    expect(prefs).toMatchObject({ ok: true, grounds: {} });
    const totals = { typeId: DEAL, measures: [{ fn: 'count' }] };
    const counted = await runAction(contexts.admin, 'records.totals', totals, 'none');
    expect(asSent(counted)).toEqual(await http('admin', 'records.totals', totals));
    expect(counted).toMatchObject({ ok: true, grounds: 'overflow' });
  });
});

/** What `../../src/api-keys/kind.ts` makes of a key. */
const KEY = { kind: 'api_key', id: newId(), name: 'Key', roleId: newId() };

describe('point 1: who the assistant does nothing for', () => {
  const refusedEverywhere = async (ctx: TenantContext) => {
    const { calls, router } = counting();
    for (const [path, input] of [...Object.values(ACTIONS), ['no.such', {}] as const]) {
      const result = await runAction(ctx, path, input, 'confirmed', { router });
      expect(result, path).toEqual({ ok: false, code: 'FORBIDDEN' });
    }
    expect(calls).toEqual([]);
    expect(doubles.modeReads).toBe(0);
  };

  it('a support session', async () => {
    const ctx = contexts.admin;
    await refusedEverywhere({ ...ctx, actor: { ...ctx.actor, staffId: newId() } });
  });

  // Today such a context has no member either; that is a promise of another file.
  it('F-60: a program with an API key, also beside a member', async () => {
    await refusedEverywhere({ ...contexts.admin, apiKey: KEY } as TenantContext);
  });

  it.each([
    [PREVIEW_HEADER, '1'],
    [PREVIEW_HEADER, 'live'],
    [PREVIEW_HEADER, 'nonsense'],
    [PREVIEW_ROLES_HEADER, ''],
  ])('a request with the header %s: "%s"', async (name, value) => {
    const { session } = ws.members.admin;
    await refusedEverywhere(await contextOf(session, ws.host, { [name]: value }));
  });

  it('a context without a member, a tenant or a store, as a portal visitor has', async () => {
    const ctx = contexts.admin;
    for (const part of ['user', 'tenant', 'store'] as const) {
      await refusedEverywhere({ ...ctx, [part]: null } as unknown as TenantContext);
    }
    const { requestId, tenant, runtime, db, features } = ctx;
    const portal = { requestId, tenant, runtime, db, features, store: null, portalUser: {} };
    await refusedEverywhere(portal as unknown as TenantContext);
  });
});

describe('points 2 and 3: what is not offered', () => {
  it('no row, a never row, a wrong address and a lazy procedure answer the same', async () => {
    const paths = [
      'records.nothing',
      'records',
      '',
      'constructor',
      '__proto__',
      'records.constructor',
      'records/list',
      'Records.list',
      'records.list ',
      'records.exportCsv',
      'tenants.mine',
      'branding.get',
      'changes.since',
      'assistant.settingsGet',
      'assistant.settingsSet',
    ];
    for (const path of paths) {
      for (const approval of ['none', 'confirmed', 'permit'] as const) {
        expect(await runAction(contexts.admin, path, {}, approval), path).toEqual(NOT_FOUND);
      }
    }
    expect(doubles.modeReads).toBe(0);
  });

  it('the address and the lazy access are judged by themselves, not by the row', async () => {
    const { runtime } = contexts.admin;
    // With every feature on, so the gate has no reason of its own to say "not found".
    const ctx = { ...contexts.admin, runtime: { ...runtime, features: [...FEATURE_KEYS] } };
    const run = (path: string, input: unknown) => runAction(ctx, path, input, 'confirmed');
    doubles.readable.add('records.exportCsv');
    // The stand-in row works: this procedure now gets as far as its handler or the gate.
    expect(await run('records.exportCsv', {})).toMatchObject({ code: 'BAD_REQUEST' });
    for (const [path, input] of [
      ['tenants.mine', undefined],
      ['branding.get', undefined],
      ['changes.since', { cursor: null }],
    ] as const) {
      doubles.readable.add(path);
      expect(await run(path, input), path).toEqual(NOT_FOUND);
    }
  });

  it('a procedure the router has no handler for is not found, as over HTTP', async () => {
    const { get: _, ...records } = procedures.records;
    const router = { ...procedures, records } as unknown as AnyRouter;
    const [path, input] = ACTIONS.read;
    expect(await runAction(contexts.admin, path, input, 'none', { router })).toEqual(NOT_FOUND);
    expect(await http('admin', path, input, ws, testApp({ router }))).toEqual(NOT_FOUND);
  });
});

describe('point 4: the approval', () => {
  const runs: Record<Kind, Approval[]> = {
    read: ['none', 'confirmed', 'permit'],
    write: ['confirmed', 'permit'],
    always: ['confirmed'],
    never: [],
  };
  const cases = (Object.keys(ACTIONS) as Kind[]).flatMap((kind) =>
    (['none', 'confirmed', 'permit'] as const).map((approval) => [kind, approval] as const),
  );
  it.each(cases)('%s with %s', async (kind, approval) => {
    const { calls, router } = counting();
    const holdsGrant = vi.fn(async () => true);
    const [path, input] = ACTIONS[kind];
    const result = await runAction(contexts.admin, path, input, approval, { router, holdsGrant });
    if (runs[kind].includes(approval)) {
      expect(result).toEqual(REACHED);
      expect(calls).toEqual([kind]);
    } else {
      const code = kind === 'never' ? 'NOT_FOUND' : 'NOT_APPROVED';
      expect(result).toEqual({ ok: false, code });
      expect(calls).toEqual([]);
      expect(doubles.modeReads).toBe(0);
    }
  });

  // The rows a permit can name are the two with `covers`; the other saves are always asked.
  it('F-45: a permit allows no write row that has no way to be covered', async () => {
    const writes = [...allRules()].filter(([, rule]) => rule.class === 'write');
    const uncovered = writes.filter(([, rule]) => !('covers' in rule)).map(([path]) => path);
    expect(writes).toHaveLength(9);
    expect(uncovered).toHaveLength(7);
    const holdsGrant = vi.fn(async () => true);
    for (const path of uncovered) {
      const result = await runAction(contexts.admin, path, {}, 'permit', { holdsGrant });
      expect(result, path).toEqual({ ok: false, code: 'NOT_APPROVED' });
    }
    expect(doubles.modeReads).toBe(0);
    expect(holdsGrant).not.toHaveBeenCalled();
  });

  // Books that are closed or opened again, an invoice that is posted for good or credited, its
  // payments and what the next one prints, a purchase order that is placed, closed or cancelled for
  // good, its receipts made, posted or reversed: only the person's own yes to the card lets it through.
  it.each([
    'finance.periods.lock',
    'finance.periods.reopen',
    'invoicing.documents.post',
    'invoicing.documents.credit',
    'invoicing.payments.record',
    'invoicing.payments.void',
    'invoicing.settings.set',
    'purchasing.orders.place',
    'purchasing.orders.close',
    'purchasing.orders.cancel',
    'purchasing.receipts.fromOrder',
    'purchasing.receipts.post',
    'purchasing.receipts.reverse',
  ])('%s never runs without the card, whatever the switches and a permit say', async (path) => {
    const rule = ruleOf(path);
    expect(rule?.class).toBe('always');
    expect(rule).not.toHaveProperty('covers');
    const freest = {
      class: rule?.class ?? 'never',
      mode: 'on',
      autosave: true,
      askBeforeSaving: false,
      covered: true,
      reacts: false,
      savesInTurn: 0,
      dayAllowed: true,
    } as const;
    expect(decide({ ...freest, class: 'write' })).toBe('run');
    expect(decide(freest)).toBe('ask');
    const calls: string[] = [];
    const count = () => {
      calls.push(path);
      throw new ORPCError('CONFLICT', { status: 409 });
    };
    const periods = {
      ...procedures.finance.periods,
      lock: impl.finance.periods.lock.handler(count),
      reopen: impl.finance.periods.reopen.handler(count),
    };
    const finance = { ...procedures.finance, periods };
    const invoicing = {
      documents: {
        ...procedures.invoicing.documents,
        post: impl.invoicing.documents.post.handler(count),
        credit: impl.invoicing.documents.credit.handler(count),
      },
      payments: {
        ...procedures.invoicing.payments,
        record: impl.invoicing.payments.record.handler(count),
        void: impl.invoicing.payments.void.handler(count),
      },
      settings: {
        ...procedures.invoicing.settings,
        set: impl.invoicing.settings.set.handler(count),
      },
    };
    const purchasing = {
      orders: {
        ...procedures.purchasing.orders,
        place: impl.purchasing.orders.place.handler(count),
        close: impl.purchasing.orders.close.handler(count),
        cancel: impl.purchasing.orders.cancel.handler(count),
      },
      receipts: {
        fromOrder: impl.purchasing.receipts.fromOrder.handler(count),
        post: impl.purchasing.receipts.post.handler(count),
        reverse: impl.purchasing.receipts.reverse.handler(count),
      },
    };
    const router = { ...procedures, finance, invoicing, purchasing } as unknown as AnyRouter;
    const period = {
      legalEntityId: newId(),
      area: 'all',
      through: '2026-01-31',
      expectedVersion: 1,
    };
    const input = {
      'finance.periods.lock': period,
      'finance.periods.reopen': { ...period, reason: 'A late invoice' },
      'invoicing.documents.post': {
        id: newId(),
        expectedVersion: 1,
        commandId: newId(),
        expectedTotal: { amount: 125_000, currency: 'SEK' },
      },
      'invoicing.documents.credit': { id: newId(), commandId: newId() },
      'invoicing.payments.record': {
        documentId: newId(),
        paidOn: '2026-01-31',
        amount: { amount: -1_000, currency: 'SEK' },
        method: 'bank',
        commandId: newId(),
      },
      'invoicing.payments.void': { id: newId(), reason: 'Recorded twice' },
      'invoicing.settings.set': { legalEntityId: newId(), patch: { paymentTermsDays: 20 } },
      'purchasing.orders.place': {
        id: newId(),
        expectedVersion: 1,
        commandId: newId(),
        expectedTotal: { amount: 60_000, currency: 'SEK' },
      },
      'purchasing.orders.close': { id: newId(), commandId: newId(), lineIds: [newId()] },
      'purchasing.orders.cancel': { id: newId(), commandId: newId() },
      'purchasing.receipts.fromOrder': { orderId: newId(), commandId: newId() },
      'purchasing.receipts.post': {
        id: newId(),
        expectedVersion: 1,
        commandId: newId(),
        expectedLines: [{ id: newId(), orderLineId: newId(), quantity: '1' }],
      },
      'purchasing.receipts.reverse': { id: newId(), commandId: newId() },
    }[path];
    const holdsGrant = vi.fn(async () => true);
    const { runtime } = contexts.admin;
    const features = [
      ...runtime.features,
      'finance.periods',
      'invoicing.core',
      'purchasing.orders',
    ];
    const admin = { ...contexts.admin, runtime: { ...runtime, features } } as TenantContext;
    const run = (approval: Approval) =>
      runAction(admin, path, input, approval, { router, holdsGrant });
    for (const approval of ['none', 'permit'] as const) {
      expect(await run(approval), approval).toEqual({ ok: false, code: 'NOT_APPROVED' });
    }
    expect(calls).toEqual([]);
    expect(await run('confirmed')).toEqual(REACHED);
    expect(calls).toEqual([path]);
  });

  // Such a call has no card, so nobody can have confirmed the amount, whatever the caller says.
  it('posts no invoice and no credit note without the total, also when it is told confirmed', async () => {
    const own = await invoicingWorkspace();
    const { tenantId, host, members } = own.ws;
    const maker = documentMaker(own, await memberOf(own, templateRole('admin')));
    const header = { legal_entity: await maker.sweden(), buyer_name: 'Kim Berg' };
    const [{ id }, { id: other }] = [await maker.draft(header), await maker.draft(header)];
    const admin = await contextOf(members.admin.session, host);
    const act = (path: string, input: Record<string, unknown>) =>
      runAction(admin, path, { commandId: newId(), ...input }, 'confirmed');
    const post = 'invoicing.documents.post';
    const expectedTotal = { amount: 12_500, currency: 'SEK' };
    const refusedThenPosted = async (draft: string) => {
      const input = { id: draft, expectedVersion: 1 };
      expect(await act(post, input)).toEqual({
        ok: false,
        code: 'VALIDATION',
        issues: [{ path: 'expectedTotal', code: 'required' }],
      });
      expect(await storedInvoice(tenantId, draft)).toMatchObject({ status: 'draft', number: null });
      expect(await act(post, { ...input, expectedTotal })).toMatchObject({ ok: true });
      expect(await storedInvoice(tenantId, draft)).toMatchObject({ status: 'posted' });
    };
    await refusedThenPosted(id);
    const credited = output(await act('invoicing.documents.credit', { id }));
    await refusedThenPosted(String(credited.id));
    // A person's own call stays as it is.
    const mine = { id: other, expectedVersion: 1, commandId: newId() };
    expect(await overHttp(app, members.admin.session, host, post, mine)).toMatchObject({
      ok: true,
    });
  }, 60_000);

  it('places no purchase order without the total either', async () => {
    const own = await purchasingWorkspace();
    const { tenantId, host, members } = own.ws;
    const maker = orderMaker(own);
    const [{ id }, { id: other }] = [await maker.order(), await maker.order()];
    const admin = await contextOf(members.admin.session, host);
    const place = 'purchasing.orders.place';
    const act = (more: Record<string, unknown> = {}) =>
      runAction(admin, place, { id, expectedVersion: 1, commandId: newId(), ...more }, 'confirmed');
    expect(await act()).toEqual({
      ok: false,
      code: 'VALIDATION',
      issues: [{ path: 'expectedTotal', code: 'required' }],
    });
    expect(await act({ expectedTotal: { amount: 1, currency: 'SEK' } })).toMatchObject({
      ok: false,
      code: 'CONFLICT',
    });
    expect(await storedOrder(tenantId, id)).toMatchObject({ status: 'draft', number: null });
    expect(await act({ expectedTotal: { amount: 60_000, currency: 'SEK' } })).toMatchObject({
      ok: true,
    });
    expect(await storedOrder(tenantId, id)).toMatchObject({ status: 'posted', net_total: 60_000 });
    // A person's own call stays as it is.
    const mine = { id: other, expectedVersion: 1, commandId: newId() };
    expect(await overHttp(app, members.admin.session, host, place, mine)).toMatchObject({
      ok: true,
    });
  }, 60_000);

  it('posts no goods receipt without its lines either', async () => {
    const own = await purchasingWorkspace();
    const { tenantId, host, members } = own.ws;
    const maker = orderMaker(own);
    const { id: order, lines } = await maker.order();
    await placeOf(own.admin, order);
    const line = lines[0] as string;
    const [receipt, other] = [
      await maker.receipt(order, [[line, 6]]),
      await maker.receipt(order, [[line, 1]]),
    ];
    const admin = await contextOf(members.admin.session, host);
    const post = 'purchasing.receipts.post';
    const act = (more: Record<string, unknown> = {}) =>
      runAction(
        admin,
        post,
        { id: receipt.id, expectedVersion: 1, commandId: newId(), ...more },
        'confirmed',
      );
    const shown = (quantity: string) => ({
      expectedLines: [{ id: receipt.lines[0] as string, orderLineId: line, quantity }],
    });
    expect(await act()).toEqual({
      ok: false,
      code: 'VALIDATION',
      issues: [{ path: 'expectedLines', code: 'required' }],
    });
    expect(await act(shown('5'))).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect((await storedReceipt(tenantId, receipt.id)).header).toMatchObject({
      status: 'draft',
      number: null,
    });
    expect(await act(shown('6'))).toMatchObject({ ok: true });
    expect((await storedReceipt(tenantId, receipt.id)).header.status).toBe('posted');
    // A person's own call stays as it is.
    const mine = { id: other.id, expectedVersion: 1, commandId: newId() };
    expect(await overHttp(app, members.admin.session, host, post, mine)).toMatchObject({
      ok: true,
    });
  }, 60_000);

  it('a word nobody knows, or none at all, approves nothing', async () => {
    const { calls, router } = counting();
    for (const word of [undefined, 'yes', 'constructor', true]) {
      for (const kind of ['read', 'write', 'always'] as const) {
        const [path, input] = ACTIONS[kind];
        const result = await runAction(contexts.admin, path, input, word as Approval, { router });
        expect(result).toEqual({ ok: false, code: 'NOT_APPROVED' });
      }
    }
    expect(calls).toEqual([]);
  });

  it('comes before the gate: a save the user may not make says NOT_APPROVED first', async () => {
    const input = { email: 'x@example.test', roleIds: [] };
    const run = (approval: Approval) =>
      runAction(contexts.viewer, 'members.invite', input, approval);
    expect(await run('none')).toEqual({ ok: false, code: 'NOT_APPROVED' });
    expect(await run('confirmed')).toEqual({ ok: false, code: 'FORBIDDEN' });
  });
});

describe('point 5: the mode staff set for everyone', () => {
  const OFF = { ok: false, code: 'ASSISTANT_OFF' };
  const ASK = { ok: false, code: 'NOT_APPROVED' };
  // By mode: a read, a write and an always row, each confirmed; then a read and a write by permit.
  const table: Record<AssistantMode | 'nonsense', readonly unknown[]> = {
    on: [REACHED, REACHED, REACHED, REACHED, REACHED],
    ask_always: [REACHED, REACHED, REACHED, ASK, ASK],
    read_only: [REACHED, OFF, OFF, REACHED, OFF],
    off: [OFF, OFF, OFF, OFF, OFF],
    nonsense: [OFF, OFF, OFF, OFF, OFF],
  };
  const tries: [Kind, Approval][] = [
    ['read', 'confirmed'],
    ['write', 'confirmed'],
    ['always', 'confirmed'],
    ['read', 'permit'],
    ['write', 'permit'],
  ];
  it.each(Object.entries(table))('%s', async (mode, expected) => {
    doubles.mode = mode;
    const { calls, router } = counting();
    const run = (kind: Kind, approval: Approval, deps: RunDeps = {}) => {
      const [path, input] = ACTIONS[kind];
      return runAction(contexts.admin, path, input, approval, { router, ...deps });
    };
    const results: ActionResult[] = [];
    for (const [kind, approval] of tries) results.push(await run(kind, approval));
    expect(results).toEqual(expected);
    expect(calls).toHaveLength(expected.filter((e) => e === REACHED).length);
    // A plain read needs no permit, so it runs whenever reads run at all.
    expect(await run('read', 'none')).toEqual(expected[0]);
    // The mode given by the caller is asked instead of the one of the process.
    const given = await run('read', 'none', { mode: async () => 'off' });
    expect(given).toEqual(OFF);
  });

  it('comes before the gate', async () => {
    doubles.mode = 'off';
    const holdsGrant = vi.fn(async () => true);
    const result = await runAction(contexts.admin, 'members.list', undefined, 'none', {
      holdsGrant,
    });
    expect(result).toEqual(OFF);
    expect(holdsGrant).not.toHaveBeenCalled();
  });
});

describe('point 6: the gate, with the codes of the request path', () => {
  const both = async (
    where: Workspace,
    role: RoleName,
    path: string,
    input: unknown,
    code: string,
  ) => {
    const ctx = await contextOf(where.members[role].session, where.host);
    const result = await runAction(ctx, path, input, 'confirmed');
    expect(result).toMatchObject({ ok: false, code });
    expect(asSent(result)).toEqual(await http(role, path, input, where, testApp()));
    return result;
  };

  it('a feature that is off', async () => {
    const input = { typeId: DEAL, recordId: newId() };
    await both(ws, 'admin', 'comments.list', input, 'NOT_FOUND');
  });

  it('a missing grant; the check of the caller is used when there is one', async () => {
    await both(ws, 'sales', 'members.list', undefined, 'FORBIDDEN');
    const holdsGrant = vi.fn(async () => true);
    const run = await runAction(contexts.sales, 'members.list', undefined, 'none', { holdsGrant });
    expect(run.ok).toBe(true);
    expect(holdsGrant).toHaveBeenCalledWith(expect.anything(), 'manageMembers');
  });

  it('a workspace that is read-only: a read runs, a save does not', async () => {
    await both(restricted, 'admin', 'records.create', create('Late'), 'TENANT_READ_ONLY');
    const ctx = await contextOf(restricted.members.admin.session, restricted.host);
    const input = { typeId: DEAL, id: foreignId };
    expect(await runAction(ctx, 'records.get', input, 'none')).toMatchObject({ ok: true });
  });

  describe('a quota that is used up', () => {
    let was: ReturnType<typeof setQuotaUsage>;
    beforeEach(() => {
      const latestDay = new Date().toISOString().slice(0, 10);
      const read = async () => [{ metric: 'records' as const, latest: 7, latestDay, monthSum: 7 }];
      was = setQuotaUsage(quotaUsageCache({ read }));
    });
    afterEach(() => {
      setQuotaUsage(was);
    });
    it('answers with its numbers', async () => {
      const result = await both(
        full,
        'admin',
        'records.create',
        create('Eighth'),
        'QUOTA_EXCEEDED',
      );
      expect(result).toMatchObject({ issues: { key: 'records.count', used: 7, limit: 5 } });
    });
  });
});

describe('points 7 and 8: the handler and its errors', () => {
  it('an input the schema refuses gives path and code of each issue, never the value', async () => {
    const { calls, router } = counting();
    const input = { typeId: 'planted-type', id: { planted: 'planted-value' } };
    const result = await runAction(contexts.admin, 'records.get', input, 'none', { router });
    expect(result).toEqual({
      ok: false,
      code: 'BAD_REQUEST',
      issues: [{ path: 'id', code: 'invalid_type' }],
    });
    expect((await http('admin', 'records.get', input)) as object).toMatchObject({
      code: 'BAD_REQUEST',
    });
    expect(calls).toEqual([]);
    expect(doubles.report).not.toHaveBeenCalled();
  });

  it('a VALIDATION of the handler gives its issues, as over HTTP', async () => {
    const input = { typeId: DEAL, values: {} };
    const result = await runAction(contexts.admin, 'records.create', input, 'confirmed');
    expect(result).toMatchObject({ ok: false, code: 'VALIDATION' });
    expect((result as { issues: unknown[] }).issues.length).toBeGreaterThan(0);
    expect(asSent(result)).toEqual(await http('admin', 'records.create', input));
  });

  const read = (error: unknown, report?: RunDeps['report']) => {
    const [path, input] = ACTIONS.read;
    const router = throwing(error);
    return runAction(contexts.admin, path, input, 'none', report ? { router, report } : { router });
  };

  it('F-52: a conflict keeps its reason and fields, never the stored record', async () => {
    const current = { id: newId(), values: { [NAME]: 'planted secret' } };
    const conflict = (data: object) => new ORPCError('CONFLICT', { status: 409, data });
    expect(await read(conflict({ current, fields: [NAME] }))).toEqual({
      ok: false,
      code: 'CONFLICT',
      issues: { fields: [NAME] },
    });
    expect(await read(conflict({ reason: 'stale_base' }))).toEqual({
      ok: false,
      code: 'CONFLICT',
      issues: { reason: 'stale_base' },
    });
    expect(await read(conflict({ current }))).toEqual({ ok: false, code: 'CONFLICT' });
  });

  it('a full workspace is TENANT_BUSY and not reported, from the handler and from the gate', async () => {
    const busy = { ok: false, code: 'TENANT_BUSY', issues: { retryAfterSeconds: 3 } };
    expect(await read(new TenantBusyError(3))).toEqual(busy);
    const holdsGrant = async () => {
      throw new TenantBusyError(3);
    };
    const gate = await runAction(contexts.admin, 'members.list', undefined, 'none', { holdsGrant });
    expect(gate).toEqual(busy);
    expect(doubles.report).not.toHaveBeenCalled();
  });

  it('a save held up by the locks of the workspace is TENANT_BUSY and not reported, as over HTTP', async () => {
    const limitBefore = process.env.TENANT_TX_LIMIT_MS;
    const input = create('Waited too long');
    const [result, sent] = await withConn('migrator', 'tenant', async (c) => {
      // What the swap of a tenant restore holds while it replaces the rows.
      await c.query('begin');
      await c.query(
        `select pg_advisory_xact_lock(hashtextextended('erp.records:' || ($1::uuid)::text, 0))`,
        [ws.tenantId],
      );
      process.env.TENANT_TX_LIMIT_MS = '700';
      try {
        const done = await runAction(contexts.admin, 'records.create', input, 'confirmed');
        return [done, await http('admin', 'records.create', input)] as const;
      } finally {
        if (limitBefore === undefined) delete process.env.TENANT_TX_LIMIT_MS;
        else process.env.TENANT_TX_LIMIT_MS = limitBefore;
        await c.query('rollback');
      }
    });
    const busy = { ok: false, code: 'TENANT_BUSY', issues: { retryAfterSeconds: 5 } };
    expect(result).toEqual(busy);
    expect(asSent(result)).toEqual(sent);
    expect(doubles.report).not.toHaveBeenCalled();
    // The lock is free again: the same save goes through.
    expect(await runAction(contexts.admin, 'records.create', input, 'confirmed')).toMatchObject({
      ok: true,
    });
  });

  it('a workspace that is being moved is TENANT_MOVING and not reported, as over HTTP', async () => {
    const moving = { ok: false, code: 'TENANT_MOVING', issues: { retryAfterSeconds: 30 } };
    expect(await read(new TenantMovingError('t', 'main'))).toEqual(moving);
    expect(
      await read(new Error('wrapped', { cause: new TenantMovedError('t', 'main', 'other') })),
    ).toEqual(moving);
    expect(doubles.report).not.toHaveBeenCalled();
  });

  it('a lost connection of the database is SERVICE_UNAVAILABLE and one report', async () => {
    const error = Object.assign(new Error('planted secret'), {
      code: 'ECONNREFUSED',
      syscall: 'connect',
    });
    expect(await read(error)).toEqual({
      ok: false,
      code: 'SERVICE_UNAVAILABLE',
      issues: { retryAfterSeconds: 60 },
    });
    expect(doubles.report.mock.calls).toEqual([[error, { requestId: contexts.admin.requestId }]]);
  });

  it.each([
    ['any error', new TypeError('planted secret')],
    ['a contract error of 500', new ORPCError('INTERNAL_SERVER_ERROR', { message: 'planted' })],
    [
      'a contract error of 503',
      new ORPCError('AI_UNAVAILABLE', { status: 503, data: { reason: 'planted' } }),
    ],
    ['a thrown text', 'planted text'],
  ])('%s is INTERNAL without a word of it, and one report', async (_name, error) => {
    expect(await read(error)).toEqual({ ok: false, code: 'INTERNAL' });
    expect(doubles.report.mock.calls).toEqual([[error, { requestId: contexts.admin.requestId }]]);
  });

  it('an output that breaks the contract is INTERNAL', async () => {
    const get = impl.records.get.handler((() => ({ planted: true })) as never);
    const router = { ...procedures, records: { ...procedures.records, get } };
    const [path, input] = ACTIONS.read;
    const deps = { router: router as unknown as AnyRouter };
    expect(await runAction(contexts.admin, path, input, 'none', deps)).toEqual({
      ok: false,
      code: 'INTERNAL',
    });
    expect(doubles.report).toHaveBeenCalledTimes(1);
  });

  it('a reporter that fails or never ends changes nothing', async () => {
    const internal = { ok: false, code: 'INTERNAL' };
    const boom = new Error('planted');
    expect(
      await read(boom, () => {
        throw new Error('reporter');
      }),
    ).toEqual(internal);
    expect(await read(boom, async () => Promise.reject(new Error('reporter')))).toEqual(internal);
    expect(await read(boom, () => new Promise(() => {}))).toEqual(internal);
    expect(doubles.report).not.toHaveBeenCalled();
  });

  it('the handler gets a context of its own: what it sets is gone for the next action', async () => {
    const seen: unknown[] = [];
    const get = impl.records.get.handler(({ context }) => {
      seen.push(context.features);
      Object.assign(context, { features: ['planted'], user: null });
      return null;
    });
    const router = { ...procedures, records: { ...procedures.records, get } };
    const deps = { router: router as unknown as AnyRouter };
    const [path, input] = ACTIONS.read;
    for (let i = 0; i < 2; i++) {
      const result = await runAction(contexts.admin, path, input, 'none', deps);
      expect(result).toEqual({ ok: true, output: null, grounds: {} });
    }
    expect(seen).toEqual([contexts.admin.features, contexts.admin.features]);
    expect(contexts.admin.user.id).toBe(ws.members.admin.userId);
  });
});
