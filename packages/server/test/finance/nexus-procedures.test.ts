// `finance.nexus.*` (track T15N, docs/design/part-15.md R6) as a client calls them, through
// `testApp`: `acknowledge` closes an alert with the older open ones, once, however often it is
// called; each kind of refusal and what it leaves unwritten; the feature `finance.nexus`, which
// `finance.tax` does not stand in for; a read-only workspace; and the contract's entry. The rule
// itself is tested with its module (`nexus-alerts.test.ts`).
import { contract, eachProcedure, type ProcedureMeta } from '@erp/api-contract';
import { platformApi, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { NexusRange } from '@erp/tax';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type NexusAlert, raiseNexusAlert } from '../../src/finance/nexus-alerts.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { answer, crmWorkspace, type Member, type Workspace } from '../procedures/support.ts';

/** While `on`, the store meets a real error of the database instead of doing its work. */
const broken = vi.hoisted(() => ({ on: false }));
vi.mock('../../src/finance/nexus-alerts.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/finance/nexus-alerts.ts')>();
  const acknowledgeNexusAlert: typeof real.acknowledgeNexusAlert = async (ctx, input) => {
    if (broken.on) {
      await ctx.db.read((tx) => tx.query('select no_such_column from tenant.tax_nexus_alerts'));
    }
    return real.acknowledgeNexusAlert(ctx, input);
  };
  return { ...real, acknowledgeNexusAlert };
});

/** While `asked` is a list, every statement of a change is written into it, and runs as it is. */
const heard = vi.hoisted(() => ({
  asked: null as [text: string, params: readonly unknown[] | undefined][] | null,
}));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const listening = (tx: TenantWriteTx): TenantWriteTx => ({
    ...tx,
    query: (text: string, params?: readonly unknown[]) => {
      heard.asked?.push([text, params]);
      return tx.query(text, params);
    },
  });
  const commitChange: typeof real.commitChange = (db, change) =>
    real.commitChange(
      db,
      heard.asked === null
        ? change
        : {
            ...change,
            validate: (tx) => change.validate(listening(tx)),
            apply: (tx) => change.apply(listening(tx)),
          },
    );
  return { ...real, commitChange };
});

const PATH = 'finance.nexus.acknowledge';
const OLD: NexusRange = { from: '2025-01-01', to: '2025-12-31' };
const NEW: NexusRange = { from: '2026-01-01', to: '2026-03-15' };
const seedActor = { userId: null, staffId: null, requestId: 'test.finance.nexus-procedures' };

interface Refusal {
  code?: string;
}

const app = testApp();
/** `finance.nexus` on, `finance.tax` off. */
let on: Workspace;
/** Another tenant: `finance.tax` on, `finance.nexus` off, as it is everywhere. */
let off: Workspace;
/** `finance.nexus` on and payment 15 days overdue: read-only. */
let unpaid: Workspace;

beforeAll(async () => {
  [on, off, unpaid] = await Promise.all([crmWorkspace(), crmWorkspace(), crmWorkspace()]);
  await overrideFeatures(on.tenantId, { 'finance.nexus': true });
  await overrideFeatures(off.tenantId, { 'finance.tax': true });
  await overrideFeatures(unpaid.tenantId, { 'finance.nexus': true });
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
       values ($1::uuid, $2, now())
       on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
      [unpaid.tenantId, new Date(Date.now() - 15 * 86_400_000)],
    ),
  );
  expect((await platformApi().billing_stage(unpaid.tenantId)).stage).toBe('restricted');
}, 180_000);
afterEach(() => {
  broken.on = false;
  heard.asked = null;
});

/** Raises an alert of the company, past the API; answers its id. */
async function raised(ws: Workspace, legalEntityId: string, range = NEW, region = 'TX') {
  const alert = await raiseNexusAlert(
    { db: ws.db, actor: seedActor },
    {
      legalEntityId,
      region,
      range,
      day: range.to,
      packVersion: '2026.1',
      audience: { userIds: [], features: [] },
    },
  );
  if (alert === null) throw new Error('the alert was not raised');
  return alert.id;
}

const call = <T = Refusal>(ws: Workspace, m: Member, input: unknown, by = app) =>
  answer<T>(by.as(m.session, ws.host).call(PATH, input));
/** The answer of the admin of `on`, which must be a 200. */
async function closed(alertId: string): Promise<NexusAlert> {
  const res = await call<NexusAlert>(on, on.members.admin, { alertId });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
}

const inTenant = <T extends Record<string, unknown>>(
  ws: Workspace,
  text: string,
  params: unknown[] = [],
): Promise<T[]> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query<T>(text, params);
    await c.query('commit');
    return rows;
  });
