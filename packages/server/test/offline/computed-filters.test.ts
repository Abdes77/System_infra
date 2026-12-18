// Working-set filters over computed fields (T07D merge of main; docs/design/part-21.md 2.7,
// docs/design/part-07.md 2.22, permissions.md §3.10). A device downloads its working set through
// `records.list`, so `offline.workingSetSet` stores a filter only when every reader's list would
// take it, and `offline.policy` leaves out a stored filter the caller's list would refuse. With
// formulas, `records.list` reads the policy as the store applies it (`effectivePolicy`: a computed
// field over a field hidden from a role is hidden from it too) and answers a field computed on
// read (`read` mode) as `unknown_field`. The deal of the CRM template gets `x_amount2`
// (`ROUND(amount * 2, 2)`, over the amount the role `limited` never sees), `x_yearly`
// (`probability + YEAR(TODAY())`, computed on read), `x_double` (`probability * 2`, the control
// every reader sees) and `x_company` (`x_company_ref.name`, over an indexed reference, stored: a `job` field over the company,
// which `limited` may not read at all, so its built policy hides nothing on the deal for it; the
// review's indirect case). Each role counts alone: a member holding `limited` and a role that sees
// the amount lists by the amount, yet the working set is refused, since a member holding
// `limited` alone could not.
import type { ConfigObject } from '@erp/config';
import { setUserRoles } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import {
  AMOUNT,
  COMPANY,
  crmWorkspace,
  DEAL,
  LIMITED_ROLE,
  ROLE_IDS,
  type Workspace,
} from '../procedures/support.ts';
import { asMigrator, grantOffline, rpc, tenantRows } from './support.ts';

const AMOUNT2 = '0190f300-0000-7000-8000-000000021d01';
const YEARLY = '0190f300-0000-7000-8000-000000021d02';
const DOUBLE = '0190f300-0000-7000-8000-000000021d03';
const COMPANY_NAME = '0190f300-0000-7000-8000-000000021d04';
const COMPANY_REF = '0190f300-0000-7000-8000-000000021d05';
/** An indexed reference of the deal to the company: a `job` field may follow it. */
const companyRef = {
  id: COMPANY_REF,
  kind: 'field',
  key: 'x_company_ref',
  rev: 1,
  body: {
    typeId: DEAL,
    type: 'reference',
    targetTypeId: COMPANY,
    indexed: true,
    name: { en: 'x_company_ref' },
    order: 899,
  },
} as ConfigObject;

const field = (
  id: string,
  key: string,
  type: string,
  formula: string,
  order: number,
  stored = false,
) =>
  ({
    id,
    kind: 'field',
    key,
    rev: 1,
    body: {
      typeId: DEAL,
      type,
      name: { en: key },
      order,
      computed: stored ? { formula, stored } : { formula },
    },
  }) as ConfigObject;

/** Deals whose `field` has a value: a filter any type of field takes. */
const filled = (field: string) => ({
  v: 1,
  root: { op: 'not', arg: { op: 'empty', arg: { field } } },
});

interface Issues {
  code: string;
  data: { issues: { path: string; code: string }[] };
}
interface Policy {
  workingSets: { typeId: string; filter: unknown; maxRows: number }[];
}

const seedActor = { userId: null, staffId: null, requestId: 'offline-computed-filters-test' };
const app = testApp();
let ws: Workspace;

const asAdmin = <T = unknown>(procedure: string, input?: unknown) =>
  rpc<T>(app, ws.members.admin.session, ws.host, procedure, input);

const workingSetRows = () =>
  tenantRows(
    ws.tenantId,
    'select type_id::text as type_id, filter from tenant.offline_working_sets',
  );

/** Stores a working set of deals as an older build could have (no check), replacing any. */
const storeDirectly = (filter: unknown) =>
  asMigrator(ws.tenantId, async (query) => {
    await query(
      `insert into tenant.offline_working_sets (tenant_id, type_id, filter, max_rows)
       values ($1, $2, $3::jsonb, 10)
       on conflict (tenant_id, type_id) do update set filter = excluded.filter`,
      [ws.tenantId, DEAL, JSON.stringify(filter)],
    );
  });

beforeAll(async () => {
  ws = await crmWorkspace('standard', [
    field(AMOUNT2, 'x_amount2', 'money', 'ROUND(amount * 2, 2)', 900),
    field(YEARLY, 'x_yearly', 'number', 'probability + YEAR(TODAY())', 901),
    field(DOUBLE, 'x_double', 'number', 'probability * 2', 902),
    companyRef,
    field(COMPANY_NAME, 'x_company', 'text', 'x_company_ref.name', 903, true),
  ]);
  await grantOffline(ws.tenantId);
}, 180_000);