/** Everything a call may write in the tenant. */
const holdings = async (ws: Workspace) =>
  (
    await inTenant(
      ws,
      `select (select json_agg(a order by id) from tenant.tax_nexus_alerts a) as alerts,
              (select count(*) from tenant.audit_log)::int as audit,
              (select count(*) from tenant.outbox)::int as outbox,
              (select count(*) from tenant.change_log)::int as feed`,
    )
  )[0];
/** The audit rows and events of the closed alerts of a company. */
const logOf = async (legalEntityId: string) => ({
  audit: await inTenant(
    on,
    `select object_id as id, actor_user_id::text as by, detail from tenant.audit_log
      where action = 'finance.nexus.acknowledged' and detail ->> 'legalEntityId' = $1`,
    [legalEntityId],
  ),
  events: await inTenant(
    on,
    `select payload from tenant.outbox
      where topic = 'finance.nexus.acknowledged' and payload ->> 'legalEntityId' = $1`,
    [legalEntityId],
  ),
});
/** The ids of the company's alerts that are open. */
const openOf = async (legalEntityId: string) =>
  (
    await inTenant<{ id: string }>(
      on,
      `select id::text as id from tenant.tax_nexus_alerts
        where legal_entity_id = $1::uuid and acknowledged_at is null`,
      [legalEntityId],
    )
  ).map((row) => row.id);

describe('the contract', () => {
  it('has exactly this procedure under finance.nexus, with its feature, grant and effect', () => {
    const found: Record<string, ProcedureMeta> = {};
    eachProcedure(contract, (path, p) => {
      if (path[0] !== 'finance' || path[1] !== 'nexus') return;
      found[path.join('.')] = (p as { '~orpc': { meta: ProcedureMeta } })['~orpc'].meta;
    });
    expect(found).toEqual({
      [PATH]: {
        scope: 'tenant',
        feature: 'finance.nexus',
        grant: 'customize',
        effect: 'change',
      },
    });
  });
});

describe('finance.nexus.acknowledge', () => {
  it('closes the alert for the admin, with the older open one of the company and state', async () => {
    const legalEntityId = newId();
    const older = await raised(on, legalEntityId, OLD);
    const id = await raised(on, legalEntityId);
    const elsewhere = await raised(on, legalEntityId, NEW, 'CA');
    const { userId } = on.members.admin;

    const start = Date.now();
    const alert = await closed(id);
    expect(alert).toEqual({
      id,
      legalEntityId,
      region: 'TX',
      reachedOn: NEW.to,
      periodFrom: NEW.from,
      periodTo: NEW.to,
      packVersion: '2026.1',
      acknowledgedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/),
      acknowledgedBy: userId,
    });
    expect(Math.abs(Date.parse(String(alert.acknowledgedAt)) - start)).toBeLessThan(60_000);
    expect(await openOf(legalEntityId)).toEqual([elsewhere]);
    expect(await logOf(legalEntityId)).toEqual({
      audit: [{ id, by: userId, detail: { legalEntityId, region: 'TX', closed: [id, older] } }],
      events: [{ payload: { legalEntityId, region: 'TX' } }],
    });
  });

  it('twice: the same answer, one audit row and one event', async () => {
    const legalEntityId = newId();
    const id = await raised(on, legalEntityId);
    const first = await closed(id);
    const before = await holdings(on);
    expect(await closed(id)).toEqual(first);
    expect(await closed(id.toUpperCase())).toEqual(first);
    expect(await holdings(on)).toEqual(before);
    const { audit, events } = await logOf(legalEntityId);
    expect([audit.length, events.length]).toEqual([1, 1]);
  });

  it('twenty at once: one closes it and all are answered the same', async () => {
    const legalEntityId = newId();
    const id = await raised(on, legalEntityId);
    const answers = await Promise.all(Array.from({ length: 20 }, () => closed(id)));
    for (const alert of answers) expect(alert).toEqual(answers[0]);
    const { audit, events } = await logOf(legalEntityId);
    expect([audit.length, events.length]).toEqual([1, 1]);
  });

  it('is FORBIDDEN for every member without customize, and writes nothing', async () => {
    const alertId = await raised(on, newId());
    const before = await holdings(on);
    for (const role of ['viewer', 'sales', 'limited'] as const) {
      // An id that does not exist is refused alike: a member learns nothing of it.
      for (const input of [{ alertId }, { alertId: newId() }]) {
        const res = await call(on, on.members[role], input);
        expect(res.status, role).toBe(403);
        expect(res.data.code, role).toBe('FORBIDDEN');
      }
    }
    expect(await holdings(on)).toEqual(before);
  });

  it("an unknown, a malformed and another tenant's id are the same NOT_FOUND", async () => {
    const ofOther = await raised(off, newId());
    const before = await Promise.all([on, off].map(holdings));
    const { admin } = on.members;
    const unknown = await call(on, admin, { alertId: newId() });
    expect(unknown.status).toBe(404);
    expect(unknown.data.code).toBe('NOT_FOUND');
    const malformed = ['x', '', `${newId()}\u0000`, `{${newId()}}`, 'x'.repeat(200)];
    for (const alertId of [ofOther, ofOther.toUpperCase(), ...malformed]) {
      expect(await call(on, admin, { alertId }), alertId).toEqual(unknown);
    }
    expect(await Promise.all([on, off].map(holdings))).toEqual(before);
  });

  it('every statement on the alerts names the tenant itself, beside row level security', async () => {
    const legalEntityId = newId();
    await raised(on, legalEntityId, OLD);
    const id = await raised(on, legalEntityId);
    const asked: NonNullable<typeof heard.asked> = [];
    heard.asked = asked;
    await closed(id);
    heard.asked = null;
    // The alert before the lock, the lock, the alert under it, the update and the alert it left.
    expect(asked).toHaveLength(5);
    for (const [text, params] of asked) expect(params?.[0], text).toBe(on.tenantId);
    const onAlerts = asked.filter(([text]) => /(?:from|update) tenant\./.test(text));
    expect(onAlerts).toHaveLength(4);
    for (const [text] of onAlerts) {
      // As often as the table is named, the tenant is: the update joins the table to itself.
      const tables = text.match(/(?:from|update) tenant\.tax_nexus_alerts\b/g)?.length;
      const named = text.match(/\btenant_id = (?:\$1::uuid|t\.tenant_id)/g)?.length;
      expect(named, text).toBe(tables);
    }
  });

  it('refuses an unknown key, a missing or wrong id and one of more than 200 characters', async () => {
    const alertId = await raised(on, newId());
    const before = await holdings(on);
    for (const input of [
      { alertId, legalEntityId: newId() },
      { alertId, acknowledgedBy: newId() },
      {},
      { alertId: null },
      { alertId: [alertId] },
      { alertId: 'x'.repeat(201) },
    ]) {
      const res = await call(on, on.members.admin, input);
      expect(res.status, JSON.stringify(input)).toBe(400);
    }
    expect(await holdings(on)).toEqual(before);
  });

  it('is NOT_FOUND with the feature off, for the admin too, also with finance.tax on', async () => {
    const alertId = await raised(off, newId());
    const before = await holdings(off);
    // The control: `finance.tax` is on, and its own procedures get past the feature.
    const { admin, viewer } = off.members;
    const list = { legalEntityId: newId() };
    const tax = app.as(viewer.session, off.host).call('finance.tax.registrations.list', list);
    expect((await tax).status).toBe(403);
    for (const member of [admin, viewer]) {
      const res = await call(off, member, { alertId });
      expect(res.status, member.role).toBe(404);
      expect(res.data.code, member.role).toBe('NOT_FOUND');
    }
    // With both off as well: an app made now reads the features again.
    await overrideFeatures(off.tenantId, { 'finance.tax': false });
    expect((await call(off, admin, { alertId }, testApp())).status).toBe(404);
    expect(await holdings(off)).toEqual(before);
  });

  it('an error of the database stays internal and tells no SQL, table or tenant', async () => {
    const alertId = await raised(on, newId());
    const reported: unknown[] = [];
    const watched = testApp({ reportError: (error) => void reported.push(error) });
    broken.on = true;
    const res = await call(on, on.members.admin, { alertId }, watched);
    const said = JSON.stringify(res.data);
    expect(res.status, said).toBe(500);
    expect(res.data.code).toBe('INTERNAL_SERVER_ERROR');
    for (const secret of ['no_such_column', 'select', 'tax_nexus', 'tenant', on.tenantId]) {
      expect(said, secret).not.toContain(secret);
    }
    // The control: it was the error of the database (undefined column).
    expect(reported.map((error) => (error as { code?: string }).code)).toEqual(['42703']);
  });

  it('is refused in a read-only workspace', async () => {
    const alertId = await raised(unpaid, newId());
    const before = await holdings(unpaid);
    const res = await call(unpaid, unpaid.members.admin, { alertId });
    expect(res.status, JSON.stringify(res.data)).toBe(402);
    expect(res.data.code).toBe('TENANT_READ_ONLY');
    expect(await holdings(unpaid)).toEqual(before);
  });
});