describe('offline working sets over computed fields', () => {
  it('refuses a computed field over an input hidden from a reader, as records.list answers that reader', async () => {
    // What the device of a member holding `limited` would get from `records.list`.
    const listed = await rpc<Issues>(app, ws.members.limited.session, ws.host, 'records.list', {
      typeId: DEAL,
      filter: filled(AMOUNT2),
    });
    expect(listed.status, JSON.stringify(listed.data)).toBe(422);
    expect(listed.data.data.issues.map((i) => i.code)).toEqual(['unknown_field']);

    const before = await workingSetRows();
    const r = await asAdmin<Issues>('offline.workingSetSet', {
      typeId: DEAL,
      filter: filled(AMOUNT2),
      maxRows: 10,
    });
    expect(r.status, JSON.stringify(r.data)).toBe(422);
    expect(r.data.data.issues).toEqual([{ path: 'filter', code: 'unknown_field' }]);
    expect(await workingSetRows()).toEqual(before);
  });

  it('refuses a stored computed field a reader may not see only through its effective policy (another type it cannot read)', async () => {
    const listed = await rpc<Issues>(app, ws.members.limited.session, ws.host, 'records.list', {
      typeId: DEAL,
      filter: filled(COMPANY_NAME),
    });
    expect(listed.status, JSON.stringify(listed.data)).toBe(422);
    expect(listed.data.data.issues.map((i) => i.code)).toEqual(['unknown_field']);

    const before = await workingSetRows();
    const r = await asAdmin<Issues>('offline.workingSetSet', {
      typeId: DEAL,
      filter: filled(COMPANY_NAME),
      maxRows: 10,
    });
    expect(r.status, JSON.stringify(r.data)).toBe(422);
    expect(r.data.data.issues).toEqual([{ path: 'filter', code: 'unknown_field' }]);
    expect(await workingSetRows()).toEqual(before);
  });

  it('counts each role alone: refused although a member holding limited and sales may list by the amount', async () => {
    // The amount itself: `x_amount2` is still being recalculated here (no job runs), so a list by
    // it would answer `field_not_ready` to a member who sees it.
    await setUserRoles(ws.db, seedActor, ws.mover.userId, [LIMITED_ROLE, ROLE_IDS.sales]);
    const listed = await rpc<{ items: unknown[] }>(app, ws.mover.session, ws.host, 'records.list', {
      typeId: DEAL,
      filter: filled(AMOUNT),
    });
    expect(listed.status, JSON.stringify(listed.data)).toBe(200);

    const r = await asAdmin<Issues>('offline.workingSetSet', {
      typeId: DEAL,
      filter: filled(AMOUNT),
      maxRows: 10,
    });
    expect(r.status, JSON.stringify(r.data)).toBe(422);
    expect(r.data.data.issues).toEqual([{ path: 'filter', code: 'unknown_field' }]);
  });

  it('refuses a field computed on read, which records.list never filters on', async () => {
    const listed = await asAdmin<Issues>('records.list', { typeId: DEAL, filter: filled(YEARLY) });
    expect(listed.status, JSON.stringify(listed.data)).toBe(422);
    expect(listed.data.data.issues.map((i) => i.code)).toEqual(['unknown_field']);

    const r = await asAdmin<Issues>('offline.workingSetSet', {
      typeId: DEAL,
      filter: filled(YEARLY),
      maxRows: 10,
    });
    expect(r.status, JSON.stringify(r.data)).toBe(422);
    expect(r.data.data.issues).toEqual([{ path: 'filter', code: 'unknown_field' }]);
  });

  it('stores a filter on a stored computed field every reader sees', async () => {
    const r = await asAdmin<Policy>('offline.workingSetSet', {
      typeId: DEAL,
      filter: filled(DOUBLE),
      maxRows: 10,
    });
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    expect(r.data.workingSets).toEqual([{ typeId: DEAL, filter: filled(DOUBLE), maxRows: 10 }]);
    const limited = await rpc<Policy>(app, ws.members.limited.session, ws.host, 'offline.policy');
    expect(limited.data.workingSets).toEqual([
      { typeId: DEAL, filter: filled(DOUBLE), maxRows: 10 },
    ]);
  });

  it('policy leaves out a stored filter on a computed field hidden from the caller, and one on a field computed on read', async () => {
    try {
      await storeDirectly(filled(AMOUNT2));
      // The admin sees the amount, so their list takes the filter.
      const admin = await asAdmin<Policy>('offline.policy');
      expect(admin.data.workingSets).toEqual([
        { typeId: DEAL, filter: filled(AMOUNT2), maxRows: 10 },
      ]);
      const limited = await rpc<Policy>(app, ws.members.limited.session, ws.host, 'offline.policy');
      expect(limited.status).toBe(200);
      expect(limited.data.workingSets).toEqual([]);

      // Nobody's list filters on a field computed on read.
      await storeDirectly(filled(YEARLY));
      for (const m of [ws.members.admin, ws.members.limited]) {
        const p = await rpc<Policy>(app, m.session, ws.host, 'offline.policy');
        expect(p.status).toBe(200);
        expect(p.data.workingSets).toEqual([]);
      }
    } finally {
      expect((await asAdmin('offline.workingSetRemove', { typeId: DEAL })).status).toBe(200);
    }
  });
});
